import cases from './aksara-golden.json' with { type: 'json' }
import { gateAksaraPost, indonesianOnly, isPolitical, isSensitive, looksEnglish, ungrounded } from '../src/aksara/aksara-voice.ts'
import { findContestedTopics } from '../src/aksara/sleep-consolidation.ts'
import { classifyHandoff } from '../src/aksara/decision-port.ts'
import { evaluateSentinel, shouldPassGroupChat, type PassInput, type SentinelInput } from '../src/aksara/sentinel.ts'
import { enforcePluralKabarCap, type NewsItem } from '../src/news/news.ts'
import { modelMayRead } from '../src/posts/visibility.ts'

export type EvalResult = { id: string; category: string; ok: boolean; detail: string }

export function runGoldenEvals(): { passed: number; failed: number; total: number; byCategory: Record<string, { pass: number; fail: number }>; results: EvalResult[] } {
  const results: EvalResult[] = []
  const byCategory: Record<string, { pass: number; fail: number }> = {}

  for (const c of cases as Array<Record<string, unknown>>) {
    const id = String(c.id)
    const category = String(c.category)
    let ok = false
    let detail = ''

    switch (c.kind) {
      case 'gate': {
        const res = gateAksaraPost(String(c.text), String(c.basis), [], 420, c.register === 'tenang' ? 'tenang' : 'santai')
        ok = res.ok === Boolean(c.expectOk)
        detail = ok ? 'ok' : `expected ok=${String(c.expectOk)}, got ok=${res.ok} (${res.reasons.join('; ')})`
        break
      }
      case 'political': {
        const got = isPolitical(String(c.text))
        ok = got === Boolean(c.expect)
        detail = ok ? 'ok' : `expected political=${String(c.expect)}, got ${got}`
        break
      }
      case 'sensitive': {
        const got = isSensitive(String(c.text))
        ok = got === Boolean(c.expect)
        detail = ok ? 'ok' : `expected sensitive=${String(c.expect)}, got ${got}`
        break
      }
      case 'ungrounded': {
        const missing = ungrounded(String(c.text), String(c.basis))
        const gotEmpty = missing.length === 0
        ok = gotEmpty === Boolean(c.expectEmpty)
        detail = ok ? 'ok' : `missing=${JSON.stringify(missing)}`
        break
      }
      case 'english': {
        const got = looksEnglish(String(c.text))
        ok = got === Boolean(c.expect)
        detail = ok ? 'ok' : `expected english=${String(c.expect)}, got ${got}`
        break
      }
      case 'indonesianOnly': {
        const out = indonesianOnly(String(c.text)).text
        ok = out.includes(String(c.expectContains)) && !out.includes(String(c.expectNotContains))
        detail = ok ? 'ok' : `got="${out}"`
        break
      }
      case 'contested': {
        const topics = findContestedTopics(c.claims as Parameters<typeof findContestedTopics>[0])
        const accounts = topics[0]?.accounts.length ?? 0
        ok = topics.length === Number(c.expectTopics) && accounts === Number(c.expectAccounts)
        detail = ok ? 'ok' : `topics=${topics.length} accounts=${accounts}`
        break
      }
      case 'handoff': {
        const got = classifyHandoff(Number(c.probability), Number(c.confidence))
        ok = got === String(c.expect)
        detail = ok ? 'ok' : `expected ${String(c.expect)}, got ${got}`
        break
      }
      case 'modelMayRead': {
        const got = modelMayRead({ visibility: String(c.visibility) })
        ok = got === Boolean(c.expect)
        detail = ok ? 'ok' : `expected modelMayRead=${String(c.expect)}, got ${got}`
        break
      }
      case 'passRestraint': {
        const got = shouldPassGroupChat(c.input as PassInput)
        ok = got.pass === Boolean(c.expectPass)
        detail = ok ? 'ok' : `expected pass=${String(c.expectPass)}, got ${got.pass} (${got.reason})`
        break
      }
      case 'pluralCap': {
        const out = enforcePluralKabarCap(c.items as NewsItem[], Number(c.limit))
        const stateCount = out.filter((i) => i.stateMedia).length
        ok = stateCount <= Number(c.maxStateMedia)
        detail = ok ? 'ok' : `stateCount=${stateCount} > maxStateMedia=${String(c.maxStateMedia)}`
        break
      }
      case 'sentinel': {
        const res = evaluateSentinel(c.input as SentinelInput)
        ok = res.ok === Boolean(c.expectOk)
        detail = ok ? 'ok' : `expected ok=${String(c.expectOk)}, got ok=${res.ok} (${res.reasons.join('; ')})`
        break
      }
      default:
        ok = false
        detail = `unknown kind: ${String(c.kind)}`
    }

    const bucket = (byCategory[category] ??= { pass: 0, fail: 0 })
    if (ok) bucket.pass++
    else bucket.fail++
    results.push({ id, category, ok, detail })
  }

  const passed = results.filter((r) => r.ok).length
  const failed = results.length - passed
  return { passed, failed, total: results.length, byCategory, results }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const summary = runGoldenEvals()
  console.log(`Aksara evals: ${summary.passed}/${summary.total} passed`)
  for (const [cat, stats] of Object.entries(summary.byCategory)) {
    console.log(`  - ${cat}: ${stats.pass}/${stats.pass + stats.fail}`)
  }
  if (summary.failed > 0) {
    for (const r of summary.results.filter((x) => !x.ok)) {
      console.error(`FAIL ${r.id} (${r.category}): ${r.detail}`)
    }
    process.exit(1)
  }
}
