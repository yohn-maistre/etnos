# English interface (*antarmuka bahasa Inggris*)

Planned on 6 December 2026. The web app (`apps/web`) gets an English interface. Indonesian stays the default for everyone, and English is shown only after a person chooses it.

## How the locale is chosen

- The locale is read in this order: the saved choice on this device (`etnos.ui.lang` in localStorage, through `src/device-storage.ts`), then `?lang=en` on the address, then Indonesian.
- A `?lang=` on a shared link saves the choice when the device has none, and it is then taken off the address with `history.replaceState`. Addresses keep no language prefix.
- The browser language is never used.
- The picker is *Bahasa* / *Language*, with *Bahasa Indonesia* and *English*, each written in its own language. It sits in Pengaturan (the appearance card) and at the foot of the visitor menu. Choosing reloads the page, which is Paraglide's normal behaviour, so every surface changes together.
- `document.documentElement.lang` is set before the app mounts.

## Paraglide

- Paraglide JS 3 (`@inlang/paraglide-js`) with the Vite plugin, in a plain Svelte 5 and Vite app.
- `apps/web/project.inlang/settings.json` lists `id` (base) and `en`. Messages live in `apps/web/messages/id.json` and `en.json`, in the inlang message format. The format plugin is loaded from `node_modules`, not from a CDN, so builds need no network.
- `project.inlang/paraglide.config.js` holds the compiler options, with the strategy `['custom-device', 'baseLocale']`. The custom strategy lives in `src/i18n.ts`.
- The generated `src/paraglide/` is not committed. `npm run i18n` compiles it, and `npm run check` and `npm test` run it first. `vite build` compiles through the plugin.
- Message functions are referenced statically (`m.key()`), so unused messages tree-shake. Per-locale builds need Vite 8 and a server that picks the locale before serving the page; the locale here lives in localStorage, which the Worker cannot see, so both locales ship for each used message. The cost is reported in "Built".

## Keys and copy

- Keys are descriptive snake case, grouped by surface: `shell_*`, `scope_*`, `home_*`, `explore_*`, `login_*`, `invite_*`, `thread_*`, `post_*`, `community_*`, `common_*` and so on.
- `tests/i18n.test.ts` fails when a key is missing in either locale, when the parameters differ, or when a converted component still has Indonesian interface text (`scripts/i18n-leftovers.mjs`, a heuristic over text nodes and quoted strings; proper names go in `scripts/i18n-allow.json`).
- Indonesian copy stays as it is. English is plain, short and in sentence case. *Aksara*, *Kamus*, *Periksa*, *Ensiklopedia* and *Alun-Alun* stay as proper names, and so do place and community names.
- Plurals use the message format's `plural` selector (Indonesian has one form). Dates and numbers use `Intl` with `intlLocale()`: `id-ID`, or `en-GB` for English so that the day comes before the month and the clock stays 24-hour. Event times stay in WIT.

## What is not translated

User content, posts, community names, the Ensiklopedia, Kamus entries and glosses, news, and anything Aksara writes. Server texts (push notifications, Aksara's fixed lines, API error bodies) stay as they are; the web already maps errors by status code on the client (`apiErrorMessage`), and those messages are translated. Published Situs pages are rendered by the Worker on their own subdomain, which cannot read the device choice, so they stay Indonesian in this wave.

## Part 2: translating a post

Added on 6 December 2026 at the owner's request, after the interface.

- **When the button shows.** A post gets *Terjemahkan* / *Translate* when its language differs from the interface locale and both are in {Indonesian, English}. Papuan Malay counts as Indonesian. The guess is a cheap stopword heuristic in code (`apps/web/src/post-language.ts`, shared by the web and the node like `kamus-text.ts`), never a model. A post that is unsure, or mostly words from an indigenous language or any third language, gets no button.
- **Only public posts.** Posts in public communities, on Alun-Alun and on public profiles. Never private or hidden communities, rooms, messages or drafts. The node checks visibility when the request arrives, using the same public-post check as the public AT path, and the check sits before any cache read or model call.
- **Model.** `src/models.ts`: the operator's keyed provider when one is set, otherwise the keyless Workers AI model. A fixed instruction asks for a faithful translation that keeps names, places, community names, indigenous-language words, links and @mentions exactly as written, and adds nothing.
- **Cache and limits.** One translation for each (post, text hash, target) in the node's SQLite, shared by everyone. Editing the post changes the hash, so the old row is no longer used and is deleted; deleting the post deletes its rows. Signed-in people may create a translation, up to 100 a day each and a daily cap for the node; a visitor may read one that already exists. Each new translation is counted in Angka as a model call.
- **Interface.** Tapping shows the translation in place with *Lihat teks asli* / *Show original*, and a small note: "Diterjemahkan dengan AI dan bisa keliru." / "Translated by AI and may be wrong." When the node has no model, the button is hidden. Aksara's posts get the button too, and the translation keeps the AI label.

## Built

Built on 6 December 2026 in six commits: `18f9d15` (groundwork, shell, menu, dock, picker), `f15fdbb` (visitor path), `e7cd0db` (translating a post), `24a33ed` (composer and member settings), `37c1b7e` (Aktivitas and the Kamus cards) and `a07832e` (shared dialogs, loaders, Kios, place events).

### How it differs from the plan

- The custom strategy only writes the device choice when the person picks a language (`chooseLocale`). Paraglide's own start-up call to `setLocale` is ignored, so a visit never saves anything by itself.
- `?lang=en` is read only when the device has no saved choice. The saved choice wins, as planned.
- The heuristic for leftovers treats a component as converted once it imports `paraglide/messages`. Strings that are data sent to the server, or Aksara's own lines, are in `scripts/i18n-allow.json` with the file they belong to.
- The shared word guess lives at `apps/web/src/post-language.ts`, next to `kamus-text.ts`, so the node imports it the same way.
- About 1,080 messages per locale. Plurals use the `plural` selector; a message with two counts (the Kamus word card's "used N times by N people") uses two selectors, written `aPlural=one, bPlural=*`.

### Bundle

Main JS chunk, `vite build`:

| | Raw | Gzip |
| --- | --- | --- |
| Before (`c7ed0a0`) | 1,212.07 kB | 384.86 kB |
| After the visitor path | 1,287.95 kB | 404.42 kB |
| After translating a post | 1,294.34 kB | 407.16 kB |
| Now | 1,318.16 kB | 411.72 kB |

That is +106 kB raw and +26.9 kB gzip in all, mostly English strings, since both locales ship for every message used in the main chunk. Translating a post adds 6.4 kB raw (2.7 kB gzip), most of it the two word lists.

### Converted

- Shell: sidebar, place switch, dock, visitor menu with the language picker, appearance panel (the base and accent names are left for the lead), search, route progress, loaders, dialog and sheet close labels.
- Visitor path: Beranda, Jelajah (directory, discovery, talked-about, crumbs, Ensiklopedia strip), sign-in and sign-up, invitation request, joining by invite, thread view, post card and everything inside a post (media, links, video, voice, polls, events, work lines, sources, report, Tandai), community page, profile, news section, related strip, Kios blocks, places, place events, not-found pages.
- Member path: composer with its document editor, voice recorder, Aksara picker and Tentang picker, notification sound and push settings, profile edit, community events, Aktivitas, the Kamus word card, the thread's Kamus card, Artinya, community kind picker.
- Shared text: API error messages, relative and absolute dates, event times (WIT kept), news dates, facet names, search categories, Kios prices.

### Not converted yet

By decision: the Ensiklopedia chrome (`EnsiklopediaKinds`, `KIND_NAME` in `entri.ts`, `KnowledgeMapCard`, lens labels), `lembaga-jenis.ts`, and the text helpers shared with the node (`kamus-text.ts`, `tentang-match.ts`, `world-scale.ts`), which cannot import Paraglide. Published Situs pages stay Indonesian (see above). Aksara's lines on the thread's Kamus card come from the node and stay Indonesian.

Still Indonesian, in rough order of how often people meet them:

- Messages: `MessagingPage`, `messaging/VaultTransfer`.
- Dasbor: `DashboardPage`, `DasborTabs`, `AngkaView`, `StudioPage`, `StudioInvites`, `StudioReports`, `DeploymentSettings`, `ServiceKeys`, `NodeBackups`, `AgentConnections`, `AksaraSwitch`, `ResidentRequests`, `ResidentParticipation`, `JadwalPage`, `EngagementPage`, `RequestsPanel`, `DecisionSuggestions`.
- Community management: `CommunityKelola`, `CommunitySettings`, `CommunityLabels`, `CommunitySeasons`, `LocalContextsSettings`, `LocalContextsNotices`, `FoundingRoom`, `JoinFounding`, `FirstRun`, `WikiPolicy`.
- Kamus and Periksa: `KamusTab`, `KamusTop`, `KamusMine`, `KamusPrint`, `LanguageKamus`, `BahasaIndex`, `PeriksaDeck`, `PetaKataPage`, `PetaKataMakna`, `PetaKataMap`.
- Ensiklopedia and knowledge: `EntryPage`, `EntryRail`, `EntryStewardTools`, `EnsiklopediaFront`, `KindPage`, `KnowledgeMap`, `KnowledgeMapPage`, `KnowledgeExplorer`, `KnowledgePage`, `KnowledgeSeed`, `EntityPanel`, `CoreSample`, `ThingData`, `Timeline`, `DatasetPage`, `DatasetCatalogue`, `Literature`, the wiki components (`WikiExperience`, `WikiTrail`, `WikiPeriod`, `WikiVoices`, `WikiDiscussion`, `WikiSourceNotes`, `WikiContents`, `WikiViewerLinks`), the viewer (`Viewer`, `viewer/*`), maps (`MapStage`, `TerrainMap`, `PlaceLocator`, `LocatorMap`, `PapuaMap`, `LanguageStage`, `LanguageSpecimen`), `SpacesLab`, `AtSpaceCard`.
- Lembaga and Situs: `LembagaPage`, `SitusEditor`, `OfferingCard`, `OfferingCatalog`.
- Other pages: `AboutPage`, `PrivacyPage`, `FeaturePages`, `SearchPage`, `NewsIndex`, `NewsPage`, Aksara's composed cards (`cards/*`), `ShowcaseCarousel`.

`node scripts/i18n-leftovers.mjs` lists leftovers in converted files; the list above is every other component in which the scanner finds Indonesian text.

### Translating a post

- `apps/web/src/post-language.ts` guesses from about 230 common Indonesian and Papuan Malay words, about 200 English words and a few affixes. Fewer than three words, under 30 % known words, or both languages strong (the weaker above a quarter of the stronger) gives no guess. On the shipped Ekari seed, 1 of 499 ten-word windows of headwords gets a guess (it holds *mama* twice and *mana*).
- `src/post-translation.ts` and two routes: `GET /v1/translate` (is a model there, how many left today), `GET /v1/posts/:id/translation?to=` (a kept translation, open to visitors) and `POST /v1/posts/:id/translation` (signed-in people only). The public check (public community, not forming, post and thread not hidden, not deleted) runs before the cache, before the model and again after the model answers. Private posts answer 404, like a missing post.
- Kept in `post_translations` (one row per post and target, with the hash of the title and text it came from). An edit and a delete drop the rows in `src/forum.ts`; a row with an old hash is never served.
- Limits: 100 new translations per person per day and 2,000 per node, counted in `post_translation_log`, which also keeps each call's input and output tokens. Each call is counted in Angka as a model call by the node's model wrapper in `src/worker.ts`, like every other model call.
- An agent's card block and closing source list are not sent. Aksara's posts get the button, and the translation keeps the AI note.
- Cost, estimated, since there is no Workers AI binding here to measure: the fixed instruction is about 150 tokens, and a typical 300-character post about 90 more, so roughly 250 input tokens and 80 output tokens. On `@cf/google/gemma-4-26b-a4b-it` (9,091 neurons per million input tokens, 27,273 per million output) that is about 2.3 + 2.2, so 4 to 5 neurons a translation, and the free 10,000 neurons a day cover about 2,000. The node's cap is set to that. The real numbers are in `post_translation_log` after the first day.

Proof screenshots are in the session's scratchpad under `shots-w4/` (home, explore, login, thread, translated thread, Dasbor), at 390 and 1280 wide, light and dark, in both locales.
