import { Fault } from '../core/core.ts'

export type BudgetKv = {
  get<T>(key: string): T | undefined
  put<T>(key: string, value: T): void
}

export type ModelBudgetLimits = {
  nodeDailyTokens: number
  actorDailyTokens: number
  keyedDailyMicroUsd: number
}

export type ModelBudgetState = {
  nodeTokens: number
  nodeCalls: number
  keyedMicroUsd: number
  perActor: Record<string, number>
}

const MAX_ACTORS_PER_DAY = 500
const KEYED_INPUT_MICRO_USD_PER_TOKEN = 0.15
const KEYED_OUTPUT_MICRO_USD_PER_TOKEN = 0.6

const empty = (): ModelBudgetState => ({ nodeTokens: 0, nodeCalls: 0, keyedMicroUsd: 0, perActor: {} })

function positiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback
  const n = Number.parseInt(raw, 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

export function budgetLimitsFromEnv(env: {
  ETNOS_DAILY_TOKEN_CAP?: string
  ETNOS_USER_TOKEN_CAP?: string
  ETNOS_DAILY_USD_CAP_CENTS?: string
}): ModelBudgetLimits {
  return {
    nodeDailyTokens: positiveInt(env.ETNOS_DAILY_TOKEN_CAP, 250_000),
    actorDailyTokens: positiveInt(env.ETNOS_USER_TOKEN_CAP, 25_000),
    keyedDailyMicroUsd: positiveInt(env.ETNOS_DAILY_USD_CAP_CENTS, 100) * 10_000,
  }
}

export function estimateMicroUsd(route: 'key' | 'keyless', inputTokens: number, outputTokens: number): number {
  if (route !== 'key') return 0
  const inp = Math.max(0, Number.isFinite(inputTokens) ? inputTokens : 0)
  const out = Math.max(0, Number.isFinite(outputTokens) ? outputTokens : 0)
  return Math.ceil(inp * KEYED_INPUT_MICRO_USD_PER_TOKEN + out * KEYED_OUTPUT_MICRO_USD_PER_TOKEN)
}

/** Daily token and spend circuit breaker per node and per actor.
 * Keeps compact KV rollups under `llm-budget:<YYYY-MM-DD>` and emits structured `etnos.llm` logs. */
export class ModelBudget {
  private readonly kv: BudgetKv | undefined
  private readonly clock: () => number
  private readonly limits: ModelBudgetLimits
  private readonly log: (line: string) => void
  private day = ''
  private state: ModelBudgetState = empty()

  constructor(
    kv: BudgetKv | undefined,
    clock: () => number,
    limits: ModelBudgetLimits = budgetLimitsFromEnv({}),
    log: (line: string) => void = (line) => console.log(line),
  ) {
    this.kv = kv
    this.clock = clock
    this.limits = limits
    this.log = log
  }

  private syncDay() {
    const today = new Date(this.clock()).toISOString().slice(0, 10)
    if (today === this.day) return today
    this.day = today
    try {
      const saved = this.kv?.get<ModelBudgetState>('llm-budget:' + today)
      this.state = saved && typeof saved === 'object' ? { ...empty(), ...saved, perActor: saved.perActor ?? {} } : empty()
    } catch {
      this.state = empty()
    }
    return today
  }

  private save(day: string) {
    if (!this.kv) return
    try {
      this.kv.put('llm-budget:' + day, this.state)
    } catch {
      // Budget persistence must not crash a request.
    }
  }

  check(actorId?: string) {
    this.syncDay()
    if (this.state.nodeTokens >= this.limits.nodeDailyTokens || this.state.keyedMicroUsd >= this.limits.keyedDailyMicroUsd) {
      throw new Fault(429, 'Batas pemakaian model AI harian tercapai.')
    }
    if (actorId && (this.state.perActor[actorId] ?? 0) >= this.limits.actorDailyTokens) {
      throw new Fault(429, 'Batas pemakaian model AI harian tercapai.')
    }
  }

  record(entry: {
    actorId?: string
    route: 'key' | 'keyless'
    model: string
    inputTokens: number
    outputTokens: number
    ms: number
    traceId?: string
  }) {
    const day = this.syncDay()
    const inputTokens = Math.max(0, Math.round(Number.isFinite(entry.inputTokens) ? entry.inputTokens : 0))
    const outputTokens = Math.max(0, Math.round(Number.isFinite(entry.outputTokens) ? entry.outputTokens : 0))
    const total = inputTokens + outputTokens
    const microUsd = estimateMicroUsd(entry.route, inputTokens, outputTokens)
    this.state.nodeCalls += 1
    this.state.nodeTokens += total
    this.state.keyedMicroUsd += microUsd
    if (entry.actorId) {
      if (Object.hasOwn(this.state.perActor, entry.actorId) || Object.keys(this.state.perActor).length < MAX_ACTORS_PER_DAY) {
        this.state.perActor[entry.actorId] = (this.state.perActor[entry.actorId] ?? 0) + total
      }
    }
    this.save(day)
    this.log(
      JSON.stringify({
        event: 'etnos.llm',
        route: entry.route,
        model: entry.model.slice(0, 120),
        inputTokens,
        outputTokens,
        ms: Math.max(0, Math.round(entry.ms)),
        ...(entry.traceId ? { traceId: entry.traceId } : {}),
      }),
    )
  }

  report() {
    const day = this.syncDay()
    const pct = (n: number, limit: number) => (limit > 0 ? Math.round((n / limit) * 1000) / 10 : 0)
    return {
      day,
      limits: this.limits,
      nodeCalls: this.state.nodeCalls,
      nodeTokens: this.state.nodeTokens,
      keyedMicroUsd: this.state.keyedMicroUsd,
      activeActors: Object.keys(this.state.perActor).length,
      percent: {
        nodeTokens: pct(this.state.nodeTokens, this.limits.nodeDailyTokens),
        keyedSpend: pct(this.state.keyedMicroUsd, this.limits.keyedDailyMicroUsd),
      },
    }
  }
}
