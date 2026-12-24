import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createModels } from '@earendil-works/pi-ai/models'
import { Harness, MemoryStorage, AssistantEntry } from '@earendil-works/pi-durable'
import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context'
import { jobProvider } from '../src/gateway-models.ts'
import { residentRegistry } from '../src/extensions.ts'
import type { ResidentWork } from '../../../src/aksara/resident-contract.ts'

function sampleWork(): ResidentWork {
  return {
    jobId: 'job-sub-1',
    generation: 1,
    ticket: 'secret-ticket-never-in-prompt',
    communityId: 'comm-pub-1',
    agentId: 'agent-1',
    contextEpoch: 1,
    sessionKey: 'sess-sub-1',
  }
}

test('specialist_subagent enforces depth <= 2, pass_turn abstains, and read_ontology_topology uses authority port', async () => {
  const work = sampleWork()
  const calls: Array<{ url: string; toolNames: string[] }> = []
  let seq = 0

  const port = {
    fetch: async (request: Request) => {
      const path = new URL(request.url).pathname
      if (path === '/inference') {
        return Response.json({
          authorized: true,
          model: 'fast',
          maxTokens: 256,
        })
      }
      if (path === '/context') {
        return Response.json({
          skill: 'thread-reply',
          community: 'Ruang Uji',
          language: 'id',
          register: 'santai',
          evidence: [{ id: 's1', revision: 1, title: 'Sumber Publik', url: 'https://example.org/s', summary: 'Catatan danau.', sources: [] }],
        })
      }
      if (path === '/ontology-topology') {
        return Response.json({
          places: [{ slug: 'danau-tigi', title: 'Danau Tigi' }],
          languages: [{ slug: 'mee', title: 'Bahasa Mee' }],
          communities: [{ id: work.communityId, title: 'Ruang Uji' }],
        })
      }
      return Response.json({ valid: true })
    },
  }

  // Case 1: specialist_subagent depth=1 spawns child conversation and returns compact JSON.
  {
    seq = 0
    const gateway = {
      fetch: async (request: Request) => {
        seq++
        const body = (await request.json()) as { tools?: Array<{ function: { name: string } }> }
        calls.push({
          url: request.url,
          toolNames: (body.tools ?? []).map((t) => t.function.name),
        })
        if (seq === 1) {
          return Response.json({
            model: 'test-fast',
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: '',
                  tool_calls: [
                    {
                      id: 'tc-spec-1',
                      type: 'function',
                      function: {
                        name: 'specialist_subagent',
                        arguments: JSON.stringify({ kind: 'literature', task: 'Cari referensi Danau Tigi', depth: 1 }),
                      },
                    },
                  ],
                },
                finish_reason: 'tool_calls',
              },
            ],
            usage: { prompt_tokens: 10, completion_tokens: 10 },
          })
        }
        if (seq === 2) {
          return Response.json({
            model: 'test-fast',
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: '{"witnessId":"w1","kind":"literature","summary":"Temuan sumber publik","quotes":["Catatan danau."],"url":"https://example.org/s"}',
                },
                finish_reason: 'stop',
              },
            ],
            usage: { prompt_tokens: 10, completion_tokens: 15 },
          })
        }
        return Response.json({
          model: 'test-fast',
          choices: [{ message: { role: 'assistant', content: 'Ringkasan publik selesai.' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 10, completion_tokens: 10 },
        })
      },
    }
    const models = createModels()
    const p = jobProvider(work, { authority: port, gateway }, () => {})
    models.setProvider(p)
    const h = await Harness.open(
      new MemoryStorage(),
      {
        models,
        registry: residentRegistry(() => work, port, true),
        settings: { retry: { enabled: false, maxRetries: 0 }, compaction: { enabled: false }, stream: { maxRetries: 0 }, documentRetentionMs: 0 },
      },
      context,
    )
    try {
      const root = await h.root(context, { agent: { model: { provider: p.id, modelId: 'fast' }, maxTurns: 3 } })
      const settled = await (await root.submit({ type: 'input', content: 'Uji subagent' }, context)).wait(context)
      assert.equal(settled.status, 'done')
      assert.equal(seq, 3) // parent -> child -> parent final
      assert.ok(calls[0].toolNames.includes('specialist_subagent'))
      assert.ok(calls[0].toolNames.includes('pass_turn'))
      assert.ok(calls[0].toolNames.includes('read_ontology_topology'))
    } finally {
      await h.close(context)
    }
  }

  // Case 2: specialist_subagent depth=3 is rejected without spawning a child conversation.
  {
    seq = 0
    let sawDepthError = false
    const gateway = {
      fetch: async (request: Request) => {
        seq++
        const raw = await request.text()
        if (raw.includes('exceeds limit 2')) sawDepthError = true
        if (seq === 1) {
          return Response.json({
            model: 'test-fast',
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: '',
                  tool_calls: [
                    {
                      id: 'tc-spec-3',
                      type: 'function',
                      function: {
                        name: 'specialist_subagent',
                        arguments: JSON.stringify({ kind: 'quote_verifier', task: 'Terlalu dalam', depth: 3 }),
                      },
                    },
                  ],
                },
                finish_reason: 'tool_calls',
              },
            ],
            usage: { prompt_tokens: 10, completion_tokens: 10 },
          })
        }
        return Response.json({
          model: 'test-fast',
          choices: [{ message: { role: 'assistant', content: 'ABSTAIN' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        })
      },
    }
    const models = createModels()
    const p = jobProvider(work, { authority: port, gateway }, () => {})
    models.setProvider(p)
    const h = await Harness.open(
      new MemoryStorage(),
      {
        models,
        registry: residentRegistry(() => work, port, true),
        settings: { retry: { enabled: false, maxRetries: 0 }, compaction: { enabled: false }, stream: { maxRetries: 0 }, documentRetentionMs: 0 },
      },
      context,
    )
    try {
      const root = await h.root(context, { agent: { model: { provider: p.id, modelId: 'fast' }, maxTurns: 3 } })
      const settled = await (await root.submit({ type: 'input', content: 'Uji batas kedalaman' }, context)).wait(context)
      assert.equal(settled.status, 'done')
      assert.equal(seq, 2) // no child call spawned
      assert.equal(sawDepthError, true)
    } finally {
      await h.close(context)
    }
  }

  // Case 3: pass_turn returns ABSTAIN and read_ontology_topology returns topology JSON.
  {
    seq = 0
    let sawPass = false
    let sawTopology = false
    const gateway = {
      fetch: async (request: Request) => {
        seq++
        const raw = await request.text()
        if (raw.includes('ABSTAIN (ruang ramai)')) sawPass = true
        if (raw.includes('danau-tigi')) sawTopology = true
        if (seq === 1) {
          return Response.json({
            model: 'test-fast',
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: '',
                  tool_calls: [
                    { id: 'tc-topo', type: 'function', function: { name: 'read_ontology_topology', arguments: '{}' } },
                    { id: 'tc-pass', type: 'function', function: { name: 'pass_turn', arguments: JSON.stringify({ reason: 'ruang ramai' }) } },
                  ],
                },
                finish_reason: 'tool_calls',
              },
            ],
            usage: { prompt_tokens: 10, completion_tokens: 10 },
          })
        }
        return Response.json({
          model: 'test-fast',
          choices: [{ message: { role: 'assistant', content: 'ABSTAIN' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        })
      },
    }
    const models = createModels()
    const p = jobProvider(work, { authority: port, gateway }, () => {})
    models.setProvider(p)
    const h = await Harness.open(
      new MemoryStorage(),
      {
        models,
        registry: residentRegistry(() => work, port, true),
        settings: { retry: { enabled: false, maxRetries: 0 }, compaction: { enabled: false }, stream: { maxRetries: 0 }, documentRetentionMs: 0 },
      },
      context,
    )
    try {
      const root = await h.root(context, { agent: { model: { provider: p.id, modelId: 'fast' }, maxTurns: 3 } })
      const settled = await (await root.submit({ type: 'input', content: 'Uji pass dan topologi' }, context)).wait(context)
      assert.equal(settled.status, 'done')
      assert.equal(sawPass, true)
      assert.equal(sawTopology, true)
      if (settled.status === 'done' && settled.type === 'input') {
        const answer = await root.commit((tx) => tx.entry(AssistantEntry, settled.answer), context)
        const text = answer?.model?.flatMap((m) => (m.role === 'assistant' ? m.content.filter((c) => c.type === 'text').map((c) => c.text) : [])).join('') ?? ''
        assert.equal(text, 'ABSTAIN')
      }
    } finally {
      await h.close(context)
    }
  }
})
