/**
 * The Kamus card in a thread (the internal note "kamus card voice" §1).
 *
 * Kamus in posts (src/kamus/kamus-ask.ts) underlines words one at a time. The card is its thread form: under a post that
 * holds words from a written source (Steltenpool 1969, a TransNewGuinea.org list), members see **one** card that
 * swipes through those words. Each word shows the source's meaning with its citation and asks whether that meaning
 * is still used today: Ya, Bukan (with today's meaning written in the card) or Tidak tahu.
 *
 * - Scope. Only a community linked to a language: its own "Bahasa yang dipakai" (the Kamus language), or the language
 *   label of the lembaga it belongs to. Only members see it; visitors and other communities never do.
 * - Answers go into Periksa. The source's meaning becomes a claim the first time anyone answers it; *Bukan* adds the
 *   member's meaning as a new claim beside it (its parent), carrying the citation, and never edits the source entry.
 * - It is a card, not a post. Aksara has no posting mandate in most communities, so the node writes the card's lines
 *   in code, in the register of the thread (src/aksara/aksara-register.ts), and no model reads anything here. That is why
 *   the card works the same in a private community.
 * - Rights. Non-commercial sources may be shown here because this is community use; the card never feeds anything
 *   paid, and the meanings members send belong to their community.
 */
import { randomUUID } from 'node:crypto'
import { EtnosCore, Fault } from '../core/core.ts'
import { Periksa, type Evidence } from '../knowledge/periksa.ts'
import { Kamus, CONTACT_LANGUAGES, norm as kamusNorm, type KamusLexicon, type SeedEntry } from './kamus.ts'
import { KamusAsk, sourceLabel, sentenceAround, plainOfMarkdown } from './kamus-ask.ts'
import { isNonCommercial } from '../knowledge/licence.ts'
import { postState } from '../posts/visibility.ts'
import { registerFor, type Register } from '../aksara/aksara-register.ts'
import { tokenize } from '../../apps/web/src/shared/kamus-text.ts'

/** Most words on one card, and most cards in one thread. */
export const CARD_WORDS = 5
export const THREAD_CARDS = 12
const ENGLISH = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'from', 'you', 'are', 'was', 'not', 'but', 'have', 'has', 'will', 'can', 'what', 'when', 'where', 'how', 'why', 'who', 'all', 'one', 'our', 'your', 'their', 'they', 'them', 'there', 'here', 'about', 'into', 'out', 'just', 'like', 'yes', 'okay'])

type Sense = { lemma: string; norm: string; gloss: string; source: string; licence: string; page: number | null; citation: string }
type EntryRow = { id: string; lemma: string; norm: string; gloss: string; source: string; licence: string; page: number | null; claim_id: string | null }
export type CardLanguage = { code: string; name: string; via: 'bahasa' | 'lembaga'; lembaga: { id: string; title: string } | null }
export type CardWord = { key: string; form: string; lemma: string; gloss: string; source: string; citation: string; page: number | null; licence: string; nonCommercial: boolean }
export type Card = { postId: string; words: CardWord[] }
export type CardAnswer = 'yes' | 'no' | 'skip'

/** Aksara's fixed lines on the card, one set per register. Casual is warm with a light tease about the old book;
 * calm is plain and factual. */
export const CARD_LINES = {
  santai: {
    intro: (n: number) => n > 1 ? `Sa dapat ${n} kata ini di kamus lama. Kamus itu su lebih tua dari tong pu bapa-bapa, jadi sa mo tanya. Artinya masih sama ka, atau tong su pake lain?` : 'Sa dapat kata ini di kamus lama. Kamus itu su lebih tua dari tong pu bapa-bapa, jadi sa mo tanya. Artinya masih sama ka, atau tong su pake lain?',
    yes: 'Oke, sa catat. Kamus tua itu ternyata masih tau juga. Yang lain nanti ikut cek.',
    sent: 'Mantap, ko pu arti su masuk Periksa, di samping arti lama. Kalo yang lain setuju, kamus tua itu dapat pelajaran baru.',
    skip: 'Santai sudah, sa tanya yang lain saja.',
  },
  tenang: {
    intro: (n: number) => n > 1 ? `${n} kata dalam tulisan ini tercatat di kamus lama. Apakah artinya masih dipakai sekarang?` : 'Kata ini tercatat di kamus lama. Apakah artinya masih dipakai sekarang?',
    yes: 'Jawaban ini sudah dicatat di Periksa.',
    sent: 'Arti ini sudah masuk ke Periksa, di samping arti lama. Anggota lain akan memeriksanya.',
    skip: 'Pertanyaan ini dilewati.',
  },
} satisfies Record<Register, unknown>

/** Spellings stretched for emphasis ("noukaiii") with every run of three or more letters cut to one, then to two.
 * A word without such a run has no other form, so ordinary double letters are never touched. */
export function unstretched(word: string): string[] {
  if (!/(\p{L})\1{2,}/u.test(word)) return []
  return [...new Set([word.replace(/(\p{L})\1{2,}/gu, '$1'), word.replace(/(\p{L})\1{2,}/gu, '$1$1')])]
}
/** A scanned meaning can end in a broken cross-reference ("ibuku (zie/see/"); the card shows it without that tail. */
export const shownGloss = (g: string) => g.replace(/\s*\((?:zie|see)\b[^)]*$/i, '').replace(/[\s,;:(/=]+$/, '').trim()
/** A short stable code for a meaning, so a card key names one sense of one source. */
function digest(s: string) {
  let h = 0x811c9dc5
  for (const c of s) { h ^= c.codePointAt(0)!; h = Math.imul(h, 0x01000193) >>> 0 }
  return h.toString(36)
}

export class KamusCards {
  private s: EtnosCore
  private kamus: Kamus
  private ask: KamusAsk
  private periksa: Periksa
  private lexicon: KamusLexicon
  private senses = new Map<string, Map<string, Sense>>()
  constructor(store: EtnosCore, kamus: Kamus, ask: KamusAsk, lexicon: KamusLexicon) { this.s = store; this.kamus = kamus; this.ask = ask; this.periksa = new Periksa(store); this.lexicon = lexicon }

  /** The language whose written sources the card reads: the community's Kamus language, or else the language
   * label of the lembaga the community belongs to. Null means no card here. */
  language(communityId: string): CardLanguage | null {
    const set = this.kamus.settings(communityId)
    if (set.language) return { code: set.language, name: set.languageName, via: 'bahasa', lembaga: null }
    const rows = this.s.all<{ id: string; title: string; name: string; aliases: string }>(
      "SELECT g.id,g.title,c.title name,c.aliases FROM spaces sp JOIN groups g ON g.id=sp.group_id JOIN record_contexts l ON l.record_kind='group' AND l.record_id=g.id JOIN contexts c ON c.id=l.context_id WHERE sp.community_id=? AND c.kind='language' AND c.active=1 ORDER BY l.created", communityId)
    for (const r of rows) {
      const code = (JSON.parse(r.aliases) as string[]).find((a) => a.startsWith('glottocode:'))?.slice(11)
      if (code && !CONTACT_LANGUAGES.has(code)) return { code, name: this.lexicon.seeds[code]?.language.name ?? r.name, via: 'lembaga', lembaga: { id: r.id, title: r.title } }
    }
    return null
  }

  /** The first sense with an Indonesian meaning for each spelling of a language's written sources. */
  private sensesOf(code: string) {
    const hit = this.senses.get(code)
    if (hit) return hit
    const set = this.lexicon.seeds[code], out = new Map<string, Sense>()
    // Headwords first, then other spellings, so "noukai" finds its own entry before the one that lists it as a variant.
    const senses = (set?.entries ?? []).flatMap((e) => { const sense = this.sense(e, set!.sources); return sense ? [{ e, sense }] : [] })
    for (const { sense } of senses) if (!out.has(sense.norm)) out.set(sense.norm, sense)
    for (const { e, sense } of senses) for (const v of e.variants ?? []) { const form = kamusNorm(String(v.form ?? '')); if (form && !out.has(form)) out.set(form, sense) }
    this.senses.set(code, out)
    return out
  }
  private sense(e: SeedEntry, sources: Record<string, { licence: string; citation?: string }>): Sense | null {
    // The same clean-up as Kamus.importSeed, so a card's entry and an imported one are the same row.
    const lemma = (e.modern || e.lemma).trim().replace(/^[.·,;:]+/, ''), gloss = (e.gloss_id ?? '').trim()
    if (!lemma || !gloss || !shownGloss(gloss) || !/^-?[\p{L}][\p{L}'-]*$/u.test(lemma)) return null
    return { lemma, norm: kamusNorm(lemma), gloss, source: e.source, licence: sources[e.source]?.licence ?? '', page: e.page ?? null, citation: sourceLabel('seed:' + e.source) }
  }

  /** The words of one post that the written sources hold, each lemma once, in the order they are written. */
  private wordsOf(text: string, senses: Map<string, Sense>, used: Set<string>) {
    const out: { form: string; sense: Sense; token: ReturnType<typeof tokenize>[number] }[] = []
    for (const t of tokenize(text)) {
      if (out.length >= CARD_WORDS) break
      if (t.skip || t.norm.length < 3) continue
      for (const form of [t.norm, ...unstretched(t.norm)]) {
        // A word that is also Indonesian, Papuan Malay or English ("ama", "bagusss") is never asked about.
        if (this.lexicon.contact.has(form) || ENGLISH.has(form)) break
        const sense = senses.get(form)
        if (!sense) continue
        if (!used.has(sense.norm)) { used.add(sense.norm); out.push({ form: t.text, sense, token: t }) }
        break
      }
    }
    return out
  }
  private entryFor(communityId: string, sense: Sense) {
    return this.s.get<EntryRow>('SELECT id,lemma,norm,gloss,source,licence,page,claim_id FROM kamus_entries WHERE community_id=? AND norm=? AND source=? AND gloss=? ORDER BY created LIMIT 1', communityId, sense.norm, 'seed:' + sense.source, sense.gloss)
  }
  /** True while this member still has the word's question open: no settled claim, no answer and no skip of theirs. */
  private open(actor: string, communityId: string, sense: Sense) {
    const e = this.entryFor(communityId, sense)
    if (!e) return true
    if (this.s.get('SELECT 1 FROM kamus_answers_skipped WHERE actor_id=? AND community_id=? AND key=?', actor, communityId, 'entry:' + e.id)) return false
    if (!e.claim_id) return true
    const c = this.s.get<{ state: string }>('SELECT state FROM claims WHERE id=?', e.claim_id)
    if (!c || c.state === 'withdrawn') return true
    if (c.state !== 'open') return false
    return !this.s.get('SELECT 1 FROM claim_answers WHERE claim_id=? AND actor_id=?', e.claim_id, actor)
  }
  private view(sense: Sense, form: string): CardWord {
    return { key: `seed:${sense.source}:${sense.norm}:${digest(sense.gloss)}`, form, lemma: sense.lemma, gloss: shownGloss(sense.gloss), source: sense.source, citation: sense.citation, page: sense.page, licence: sense.licence, nonCommercial: isNonCommercial(sense.licence) }
  }
  private isMember(actor: string | undefined, communityId: string) {
    return !!actor && this.s.actor(actor).kind === 'human' && !!this.s.membership(actor, communityId)
  }

  /** The cards of one thread for this reader. Visitors, agents and other communities get none. */
  thread(viewer: string | undefined, postId: string) {
    const s = this.s, seen = s.getPost(viewer, postId), rootId = seen.rootId, communityId = seen.community_id
    const none = { rootId, register: 'santai' as Register, lines: null as null | { yes: string; sent: string; skip: string }, language: null as null | { code: string; name: string }, cards: [] as (Card & { text: string })[] }
    if (!this.isMember(viewer, communityId)) return none
    const language = this.language(communityId)
    if (!language) return none
    const senses = this.sensesOf(language.code)
    if (!senses.size) return none
    const choice = registerFor(s, { communityId, postId: rootId }), register = choice.register, line = CARD_LINES[register]
    // A thread about a disaster or a death is no place for a vocabulary question, so it gets no card at all.
    const quiet = choice.reason === 'bencana' || choice.reason === 'berita-berat'
    const posts = s.all<{ id: string; text: string; content: string }>(
      `SELECT p.id,p.text,p.content FROM posts p JOIN actors a ON a.id=p.author_id WHERE p.root_id=? AND p.community_id=? AND ${postState('live')} AND a.kind='human' ORDER BY p.created,p.id LIMIT 300`, rootId, communityId)
    const used = new Set<string>(), cards: (Card & { text: string })[] = []
    for (const p of posts) {
      if (quiet || cards.length >= THREAD_CARDS) break
      const markdown = (JSON.parse(p.content || '{}') as { format?: string }).format === 'markdown'
      const words = this.wordsOf(markdown ? plainOfMarkdown(p.text) : p.text, senses, used).filter((w) => this.open(viewer!, communityId, w.sense)).map((w) => this.view(w.sense, w.form))
      if (words.length) cards.push({ postId: p.id, words, text: line.intro(words.length) })
    }
    return { rootId, register, lines: { yes: line.yes, sent: line.sent, skip: line.skip }, language: { code: language.code, name: language.name }, cards }
  }

  /** One answer from a card: yes or no counts toward the claim's quorum; no with a meaning also proposes that
   * meaning beside the source; skip only ends the question for this member. Agents never answer. */
  answer(actor: string, communityId: string, b: { key?: unknown; answer?: unknown; text?: unknown; postId?: unknown }) {
    const s = this.s
    return s.tx(() => {
      s.requireMember(actor, communityId)
      if (s.actor(actor).kind !== 'human') throw new Fault(403, 'Human participant required')
      const language = this.language(communityId)
      if (!language) throw new Fault(409, 'This community has no Kamus card')
      const answer = b.answer
      if (answer !== 'yes' && answer !== 'no' && answer !== 'skip') throw new Fault(400, 'Invalid answer')
      const text = typeof b.text === 'string' ? b.text.replace(/\s+/g, ' ').trim().slice(0, 160) : ''
      // The post gives the example sentence; it must be a visible post of this community that holds the word.
      const post = typeof b.postId === 'string' ? s.get<{ id: string; text: string }>(`SELECT id,text FROM posts WHERE id=? AND community_id=? AND ${postState('live', '')}`, b.postId, communityId) : undefined
      const sense = this.resolve(language.code, b.key)
      let entry = this.entryFor(communityId, sense)
      if (!entry) {
        // The source's entry joins this community's Kamus as it is written in the source, the same row that loading
        // the whole source would make.
        s.run('INSERT INTO kamus_entries(id,community_id,lemma,norm,gloss,pos,context,source,licence,page,state,claim_id,uses,speakers,examples,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          randomUUID(), communityId, sense.lemma, sense.norm, sense.gloss, '', '', 'seed:' + sense.source, sense.licence, sense.page, 'seed', null, 0, 0, '[]', s.clock(), s.clock())
        entry = this.entryFor(communityId, sense)!
      }
      const key = 'entry:' + entry.id
      if (answer === 'skip') {
        s.run('INSERT OR IGNORE INTO kamus_answers_skipped VALUES(?,?,?,?)', actor, communityId, key, s.clock())
        return { ok: true, answer, claimId: null, meaningClaimId: null }
      }
      const claimId = this.ask.claimFor(actor, communityId, key, post?.id)
      this.periksa.answer(actor, claimId, { answer })
      let meaningClaimId: string | null = null
      if (answer === 'no' && text) {
        const page = sense.page ? ', hlm. ' + sense.page : ''
        const evidence: Evidence[] = [{ text: `Arti dalam ${sense.citation}${page}: "${sense.lemma}" artinya "${shownGloss(sense.gloss)}".`, source: `${sense.citation}${page}${sense.licence ? ', ' + sense.licence : ''}` }]
        const token = post ? tokenize(post.text).find((t) => t.norm === sense.norm || unstretched(t.norm).includes(sense.norm)) : undefined
        if (post && token) evidence.push({ text: sentenceAround(post.text, token).slice(0, 240), postId: post.id })
        meaningClaimId = this.ask.meaningToday(actor, communityId, sense.lemma, text, { parentId: claimId, postId: post?.id, statement: `"${sense.lemma}" sekarang dipakai dengan arti "${text}".`, evidence })
      }
      return { ok: true, answer, claimId, meaningClaimId }
    })
  }
  /** A card key names one sense of one written source of the community's language; anything else is refused. */
  private resolve(code: string, raw: unknown): Sense {
    const key = typeof raw === 'string' ? raw.slice(0, 200) : ''
    const [kind, source, norm, hash] = key.split(':')
    if (kind !== 'seed' || !source || !norm || !hash) throw new Fault(400, 'Unknown word')
    const set = this.lexicon.seeds[code]
    for (const e of set?.entries ?? []) {
      if (e.source !== source) continue
      const sense = this.sense(e, set!.sources)
      if (sense && sense.norm === norm && digest(sense.gloss) === hash) return sense
    }
    throw new Fault(404, 'Not found')
  }
}
