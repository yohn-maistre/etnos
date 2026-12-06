# W2: the Kamus card in a thread and Aksara's voice by context (design, 6 December 2026)

Wave W2 of [dasbor-2026-12-06.md](dasbor-2026-12-06.md). It comes from the launch teaser's product specs 1 and 2
(Abstraksi `brand/motion/teaser-v3.6/PRODUCT-FEEDBACK.md`), which the owner approved on 6 December 2026. It builds
on what P2 *Kamus in posts* already does, and does not replace it.

## 1. One Kamus card per reply, with today's meaning

- **Where it shows.** Only in a community linked to a language, or to an institution in that language's
  customary region, and only to its members. Threads elsewhere never get a card.
- **One card per reply.** A reply that holds several dictionary words, including stretched spellings such as
  "noukaiii" for *noukai*, gets **one** card that swipes through them (1 / 2, 2 / 2). It never gets one reply per
  word.
- **Today's meaning.** Each word shows its source gloss with its citation (for example Steltenpool 1969). Under it
  are *Ya*, *Bukan* and *Tidak tahu*. *Bukan* opens a text field inside the card (*Tulis arti yang dipakai
  sekarang*, *Kirim*). What is sent goes to the community's *Periksa* queue next to the old citation and never
  overwrites it. Aksara never votes in Periksa.
- **Rights.** Steltenpool 1969, D-PLACE and Papuan Voices stay out of anything paid (`src/licence.ts`). The card
  is community use, so this is allowed; the corrections people send belong to the community.
- **A card, not a post.** Like the Acara answers, the card is a thread card shown to the people who can read the
  thread, because Aksara has no posting mandate in most communities.

## 2. Aksara's voice by context

- **Casual threads** (everyday community talk, youth groups) get warm, natural Papuan Malay in the texting voice
  (sa, ko, tong, kam, pu).
- **Civic, advocacy, disaster and Ensiklopedia contexts** get a calm, factual and respectful register, still in
  Indonesian.
- The register is chosen by code from the community kind, its labels and the thread's place. A model only
  writes within the register it is given, and fixed lines (as in Acara) cover the common cases.
- **Unchanged:** always labelled AI, always cites its sources, never invents events or facts, Indonesian only,
  and no hosted model reads a private community.

## Tests

- No card outside linked communities or for non-members.
- One card for several words.
- A *Bukan* submission enters Periksa beside the citation, and the source gloss is unchanged.
- The register chosen for each context kind.
- A private community never reaches a hosted model.

## Built (6 December 2026)

### The Kamus card

- **Code.** `src/kamus-card.ts` (`KamusCards`), routes `GET /v1/posts/:id/kamus-cards` and
  `POST /v1/communities/:id/kamus/card`, and `apps/web/src/KamusThreadCard.svelte`, shown under the post it belongs
  to in `ThreadView.svelte` and `ThreadBranch.svelte`. No schema change was needed.
- **Where it shows.** A community is linked when it has its own Kamus language (*Bahasa yang dipakai*, or the
  operator's choice), or when it is a space of a lembaga that carries a language label. Only active human members see
  cards; visitors, non-members, agents and other communities get an empty list from the server.
- **Which words.** The words of each post in the thread (the opening post and every reply, by people only) that the
  language's written sources hold with an Indonesian meaning, headwords before other spellings. A spelling stretched
  for emphasis (a run of three or more of one letter, as in "noukaiii") folds to the word; an ordinary double letter
  is left alone. Indonesian, Papuan Malay and English words, names and words shorter than three letters are never
  asked about. At most five words on a card, each word once per thread, at most twelve cards in a thread. A word
  drops off a member's card once they answered or skipped it, or once its claim is settled.
- **Answers.** The first answer brings the source's entry into the community's Kamus exactly as the source writes it
  (the same row that loading the source would make) and opens its Periksa claim with the citation as evidence.
  *Ya* and *Bukan* count toward the quorum. *Bukan* with a meaning also proposes "`kata` sekarang dipakai dengan arti
  …" as a new claim whose parent is the source's claim; its evidence starts with the citation ("Arti dalam
  Steltenpool 1969, hlm. 260 …", with the licence) and then the sentence from the post. The source entry is never
  edited. The same meaning sent by a second member counts as agreeing. *Tidak tahu* only ends the question for that
  member. Agents cannot answer a card or vote in Periksa.
- **Rights.** The card shows the licence and "tidak untuk penggunaan komersial" for NC sources. It is free community
  use and feeds nothing paid; paid exports still go through `src/licence.ts`.
- **No model.** The card's lines are fixed and written by the node, so the card works the same in a private community.

### Aksara's register

- **Code.** `src/aksara-register.ts` (`registerFor`). The calm register (`tenang`) wins when any of these hold: the
  work is about the Ensiklopedia (a knowledge draft, an entry announcement, a question about a thin entry, a thread
  under an announcement or one that shares a `/wiki/` page); the thread's opening post or the asking post mentions a
  disaster or heavy news; the thread carries a civic, rights or disaster label; the community is the *Kabar &
  Diskusi* space, a *Forum musyawarah*, *Kelompok kerja* or *Pengumuman dan lowongan*, or is labelled *Pemerintahan*,
  *Hak & keadilan* or *Iklim, musim dan bencana*; or it belongs to a lembaga of the kind government, civil society,
  adat council or media. Otherwise the casual register (`santai`) applies, and a *Pemuda* label marks it explicitly.
- **Where it is used.** Autonomous posts (`aksara-auto.ts`: the system prompt adds the register's rule, the fallback
  lines come in both registers, and the gate refuses Papuan pronouns and playful marks in the calm register), resident
  thread replies (`ResidentInput.register`, passed in the prompt context, with the rule in both runtimes'
  instructions), the Acara lines (`EVENT_LINES` in `src/events.ts`) and the Kamus card (`CARD_LINES`).
- **Owner direction (6 December).** The casual register keeps the earlier texting voice and adds warmth and a light
  tease. The tease never punches down: never about language ability, ethnicity, religion, loss or conflict, and never
  in the calm register. A test checks that every calm fixed line has no Papuan pronoun and no playful marker.

Lead review on 6 December, before deploy:

- A thread about a disaster or a death (`bencana`, `berita-berat`) gets no Kamus card at all. A vocabulary question
  under a post about people evacuating is wrong in any register.
- *Ya*, *Bukan* and *Tidak tahu* carry equal weight. A filled *Ya* nudged people to confirm the 1969 meaning, which
  skews the data the card exists to collect.
- The casual card lines were rewritten with more play, per the owner's voice direction.

Casual fixed lines, for the owner to read:

- Kamus card, two words: *Sa dapat 2 kata ini di kamus lama. Kamus itu su lebih tua dari tong pu bapa-bapa, jadi sa mo
  tanya. Artinya masih sama ka, atau tong su pake lain?* The joke is on the dictionary, never on the people.
- After *Ya*: *Oke, sa catat. Kamus tua itu ternyata masih tau juga. Yang lain nanti ikut cek.*
- After *Bukan* and *Kirim*: *Mantap, ko pu arti su masuk Periksa, di samping arti lama. Kalo yang lain setuju, kamus
  tua itu dapat pelajaran baru.*
- After *Tidak tahu*: *Santai sudah, sa tanya yang lain saja.*
- Acara, nothing found: *Sa su cek, belum ada acara minggu ini yang tercatat. Sepi e. Kalau tong ada rencana, tulis di
  sini lalu minta sa bikin drafnya.*
- Acara, published: *Acara ini su terbit. Jangan lupa datang e.*

The calm versions: *Kata ini tercatat di kamus lama. Apakah artinya masih dipakai sekarang?*, *Arti ini sudah masuk
ke Periksa, di samping arti lama. Anggota lain akan memeriksanya.*, *Belum ada acara minggu ini yang tercatat. Rencana
acara dapat ditulis di sini, lalu Aksara dapat diminta menyiapkan drafnya.*

### Changed from the design

- **The opening post gets a card too**, not only replies, because a thread that opens in the language would otherwise
  show nothing until someone replies.
- **"An institution in that language's customary region"** is read as the lembaga's own language label. The data has
  no link from a language to a customary region (the suku seed leaves Ekari without one), so the code cannot check the
  region; the lembaga's stewards state the language instead.
- **The Ensiklopedia announcement and the daily question about a thin entry** now use the calm register, since they
  are Ensiklopedia contexts. News posts follow their community.
- **Meanings only in English** (most TransNewGuinea.org glosses for Ekari) are left off the card, so it asks in
  Indonesian only. A scanned meaning that ends in a broken cross-reference ("ibuku (zie/see/") is shown without that
  tail; the stored entry keeps the source's text.

### Tests

`test/kamus-card.test.ts` (seven tests: scope, stretched spellings, one card for several words, *Bukan* into Periksa
beside the citation with the source unchanged, the lembaga link, agents cannot vote, a private community with no model
call and no resident) and `test/aksara-register.test.ts` (five tests: the register for each context kind, the
thread's place, calm lines without pronouns or playful marks, the calm gate, the resident prompt).
