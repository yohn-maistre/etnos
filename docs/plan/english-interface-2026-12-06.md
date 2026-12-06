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

Filled in as the work lands.
