# English interface

The web app (`apps/web`) has two interface languages, Indonesian and English. Indonesian is the default for everyone. English is shown only after a person chooses it. This page explains how the locale is chosen, how to add or change a string, what stays Indonesian on purpose, and what has been built.

## How the locale is chosen

- The locale is read in this order. First the saved choice on this device (`etnos.ui.lang` in localStorage, through `src/device-storage.ts`), then `?lang=en` on the address, then Indonesian.
- A `?lang=` on a shared link saves the choice when the device has none, and it is then taken off the address with `history.replaceState`. Addresses keep no language prefix.
- The browser's own language is never used.
- The picker is *Bahasa* / *Language*, with *Bahasa Indonesia* and *English*, each written in its own language. It sits in Pengaturan (the appearance card) and at the foot of the visitor menu. Choosing reloads the page, so every surface changes together.
- `document.documentElement.lang` is set before the app mounts.
- The custom strategy in `src/i18n.ts` only saves a choice when a person picks a language (`chooseLocale`). A visit never saves anything by itself.

## Paraglide

- The app uses Paraglide JS 3 (`@inlang/paraglide-js`) with its Vite plugin.
- `project.inlang/settings.json` lists `id` (the base locale) and `en`. Messages live in `messages/id.json` and `messages/en.json`, in the inlang message format. The format plugin loads from `node_modules`, so builds need no network.
- `project.inlang/paraglide.config.js` holds the compiler options, with the strategy `['custom-device', 'baseLocale']`.
- The generated `src/paraglide/` is not committed. `npm run i18n` compiles it, and `npm run check` and `npm test` run it first. `vite build` compiles through the plugin. A running `vite` dev server may need a restart after the messages change.
- `src/main.ts` imports `src/i18n.ts` first, so a module may call a message at load time (for example a list of labels) and still get the chosen locale.
- Message functions are referenced statically (`m.key()`), so unused messages are left out of the bundle. Both locales ship for every message that is used, because the locale lives in localStorage, which the Worker cannot see.

## Adding or changing a string

1. Pick a key in snake case with the surface's prefix, for example `thread_*`, `composer_*`, `community_*`, `dp_*` (Dasbor), `av_*` (Angka) or `common_*` for words used everywhere. Look for an existing key first (`common_cancel`, `common_close`, `common_retry`, `shell_login` and others).
2. Add the key to both `messages/id.json` and `messages/en.json`, with the same parameters in each.
3. In the component, `import { m } from './paraglide/messages.js'` (with the right relative path) and call `m.key()` or `m.key({ name })`.
4. Run `npm run i18n`, then `npm run check` and `npm test`.

Things to watch for:

- A local variable called `m` hides the import. An `{#each … as m}` loop or `{:then m}` block needs another name (`mem`, `mod`), or the file imports `{ m as t }`.
- Never build a sentence from pieces. Put the whole sentence in one message with parameters, so each language can order its words.
- Text that sits next to markup (a link inside a sentence) is split at the markup only, and the pieces are kept short.
- A message is plain text. Write `<5`, not `&lt;5`; Svelte escapes it.

### Plurals, dates and numbers

Indonesian has one form. English plurals use the `plural` selector:

```json
"si_approved_n": [{
  "declarations": ["input count", "local countPlural = count: plural"],
  "selectors": ["countPlural"],
  "match": { "countPlural=one": "{count} request approved.", "countPlural=*": "{count} requests approved." }
}]
```

Dates and numbers use `Intl` with `intlLocale()` from `src/i18n.ts`, which gives `id-ID`, or `en-GB` for English so the day comes before the month and the clock stays 24-hour. Event times stay in WIT. Never pass `'id'` or `'id-ID'` to `toLocaleString` or `Intl` in interface code.

### Copy

- Indonesian copy follows `docs/voice.md`.
- English is plain, neutral, short and in sentence case. No colon lists, no "not X but Y", no poetic phrasing, no eyebrows, no marketing tone.
- *Aksara*, *Kamus*, *Periksa*, *Ensiklopedia*, *Alun-Alun* and *Kios* stay as proper names, and so do place and community names. *Dasbor* is *Dashboard*. *Lembaga* is *Organisation* (British spelling throughout, as with `en-GB`). *Masuk* is *Sign in*. *Peta Kata* is *Word map*.

## Checks

`tests/i18n.test.ts` fails when

- a key is missing in either locale, or its parameters differ;
- a key is not snake case, or a message has an em dash or "not … but";
- a component or helper still has Indonesian interface text;
- an allow-list entry no longer matches anything.

The leftover check is `scripts/i18n-leftovers.mjs`. It scans every `.svelte` and `.ts` file under `src`: text between tags and quoted strings in components, quoted strings in helpers. It is a heuristic over common Indonesian words. Run `node scripts/i18n-leftovers.mjs` to see the list.

`scripts/i18n-allow.json` holds the exceptions. Under `files` are the files that stay Indonesian on purpose, each with its reason. Under a file's path are single strings that stay, such as data sent to the server. Under `*` are names allowed everywhere. Keep it tight: the test fails on an entry that no longer matches.

## What stays Indonesian

- **Content.** Posts, community names, the Ensiklopedia, Kamus entries and glosses, news, and anything Aksara writes. A public post can be translated on request (below).
- **What the node sends.** Push notifications, Aksara's fixed lines (for example on the thread's Kamus card), API error bodies, Ensiklopedia kind labels (`kindLabel`), Situs template and block names, lens band labels from `world-scale.ts`, and Aksara job slot labels. The web maps API errors by status code on the client (`apiErrorMessage`), and those messages are translated.
- **Helpers shared with the node.** `kamus-text.ts`, `post-language.ts`, `tentang-match.ts`, `world-scale.ts` and `lembaga-jenis.ts` cannot import Paraglide. `entri.ts` keeps its kind names so they match what the node sends.
- **Published Situs pages.** They are rendered by the Worker on their own address, which cannot read the device choice.
- **Messages written for someone else.** The invitation message a steward copies or sends by WhatsApp (`readyMessage` in `dasbor.ts`) and the WhatsApp greeting to a Kios seller (`kios.ts`) go to people whose language the sender chooses, so they stay Indonesian.
- **Instructions for the model.** `cards/library.ts`, since Aksara writes in Indonesian.
- **Unused components.** `KnowledgeMap.svelte` and `PapuaMap.svelte` are imported nowhere and were left as they are.

## Translating a post

A post gets *Terjemahkan* / *Translate* when its language differs from the interface locale and both are Indonesian or English (Papuan Malay counts as Indonesian). The guess is a word-list heuristic in `src/post-language.ts`, never a model; a post that is unsure, or mostly in an indigenous or third language, gets no button. Only public posts can be translated, the node checks that before any cache read or model call, and each translation is kept once for everyone. The translation shows in place with *Lihat teks asli* / *Show original* and a note that it was made by AI and may be wrong.

## Built

### 6 December 2026, first wave

Groundwork with Paraglide and the picker, the shell, the visitor path (Beranda, Jelajah, sign-in, invitations, threads, posts, communities, profiles, search, news), the composer and member settings, Aktivitas and the Kamus cards, shared dialogs, loaders, Kios and place events, and translating a post. Commits `18f9d15`, `f15fdbb`, `e7cd0db`, `24a33ed`, `37c1b7e` and `a07832e`.

### 6 and 7 December 2026, second wave

Every remaining surface, in these commits:

| Commit | Surfaces |
| --- | --- |
| `68a2da7` | Messages and the message key backup |
| `ff5fbbc` | Kamus tab, Periksa, Peta Kata, the language index |
| `daf8cd9` | Ensiklopedia entries and front, kind pages, knowledge map and explorer, wiki pages, the viewer, maps, datasets |
| `d8f414d` | Community management (Kelola, settings, labels, seasons, Local Contexts, founding, first run, wiki policy) |
| `029348b` | Lembaga, the Situs editor, offerings |
| `724391d` | About, Privacy, organisation and place pages, search, news |
| `28ef128` | The Dashboard (Overview, Numbers, Invitations, Moderation, Aksara, Content, System), keys, backups, agents |
| `336079e` | Aksara's card chrome, the showcase carousel, small helpers (media, voice, markdown, font pairs, branding) |
| `6d4636e` | Appearance base and accent names |
| `dc26f69` | The reply target in the composer and the QR label; the leftover check now covers every file |
| `b2704a1` | Layout at 390 px: the related-topics block in a thread keeps the gutter, and the Jelajah tabs scroll with a fade |

Decisions in this wave:

- **Lens labels.** The knowledge map's lens names, fields, needs and tray labels in `stage-layouts.ts` are converted, since they are client-only. The size, pace and level band labels still come from `world-scale.ts`, which the node shares, and stay Indonesian.
- **Appearance names.** Bases and accents get plain English names (*Field notes*, *Graphite*, *Mist*, *Paper*, *Stone*, *Ink*; *Lake ink*, *Moss*, *Dark ochre*, *Dusk*, *Deep sea*, *Clay*, *Leaf*, *Neutral*, *Sky*, *Sea*, *Ochre*, *Rose*). A gloss such as "Catatan lapangan (field notes)" was too long for the picker. *Abstraksi* and *Aksara* stay as names. Colour values, ids, defaults and the migration are unchanged.
- **Names.** Peta Kata is *Word map*, *Ruang makna* is *Meaning space*, the viewer is *Viewer*, *Peta pengetahuan* is *Knowledge map*. The first wave's *Dasbor* wording in the Aksara picker became *Dashboard*.

The page error "Cannot read properties of undefined (reading 'prev')" on the home page came from the sky strip. Acrux A and B are listed at the same rounded position in `sky-stars.ts`, and the strip keyed its stars by position, so at night, with the Southern Cross up, its keyed `{#each}` had a duplicate key. The development build reports that as `each_key_duplicate`; the production build fails inside the list update with the `prev` error. Stars are now keyed by their place in the catalogue (`72a9c12`), with a test in `tests/sky.test.ts`.

About 3,540 messages per locale now.

### Bundle

Main JS chunk, `vite build`:

| | Raw | Gzip |
| --- | --- | --- |
| Before the English interface (`c7ed0a0`) | 1,212.07 kB | 384.86 kB |
| End of the first wave | 1,318.16 kB | 411.72 kB |
| End of the second wave | 1,390.05 kB | 426.33 kB |

The second wave adds 71.9 kB raw and 14.6 kB gzip to the main chunk, almost all of it English strings for surfaces in that chunk. Lazy chunks (the Dashboard sections, the viewer, the Situs editor) carry their own strings.
