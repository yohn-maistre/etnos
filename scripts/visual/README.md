# Visual check

Screenshots of a fixed list of pages, taken before and after a change and compared pixel by pixel, so a change that
should not move anything on screen can be shown not to. Written for the cleanup of December 2026 (CSS, `App.svelte`,
dead code) and kept for later design passes.

The pages are home, the welcome dialog, Jelajah, a community and its Kamus tab, a profile, a thread, the Kamus index,
the Ensiklopedia front, an entry, a wiki page, Peta Kata, the Dasbor, messages, Pengaturan and Tentang. Each is shot
at 390 and 1280 px wide, light and dark, signed out and signed in as the node steward: 128 pictures, about eight
minutes.

## Run it

You need Node 22, the Playwright package with its Chromium, and the local `.dev.vars` from `docs/performance.md`.

```sh
npm run build:ui                                   # or: cd apps/web && npx vite build
node scripts/visual/serve.mjs > visual.log &        # https://etnos.test:8798, seeded once with "(data uji)" data
node scripts/visual/shoot.mjs --out=/tmp/shots/before
# change the code, build again (the server serves apps/web/dist as it is), then
node scripts/visual/shoot.mjs --out=/tmp/shots/after
node scripts/visual/diff.mjs /tmp/shots/before /tmp/shots/after
```

`diff.mjs` prints one line for each picture that changed, with the rows that moved, and writes a picture of the
changes (red on grey) next to the `after` folder. It exits with 1 when anything changed. Two runs of the same build
gave 0 changed pixels in December 2026, so any change is real.

Options: `shoot.mjs --only=home,thread --widths=390 --themes=dark --who=in` narrows a run; `diff.mjs --threshold=24`
sets how far a channel may move before a pixel counts, and `--tolerance=N` allows N changed pixels per picture.

## How it stays the same from run to run

- `serve.mjs` runs the web Worker with the production build, like `scripts/perf/local.mjs`, on its own port and state
  folder (`.wrangler/visual-state`). The seeded owner is the node steward, and `POST /__visual/session` (in
  `harness.ts`, never deployed) gives the browser a session for it. No outside news or link sources are set.
- The browser clock is fixed at noon in Jayapura on 10 December 2026, so relative dates, Kata hari ini and the
  theme do not move. Light and dark are chosen in the stored appearance, not by the clock.
- Requests to other hosts (map tiles, news photos) are refused.
- CSS animations are stopped for the screenshot. Reduced motion is not used, because the Peta Kata map loops forever
  with it (found in December 2026).

Delete `.wrangler/visual-state` to seed a fresh node. Pictures from different seeds differ (ids and dates), so take
before and after against the same state. Do not commit the pictures.
