import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Etnos } from '../src/core/store.ts'
import { runGoldenEvals } from '../evals/run.ts'
import { runSleepConsolidation, recentCommunityMemory } from '../src/aksara/sleep-consolidation.ts'
import { classifyReplyStyle } from '../src/aksara/resident-question.ts'
import {
  classifyHandoff,
  clefDecisionAdapter,
  keyedDecisionAdapter,
  heuristicDecisionAdapter,
  triagePercakapan,
  triagePeriksaClaim,
  disambiguateNewsGeo,
} from '../src/aksara/decision-port.ts'
import { AgentAccess } from '../src/agents/agent-access.ts'
import { api } from '../src/core/api.ts'
import { Periksa } from '../src/knowledge/periksa.ts'

test('all 48 Aksara golden behavioral eval cases pass', () => {
  const res = runGoldenEvals()
  assert.equal(res.total, 48)
  assert.equal(res.failed, 0, res.results.filter((r) => !r.ok).map((r) => `${r.id}: ${r.detail}`).join('\n'))
})

test('Sleep Consolidation keeps conflicting accounts side by side and refuses private rooms', async () => {
  const s = new Etnos(':memory:', 'https://sleep.example.org')
  try {
    const owner = s.provision('did:web:sleep-owner.example', 'Owner')
    const pub = s.createCommunity(owner.actor.id, 'Kampung Tigi', 'Public', 'public', true, 'open')
    const priv = s.createCommunity(owner.actor.id, 'Ruang Privat', 'Private', 'hidden-private', false, 'invite')
    const access = new AgentAccess(s)
    const agent = access.enroll(owner.actor.id, { communityId: pub.id, name: 'Aksara', role: 'steward', family: 'aksara' })
    access.admit(owner.actor.id, agent.agent_id)

    s.createPost(owner.actor.id, pub.id, 'Catatan diskusi asal nama kampung di tepi selatan danau.')
    const periksa = new Periksa(s)
    periksa.propose(owner.actor.id, pub.id, {
      kind: 'place',
      subject: 'Asal nama Tigi',
      statement: 'Versi pertama menyebut nama pohon di sisi selatan.',
      evidence: [{ text: 'Cerita keluarga', source: 'Tetua A' }],
    })
    periksa.propose(owner.actor.id, pub.id, {
      kind: 'place',
      subject: 'Asal nama Tigi',
      statement: 'Versi kedua menyebut nama mata air tua di sisi barat.',
      evidence: [{ text: 'Catatan kampung', source: 'Tetua B' }],
    })

    // Private room is strictly refused.
    await assert.rejects(
      () =>
        runSleepConsolidation(
          s,
          { communityId: priv.id, communityTitle: priv.title, agentId: agent.agent_id },
          {},
          () => {},
        ),
      /publik/,
    )

    // Deterministic model-free consolidation succeeds and preserves both versions.
    const prepared = await runSleepConsolidation(
      s,
      { communityId: pub.id, communityTitle: pub.title, agentId: agent.agent_id },
      {},
      () => {},
    )
    const committed = prepared.commit()
    assert.equal(committed.resultKind, 'memory')
    const mem = recentCommunityMemory(s, pub.id, 3)
    assert.equal(mem.length, 1)
    assert.equal(mem[0].contested.length, 1)
    assert.equal(mem[0].contested[0].accounts.length, 2)
    assert.deepEqual(recentCommunityMemory(s, priv.id, 3), [])
  } finally {
    s.close()
  }
})

test('classifyReplyStyle distinguishes concise vs deep questions', () => {
  assert.equal(classifyReplyStyle('Apa kabar pasar hari ini?'), 'ringkas')
  assert.equal(classifyReplyStyle('Jelaskan perbedaan sistem mata pencaharian danau dan pesisir'), 'mendalam')
  assert.equal(classifyReplyStyle('Cerita ini panjang sekali '.repeat(8)), 'mendalam')
})

test('SSE stream endpoint streams public thread-reply jobs and hides private rooms', async () => {
  const s = new Etnos(':memory:', 'https://stream.example.org')
  try {
    const owner = s.provision('did:web:sse-owner.example', 'Owner')
    const pub = s.createCommunity(owner.actor.id, 'Public', 'Public', 'public', true, 'open')
    const priv = s.createCommunity(owner.actor.id, 'Private', 'Private', 'hidden-private', false, 'invite')
    const access = new AgentAccess(s)
    const agent = access.enroll(owner.actor.id, { communityId: pub.id, name: 'Aksara', role: 'steward', family: 'aksara' })
    access.admit(owner.actor.id, agent.agent_id)
    const mandate = s.mandate(owner.actor.id, agent.agent_id, pub.id, 'Public reply', s.clock() + 86400000, 10)

    const root = s.createPost(owner.actor.id, pub.id, 'Pertanyaan untuk Aksara')
    const reply = s.createPost(agent.actor.id, pub.id, 'Jawaban publik bertahap untuk diuji melalui aliran SSE.', root.id, mandate)
    s.run(
      "INSERT INTO resident_jobs(id,community_id,agent_id,operator_id,config_revision,skill,request_key,state,generation,checkpoint,evidence,result_kind,result_id,created,updated,work_kind,trigger_post_id,requester_id) VALUES('job-sse',?,?,?,1,'source-digest','rk-1','succeeded',1,'effect-committed','[]','post',?,?,?,'thread-reply',?,?)",
      pub.id,
      agent.agent_id,
      owner.actor.id,
      reply.id,
      s.clock(),
      s.clock(),
      root.id,
      owner.actor.id,
    )
    s.run(
      "INSERT INTO resident_jobs(id,community_id,agent_id,operator_id,config_revision,skill,request_key,state,generation,checkpoint,evidence,result_kind,result_id,created,updated,work_kind) VALUES('job-priv',?,?,?,1,'source-digest','rk-2','queued',0,'queued','[]',NULL,NULL,?,?,'thread-reply')",
      priv.id,
      agent.agent_id,
      owner.actor.id,
      s.clock(),
      s.clock(),
    )

    const handler = api(s, { agentAccess: access })
    const res = await handler(new Request('https://stream.example.org/v1/aksara/jobs/job-sse/stream'))
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type') ?? '', /text\/event-stream/)
    const body = await res.text()
    assert.match(body, /event: status/)
    assert.match(body, /event: delta/)
    assert.match(body, /event: done/)

    const denied = await handler(new Request('https://stream.example.org/v1/aksara/jobs/job-priv/stream'))
    assert.equal(denied.status, 404)
  } finally {
    s.close()
  }
})

test('DecisionModelPort adapters (clef, keyed, heuristic) honor confidence handoffs and domain triage', async () => {
  assert.equal(classifyHandoff(0.9, 0.85), 'accept')
  assert.equal(classifyHandoff(0.7, 0.6), 'review')
  assert.equal(classifyHandoff(0.3, 0.2), 'abstain')

  const clef = clefDecisionAdapter({
    run: async () => ({
      answers: {
        entry: { choice: 'danau-tigi', confidence: 0.9, probabilities: { 'danau-tigi': 0.92, none: 0.08 } },
        durable: { noul: 0.88 },
        inRegion: { noul: 0.94 },
      },
    }),
  })
  const p = await triagePercakapan(clef, 'Pemandangan pagi di Danau Tigi sangat tenang.', [{ slug: 'danau-tigi', title: 'Danau Tigi' }])
  assert.equal(p.slug, 'danau-tigi')
  assert.equal(p.handoff, 'accept')

  const c = await triagePeriksaClaim(clef, { subject: 'Kata air', statement: 'Dalam bahasa Mee disebut uwo', source: 'Kamus' })
  assert.equal(c.worthReview, true)

  const gOff = await disambiguateNewsGeo(clef, { title: 'Festival di Flores', places: [{ slug: 'flores', name: 'Flores' }] })
  assert.equal(gOff.relevant, false)
  assert.equal(gOff.adapter, 'gazetteer-fast-path')

  const keyed = keyedDecisionAdapter({
    chat: async () => ({
      text: '{"entry":{"choice":"danau-tigi","probability":0.85,"confidence":0.82}}',
      model: 'mock-decision',
      route: 'key',
      inputTokens: 10,
      outputTokens: 10,
    }),
  })
  const kp = await triagePercakapan(keyed, 'Cerita dari Danau Tigi', [{ slug: 'danau-tigi', title: 'Danau Tigi' }])
  assert.equal(kp.handoff, 'accept')

  const heur = heuristicDecisionAdapter()
  const hp = await triagePercakapan(heur, 'Pagi di Danau Tigi dekat kampung', [{ slug: 'danau-tigi', title: 'Danau Tigi' }])
  assert.equal(hp.slug, 'danau-tigi')
  assert.equal(hp.handoff, 'review')
})
