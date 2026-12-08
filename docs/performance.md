# Performance of the first visit

Most people who open ETNOS use a low-end Android phone on slow, costly mobile data in Tanah Papua. This document explains how the cost of a signed-out first visit is measured, which budgets the build enforces, and what was changed on 7 December 2026 to cut that cost.

## The first visit to the home page now downloads half the script and a third fewer bytes.

These numbers were measured with `scripts/perf/measure.mjs` on a throttled phone profile: 1.6 Mbps down, 750 kbps up, 150 ms round trip and a CPU that runs 4 times slower. Each run starts with an empty cache and no stored state. Local rows are the median of 3 runs against the production build served by `scripts/perf/local.mjs`. Live rows were measured on https://etnos.space before the changes.

| Page | Run | Requests | Transfer | Script (gzip) | API calls | FCP | LCP |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | Live, before | 29 | 1049 kB | 426 kB | 19 | 4652 ms | 7656 ms |
| Home | Local, before | 14 | 952 kB | 416 kB | 7 | 4336 ms | 6736 ms |
| Home | Local, after | 25 | 448 kB | 204 kB | 3 | 2640 ms | 3836 ms |
| Explore | Live, before | 51 | 2069 kB | 426 kB | 18 | 4424 ms | 12276 ms |
| Explore | Local, before | 32 | 1730 kB | 416 kB | 18 | 4152 ms | 8200 ms |
| Explore | Local, after | 54 | 1375 kB | 232 kB | 18 | 2648 ms | 5704 ms |

The number of requests went up because the script is now split into smaller files that load when a screen needs them. They share one HTTP/2 connection, so the extra requests cost much less than the bytes that they replace. The script column counts every script that the visit downloaded, including the welcome dialog. The entry script alone, which every visitor must download before the page can run, went from 426 kB to 187 kB.

The live home made 19 API calls because each post with a link to an Ensiklopedia entry or a news story read its preview at once. The local test data has no such links, so the local rows show 7 calls before and 3 after.

## One request now loads the home page, and a warm edge cache answers it without the Durable Object.

The usage meter (`src/ops/usage.ts`) writes one `etnos.request` line for each request that reaches the Durable Object, with the SQL rows that it read. `measure.mjs --log` adds these lines up for each visit. A cold visit is the first one after the cache is emptied, and a warm visit comes after it.

| Home, signed-out first visit | Cold: requests to the Durable Object | Cold: rows read | Warm: requests | Warm: rows read |
| --- | ---: | ---: | ---: | ---: |
| Before | 6 | 1804 | 5 | 491 |
| With `/v1/bootstrap`, without the new cache rules | 2 | 1556 | 2 | 1556 |
| With `/v1/bootstrap` and the new cache rules | 2 | 1556 | 0 | 0 |

The explore page went from 6 requests and 495 rows to 0 requests and 0 rows when the cache is warm. Most of the 1556 rows on a cold visit are read by the first page of the feed. During a launch, when many people arrive within the same minute, nearly every visit is a warm one.

## The build fails when the first-load script or style grows past its budget.

`apps/web/scripts/budget.mjs` runs after every `npm run build` in `apps/web`. It reads `dist/index.html`, follows the static imports of the entry script and gzips every file that a visitor must download before the page can run. The build fails when either total is over its budget.

| Kind | Budget (gzip) | On 7 December 2026 | On 8 December 2026 |
| --- | ---: | ---: | ---: |
| Script | 200 kB | 187 kB | 175 kB |
| Style | 60 kB | 55 kB | 32.3 kB |

To raise a budget, change `BUDGET` in `budget.mjs` in the same commit as the code that needs it, and give the reason in the commit message. The better fix is usually to load the new code when it is first used, as described in the next section.

## Screens that the signed-out home does not show load when they are first needed.

`apps/web/src/lib/lazy-screens.ts` lists every screen and panel that loads on first use: explore, search, threads, the composer, the welcome dialog, settings, the Ensiklopedia, news, messages and the others. `App.svelte` awaits the loader where the screen is shown and displays a skeleton for the short wait. When a link is pointed at, touched or focused, `preloadLink` starts loading the screens behind it. It skips this when the browser asks to save data.

These parts of the home page were also moved out of the entry script:

- The Markdown renderer loads after the first paint through `lib/markdown-lazy.svelte.ts`, and a post shows its plain text until then.
- The toast library loads with the first notice (`lib/notifications.svelte.ts`).
- The map, the offering card, the Kamus card and the "tentang" picker load when a post or a page shows them.
- The tooltip provider was removed from the sidebar, because no sidebar item used a tooltip.
- Screen-specific stylesheets live under `apps/web/src/styles/screens/` and import into the lazy screen that owns them, leaving only `base.css` and `core.css` on the first load (32.3 kB gzip, down from 55 kB).

When you add a screen, add its loader to `screens`, await it in the template, and add its path to `screensFor` so that links to it preload it.

## English strings stay in the build, because loading only one language needs a newer Vite.

The interface strings come from Paraglide (`@inlang/paraglide-js` 3.5). The English strings add 6.4 kB of gzip to the entry script and 57 kB across all chunks. Paraglide can build one bundle for each language with `experimentalPerLocaleBuild`, but that option needs Vite 8, and the web app uses Vite 6.4. On Vite 6 it would need two builds, a patch of a Paraglide internal, and a small script that picks the bundle. That script would need a change to the content security policy or an extra round trip. The saving does not justify that today. This should be done when the app moves to Vite 8.

## The first load reads shared data in one request.

`GET /v1/bootstrap` (`src/core/bootstrap.ts`) returns, in one response, what the shell and the home page read on a first visit: the session from `/auth/me`, the communities, the wiki list, the capabilities and the first page of the feed. For a signed-in reader it also returns the memberships, the people that they follow and the number of unread notifications. `GET /v1/bootstrap/explore` does the same for Jelajah (`/explore`), returning contexts, communities, upcoming public events and recently discussed contexts in one response (plus the shell bundle when called with `?shell=1` on a cold `/explore` visit). Each part is produced by calling the same route handler with the caller's own headers. The bootstrap does not read the database itself, so every visibility, membership and operator check is the check of the route that it replaces. If any part fails, the whole response fails with that part's status. The app falls back to the separate calls when the server does not have the route.

`test/bootstrap.test.ts` checks that both bootstrap endpoints return exactly what the separate routes return for a visitor, a member, an outsider and the operator. It also checks that private community content never reaches a reader who cannot see it.

## Public reads that are the same for every visitor are cached at the edge.

`src/core/edge-cache.ts` caches a GET only when the request carries no cookie and no authorization header, and only for routes on its list. It never stores a response that is not a 200 or that sets a cookie. The browser always gets `no-store` for these responses, so a person who signs in never sees the visitor's copy. These routes were added:

| Route | Seconds |
| --- | ---: |
| `/v1/bootstrap`, `/v1/kamus/annotate` | 30 |
| `/v1/bootstrap/explore`, `/v1/communities`, `/v1/wiki`, `/v1/wiki/<id>`, `/v1/events`, `/v1/media/<id>` | 60 |
| `/v1/capabilities`, `/auth/me` | 300 |

After any write that succeeds, the Worker deletes this location's copies of the first-load reads (`FIRST_LOAD_KEYS`), so a new or hidden post shows at once in that location. Other locations follow within the lifetime in the table. A post image is cached only after `Media.response` has checked the post as a visitor, so only images of public posts are stored.

Files under `/assets/` have content hashes in their names and are cached for a year as immutable. `index.html` is sent with `no-store`, and the browser checks the service worker again on every load (`max-age=0, must-revalidate`). The appearance script is loaded with a content hash in its query string. Branding images, fonts, textures and map data are cached for a day.

The sidebar no longer writes a cookie when it opens or closes. Before, that cookie made every later request from a visitor skip the edge cache.

## Images are sized for the place where they are shown.

The free plan has no image resizing, so images are prepared ahead of time or left as they are:

- The welcome screen on a phone shows the landscape print as a strip that is 92 pixels high. It now loads an 840 × 300 band of the print (about 135 kB) instead of the whole print (366 to 422 kB). The band keeps the same crop at every phone width, and the desktop dialog still loads the whole print. Both files are listed in `apps/web/public/branding/artwork-manifest.json`.
- The lead news image on the explore page is above the fold, so it loads at once with a high priority. The other news images load lazily.
- A link preview card reads its preview when it comes within about one screen of the viewport, so a long feed no longer reads every preview on the first load.
- News images come from the news sources at their original size of 100 to 180 kB. They cannot be resized on the free plan, so they load lazily and are cached at the edge for a day.

Geist is served by Fontsource, subset by Unicode range and shown with `font-display: swap`. Geist Serif is one 40 kB file that is not subset, and it also uses `swap`. The home page does not load it.

## Measure a change on your own machine with the production build.

The measurement needs Node 22, the Playwright package and its Chromium, and a local `.dev.vars` file with signing keys for this machine only. Never use the keys of a real node.

1. Write `.dev.vars` in the repository root. It is ignored by git.

   ```sh
   node -e "const c=require('node:crypto');const {privateKey}=c.generateKeyPairSync('ec',{namedCurve:'P-256'});const j=privateKey.export({format:'jwk'});j.kid='strata-signing-1';j.alg='ES256';console.log('STRATA_OAUTH_JWK=\''+JSON.stringify(j)+'\'\nSTRATA_AUTH_SEAL_KEY='+c.randomBytes(32).toString('base64url'))" > .dev.vars
   ```

2. Build the web app with `npm run build:ui`.
3. Start the local server with `node scripts/perf/local.mjs > perf.log`. It serves the build with the web Worker on `https://etnos.test:8799`, and seeds the node once with test data that is marked "(data uji)". Sign-in refuses a client on `localhost`, which is why the server uses the `etnos.test` name. The measuring browser maps that name to `127.0.0.1` by itself. To open the site in your own browser, add `127.0.0.1 etnos.test` to `/etc/hosts`.
4. Measure with `node scripts/perf/measure.mjs https://etnos.test:8799 /,/explore --runs=3 --log=perf.log`. Separate the paths with commas. Add `--json` for machine-readable output.

To measure the live site, run `node scripts/perf/measure.mjs https://etnos.space /,/explore`. That run only sends GET requests and does not sign in. The Durable Object columns stay empty, because they come from the local log.

The local server leaves out the Workers AI binding, the R2 backup bucket and the service bindings, because they need a Cloudflare account. Pages that depend on them, such as the news desk, fall back to their public sources.

## The largest costs that remain are the UI library, Kamus annotation and unresized images.

- `bits-ui` adds about 28 kB gzip to the entry, mostly through the dialog, dropdown and sidebar primitives that the shell uses.
- `tailwind-variants` and `tailwind-merge` add about 21 kB gzip together.
- `/v1/kamus/annotate` is one more call on every home visit, after the feed loads.
- The desktop welcome dialog still loads the whole landscape print of 366 to 422 kB.
- Images in posts are uploaded at up to 2048 pixels and 512 kB, and there are no thumbnails. A feed with many photos is costly on mobile data.
- On Jelajah (`/explore`), `/v1/bootstrap/explore?shell=1` and lazy below-the-fold Ensiklopedia loading cut cold JSON requests from 13 to 2 (`/v1/bootstrap/explore?shell=1` and `/v1/news?limit=8`), and dropping the unused map file saved 312 kB. News photographs from external sources remain the largest remaining transfer on Jelajah.
