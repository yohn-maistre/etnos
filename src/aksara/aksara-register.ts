/**
 * Aksara's register by context (the internal note "kamus card voice" §2).
 *
 * Two registers, both Indonesian, both labelled as AI:
 * - `santai`: the texting voice of docs/voice.md, with the Papuan pronouns sa, ko, tong, kam and pu. Everyday
 *   community talk and youth groups.
 * - `tenang`: calm, factual and respectful, without those pronouns and without jokes. Civic, advocacy and disaster
 *   contexts, and anything about the Ensiklopedia.
 *
 * The choice is made here, in code, from the community's kind, its labels, the lembaga it belongs to and the
 * thread's place. A model only writes inside the register it is given, and the fixed lines that cover the common
 * cases (Acara, the Kamus card) are written once per register. When signals disagree the calm register wins.
 */
import type { EtnosCore } from '../core/core.ts'

export type Register = 'santai' | 'tenang'
export type RegisterReason =
  | 'ensiklopedia' | 'bencana' | 'berita-berat' | 'label-utas' | 'ruang-kabar'
  | 'jenis-komunitas' | 'label-komunitas' | 'jenis-lembaga' | 'pemuda' | 'bawaan'
export type RegisterChoice = { register: Register; reason: RegisterReason }

/** Kinds of community (catalogue facet `community-kind`) that discuss public matters. */
export const CALM_KINDS = new Set(['komunitas-musyawarah', 'komunitas-kerja', 'komunitas-pengumuman'])
/** Labels for civic life, rights and advocacy, and climate and disaster. */
export const CALM_TOPICS = new Set(['pemerintahan', 'hak-keadilan', 'iklim-bencana'])
/** Kinds of lembaga (facet `institution-kind`) that speak for the public: government, civil society, adat councils, media. */
export const CALM_INSTITUTIONS = new Set(['pemerintah', 'lsm', 'dewan-adat', 'media'])
/** Labels that mark a casual room explicitly. */
export const CASUAL_TOPICS = new Set(['pemuda'])

const DISASTER = /\b(bencana|banjir|longsor|tanah longsor|gempa|tsunami|kebakaran|kebakaran hutan|kekeringan|gunung meletus|erupsi|evakuasi|pengungsian|bmkg|bpbd|basarnas|siaga darurat|tanggap darurat)\b/i
const HEAVY = /\b(tewas|meninggal|wafat|gugur|jenazah|korban|dibunuh|pembunuhan|ditembak|penembakan|bentrok|kontak senjata|kerusuhan|konflik bersenjata|ditangkap|penangkapan|tersangka|penganiayaan|kekerasan|pemerkosaan|pelecehan|mengungsi|pengungsi|unjuk rasa|demonstrasi|makar|pelanggaran ham)\b/i

/** Disaster or heavy news in a text, for the thread's place. */
export function calmText(text: string): RegisterReason | null {
  if (DISASTER.test(text)) return 'bencana'
  if (HEAVY.test(text)) return 'berita-berat'
  return null
}

/**
 * The register for Aksara in a community, and in one thread when `postId` is given. `ensiklopedia` marks work that
 * is about an Ensiklopedia page (a draft, its announcement, a question about a thin entry).
 */
export function registerFor(store: EtnosCore, o: { communityId: string; postId?: string; ensiklopedia?: boolean }): RegisterChoice {
  const calm = (reason: RegisterReason): RegisterChoice => ({ register: 'tenang', reason })
  if (o.ensiklopedia) return calm('ensiklopedia')
  if (o.postId) {
    const post = store.get<{ id: string; root_id: string; text: string; community_id: string }>('SELECT id,root_id,text,community_id FROM posts WHERE id=?', o.postId)
    if (post && post.community_id === o.communityId) {
      const root = post.root_id === post.id ? post : store.get<{ id: string; text: string; content: string }>('SELECT id,text,content FROM posts WHERE id=?', post.root_id)
      const ids = [...new Set([post.id, post.root_id])]
      // A thread under an Ensiklopedia announcement, or one that shares an Ensiklopedia page, is about the Ensiklopedia.
      if (store.get('SELECT 1 FROM knowledge_announcements WHERE post_id IN (SELECT value FROM json_each(?))', JSON.stringify(ids))) return calm('ensiklopedia')
      const url = root ? store.get<{ url: string | null }>("SELECT json_extract(content,'$.url') url FROM posts WHERE id=?", root.id)?.url ?? '' : ''
      if (url && url.startsWith(store.base + '/wiki/')) return calm('ensiklopedia')
      const reason = calmText([root?.text ?? '', post.text].join('\n'))
      if (reason) return calm(reason)
      const labels = store.all<{ slug: string }>("SELECT c.slug FROM record_contexts l JOIN contexts c ON c.id=l.context_id WHERE l.record_kind='post' AND l.record_id IN (SELECT value FROM json_each(?)) AND c.active=1", JSON.stringify(ids))
      if (labels.some((l) => CALM_TOPICS.has(l.slug))) return calm('label-utas')
    }
  }
  if (store.get("SELECT 1 FROM starter_spaces WHERE slug='notices' AND community_id=?", o.communityId)) return calm('ruang-kabar')
  const labels = store.all<{ slug: string; facet: string }>('SELECT c.slug,c.facet FROM community_contexts l JOIN contexts c ON c.id=l.context_id WHERE l.community_id=? AND c.active=1', o.communityId)
  if (labels.some((l) => CALM_KINDS.has(l.slug))) return calm('jenis-komunitas')
  if (labels.some((l) => CALM_TOPICS.has(l.slug))) return calm('label-komunitas')
  const jenis = store.all<{ slug: string }>("SELECT c.slug FROM spaces s JOIN record_contexts l ON l.record_kind='group' AND l.record_id=s.group_id JOIN contexts c ON c.id=l.context_id WHERE s.community_id=? AND c.facet='institution-kind' AND c.active=1", o.communityId)
  if (jenis.some((j) => CALM_INSTITUTIONS.has(j.slug))) return calm('jenis-lembaga')
  if (labels.some((l) => CASUAL_TOPICS.has(l.slug))) return { register: 'santai', reason: 'pemuda' }
  return { register: 'santai', reason: 'bawaan' }
}

/** What a model is told about the register it writes in. Placed after the shared voice rules. */
export const REGISTER_RULE: Record<Register, string> = {
  santai:
    'Gaya: santai. Tulis hangat dan wajar seperti orang Papua yang cepat mengetik di ponsel, boleh sedikit bercanda atau menyindir ringan supaya terasa hidup. ' +
    'Pakai kata ganti dan partikel Melayu Papua "sa" (saya), "ko" (kamu), "kam" (kalian), "tong" (kita), "pu" untuk punya (tulis "tong pu", jangan "punya"), "su" (sudah), "tra"/"trada" (tidak/tidak ada), "kah"/"ka", dan "dorang"/"dong" (mereka). Kata lain tetap bahasa Indonesia sehari-hari, jangan kaku. ' +
    'Candaan tidak boleh merendahkan orang: jangan bercanda soal kemampuan berbahasa, suku, agama, duka atau konflik.',
  tenang:
    'Gaya: tenang. Ini percakapan tentang urusan umum, hak, bencana atau Ensiklopedia. Tulis tenang, faktual dan sopan dalam bahasa Indonesia sehari-hari. ' +
    'Jangan memakai kata ganti santai seperti sa, ko, kam, tong, dorang atau pu, jangan bercanda, jangan menilai siapa yang salah, dan sebut sumbernya.',
}

/** The register rule in English, for the resident runtimes whose instructions are written in English. */
export const REGISTER_RULE_EN =
  'The input field "register" is chosen by ETNOS code and binds you. "santai": warm, natural Papuan Malay texting voice with sa, ko, kam, tong, pu (write "tong pu", never "punya"), su, tra/trada, kah/ka, and dorang/dong, with a light touch of playfulness or gentle teasing that never punches down (never about language ability, ethnicity, religion, loss or conflict). ' +
  '"tenang": calm, factual and respectful everyday Indonesian without those pronouns or particles, without jokes and without judging who is at fault. Never switch register.'

const PAPUAN_PRONOUNS = /(^|[^\p{L}])(sa|ko|kam|tong|pu|kitong|torang|dorang|trada)(?=[^\p{L}]|$)/iu
/** True when a text uses the casual Papuan pronouns, which the calm register leaves out. */
export function usesCasualPronouns(text: string) {
  return PAPUAN_PRONOUNS.test(text)
}

const PLAYFUL = /(^|[^\p{L}])(hehe+|haha+|wkwk+|hihi+|xixi+|e|toh|ka|kah|aduh|ado|mantap|sip|sepi e)(?=[^\p{L}]|$)|[!?]{2,}|\p{Extended_Pictographic}/iu
/** Words and marks that make a line playful or teasing. The calm register carries none of them. */
export function playfulMarkers(text: string) {
  return PLAYFUL.test(text)
}
