// Pixel diff of two screenshot folders from scripts/visual/shoot.mjs. Writes a red-on-grey picture of each changed
// shot to --diff (default: <after>-diff) and prints one line per shot that changed beyond --tolerance.
// Usage: node scripts/visual/diff.mjs BEFORE AFTER [--diff=DIR] [--threshold=24] [--tolerance=0]
// A pixel counts as changed when any channel moves by more than --threshold (0 to 255); a shot counts as changed when
// more than --tolerance pixels change or its size differs. Runs in Chromium, so it needs no image package.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? 'playwright')

const args = process.argv.slice(2), dirs = args.filter((a) => !a.startsWith('--'))
const flags = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v ?? '1'] }))
if (dirs.length !== 2) throw Error('Usage: node scripts/visual/diff.mjs BEFORE AFTER')
const [before, after] = dirs, out = flags.diff ?? after.replace(/\/$/, '') + '-diff'
const threshold = Number(flags.threshold ?? 24), tolerance = Number(flags.tolerance ?? 0)
mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage()
const names = readdirSync(before).filter((f) => f.endsWith('.png')).sort()
let changed = 0
for (const name of names) {
  if (!existsSync(join(after, name))) { console.log(`missing  ${name}`); changed++; continue }
  const a = readFileSync(join(before, name)).toString('base64'), b = readFileSync(join(after, name)).toString('base64')
  if (a === b) continue
  const r = await page.evaluate(async ({ a, b, threshold }) => {
    const load = (s) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = 'data:image/png;base64,' + s })
    const [x, y] = await Promise.all([load(a), load(b)])
    const w = Math.max(x.width, y.width), h = Math.max(x.height, y.height)
    const pixels = (img) => { const c = new OffscreenCanvas(w, h), g = c.getContext('2d'); g.drawImage(img, 0, 0); return g.getImageData(0, 0, w, h).data }
    const p = pixels(x), q = pixels(y), c = new OffscreenCanvas(w, h), g = c.getContext('2d'), d = g.createImageData(w, h)
    let count = 0, top = h, bottom = -1
    for (let i = 0; i < p.length; i += 4) {
      const diff = Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2]), Math.abs(p[i + 3] - q[i + 3]))
      const row = (i / 4 / w) | 0
      if (diff > threshold) { count++; top = Math.min(top, row); bottom = Math.max(bottom, row); d.data.set([255, 0, 0, 255], i) }
      else { const v = 128 + (p[i] + p[i + 1] + p[i + 2]) / 12; d.data.set([v, v, v, 255], i) }
    }
    g.putImageData(d, 0, 0)
    const blob = await c.convertToBlob({ type: 'image/png' }), buf = new Uint8Array(await blob.arrayBuffer())
    let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
    return { count, top, bottom, size: [x.width, x.height, y.width, y.height], png: count ? btoa(bin) : null }
  }, { a, b, threshold })
  const resized = r.size[0] !== r.size[2] || r.size[1] !== r.size[3]
  if (r.count <= tolerance && !resized) continue
  changed++
  if (r.png) writeFileSync(join(out, name), Buffer.from(r.png, 'base64'))
  console.log(`changed  ${name}: ${r.count} px` + (r.count ? `, rows ${r.top} to ${r.bottom}` : '') + (resized ? `, size ${r.size[0]}x${r.size[1]} -> ${r.size[2]}x${r.size[3]}` : ''))
}
await browser.close()
console.log(`${names.length} shots compared, ${changed} changed` + (changed ? `; diff pictures in ${out}` : ''))
process.exitCode = changed ? 1 : 0
