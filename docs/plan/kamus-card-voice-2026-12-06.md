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
