/** Which language a post is in, for the Translate button (docs/plan/english-interface-2026-12-06.md, part 2).
 *
 * A cheap guess from common words, never a model. It knows two languages: Indonesian (Papuan Malay counts as
 * Indonesian) and English. Anything else, a post mostly in Mee or another language of Tanah Papua, a mixed post, or
 * a post too short to tell, gets `null`, and `null` means no button.
 *
 * Shared by the web app and the node (the node checks the guess again before any model call). No imports beyond the
 * Kamus tokeniser, no I/O. */
import { tokenize } from './kamus-text.ts'
import { CARD_FENCE } from './cards/fence.ts'
import { splitSources } from './sources.ts'

export type PostLanguage = 'id' | 'en'

// Common Indonesian and Papuan Malay words: function words, pronouns, particles and everyday verbs and nouns.
const ID = new Set(`yang dan di ke dari ini itu tidak tak tra trada nggak gak enggak ada adalah akan sudah su sudah telah
sedang lagi masih belum bisa dapat harus mau ingin untuk buat bikin dengan deng sama pada kepada oleh karena karna tapi
tetapi namun atau jadi kalau kalo kitorang kita kami saya sa aku ko kau kam kamu kalian dia de dong tong torang mereka
pu punya nya juga saja sja cuma hanya sangat sekali banyak semua setiap begitu begini seperti sebagai tentang dalam
luar atas bawah antara sampai hingga sejak setelah sesudah sebelum ketika saat waktu hari besok kemarin tadi nanti
sekarang baru lama apa siapa mana kapan bagaimana kenapa mengapa berapa iya bukan jangan mari ayo tolong terima kasih
selamat pagi siang sore malam orang anak mama bapa bapak ibu kaka kakak adik ade rumah kampung kota jalan makan minum
pergi pigi pi datang kasih lihat liat tahu tau bilang omong cerita kerja sekolah gereja tanah air hutan gunung sungai
danau laut baik bagus besar kecil lain sendiri satu dua tiga empat lima pun lah kah dulu eh ni tu sini situ sana
tahun bulan minggu depan kemudian lalu masih lebih kurang paling bersama semoga mohon silakan supaya agar bahwa
memang mungkin pernah selalu sering jika bila maka tempat cara hal kata bahasa teman saudara keluarga masyarakat
warga kampung kami dorang macam begitu sudah`.split(/\s+/))

const EN = new Set(`the a an and or but of in on at by for with from about as into over after before than then if
because while is are was were be been being am do does did done have has had will would can could should may might
must not no yes it its this that these those there here what which who whom whose when where why how my mine you your
yours we us our ours they them their theirs he him his she her hers all any some many much more most other such only
also just very really people time day year today tomorrow yesterday new good one two three first like get got go
going went make made know think see saw come came want use say said thing things way well even back still again
never always often our its let please thank thanks hello morning evening night week month next last every each both
few little long great small big old young same own little right left work home school church village city river
lake mountain forest land water food family friend friends language word words`.split(/\s+/))

// Words that both languages, or Papuan Malay particles, share in writing; they count for neither.
const NEUTRAL = new Set(['to', 'so', 'me', 'e', 'ka', 'mo', 'de', 'i'])
for (const w of NEUTRAL) { ID.delete(w); EN.delete(w) }

// Affixes that mark an Indonesian or an English word not in the lists. They weigh half a common word.
const ID_FORM = [/^(mem|men|meng|meny|ber|ter|per)\p{L}{3,}$/u, /^di\p{L}{3,}(kan|i)$/u, /^\p{L}{3,}(kan|nya|lah)$/u, /^(pe|pem|pen|peng|ke)\p{L}{3,}an$/u]
const EN_FORM = [/^\p{L}{3,}(tion|tions|sion|ness|ment|ments|ly|ed)$/u, /^\p{L}{2,}'s$/u]

/** The counts behind a guess, for tests and for the node's log. */
export function languageCounts(text: string) {
  let words = 0, id = 0, en = 0
  for (const t of tokenize(text)) {
    if (t.skip) continue
    const w = t.norm.replace(/’/g, "'")
    if (!w || NEUTRAL.has(w)) continue
    words++
    if (ID.has(w)) id++
    else if (EN.has(w)) en++
    else if (ID_FORM.some((r) => r.test(w))) id += 0.5
    else if (EN_FORM.some((r) => r.test(w))) en += 0.5
  }
  return { words, id, en }
}

/** Indonesian, English, or null when the post is short, mixed or mostly in another language. */
export function guessLanguage(text: string): PostLanguage | null {
  const { words, id, en } = languageCounts(text)
  if (words < 3) return null
  const top = Math.max(id, en), other = Math.min(id, en)
  // Too few known words: a post mostly in Mee, another language of the land, or a third language.
  if (top / words < 0.3) return null
  // Both languages in strength: a mixed post.
  if (other > top * 0.25) return null
  return id > en ? 'id' : 'en'
}

/** The language to translate a post into for this interface, or null when it needs no button. */
export function translationTarget(text: string, locale: string): PostLanguage | null {
  if (locale !== 'id' && locale !== 'en') return null
  const language = guessLanguage(text)
  return language && language !== locale ? locale : null
}

/** The part of a post that is read and translated: an agent's card block and closing source sections stay as they are. */
export function postBody(text: string, agent: boolean, hasSources: boolean): string {
  const plain = agent ? text.replace(CARD_FENCE, '').trim() : text
  return agent && !hasSources ? splitSources(plain)?.body ?? plain : plain
}
