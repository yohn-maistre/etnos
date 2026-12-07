// First-load budget (docs/performance.md): the script and style that index.html makes every visitor download before
// the home page can run, gzipped. Runs after `npm run build`; a build over budget fails, so growth is a decision
// someone makes on purpose (raise the number here, in the same change, with the reason in the commit).
// Usage: node scripts/budget.mjs [distDir=dist]
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

/** Kilobytes after gzip. Measured on 7 December 2026: 426 kB of script before the visitor home was split. */
export const BUDGET = { script: 200, style: 60 }

const dist = process.argv[2] ?? 'dist'
const html = readFileSync(join(dist, 'index.html'), 'utf8')
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}="([^"]+)"`))?.[1]
const tags = html.match(/<(script|link)\b[^>]*>/g) ?? []
const scripts = new Set(), styles = new Set()
for (const tag of tags) {
  if (tag.startsWith('<script') && attr(tag, 'type') === 'module' && attr(tag, 'src')) scripts.add(attr(tag, 'src'))
  if (tag.startsWith('<link') && attr(tag, 'rel') === 'modulepreload') scripts.add(attr(tag, 'href'))
  if (tag.startsWith('<link') && attr(tag, 'rel') === 'stylesheet') styles.add(attr(tag, 'href'))
}
// A chunk the entry imports statically is fetched before the page runs, whether or not index.html preloads it.
const queue = [...scripts]
while (queue.length) {
  const file = queue.shift()
  const code = readFileSync(join(dist, file), 'utf8')
  for (const [, spec] of code.matchAll(/(?:^|[;}\s])import\s*(?:[\w$*{},\s]+from\s*)?["'](\.\/[^"']+\.js)["']/g)) {
    const path = '/assets/' + spec.slice(2)
    if (!scripts.has(path)) { scripts.add(path); queue.push(path) }
  }
}
const size = (files) => [...files].reduce((sum, file) => sum + gzipSync(readFileSync(join(dist, file)), { level: 9 }).length, 0) / 1024
const result = { script: size(scripts), style: size(styles) }
let over = false
for (const kind of ['script', 'style']) {
  const ok = result[kind] <= BUDGET[kind]
  over ||= !ok
  console.log(`${ok ? 'ok  ' : 'OVER'} first-load ${kind}: ${result[kind].toFixed(1)} kB gzip (budget ${BUDGET[kind]} kB)`)
}
if (!scripts.size) { console.error('No module script found in', join(dist, 'index.html')); process.exit(1) }
if (over) {
  console.error('The first load grew past its budget. Load the new code on first use (src/lib/lazy-screens.ts), or raise the budget in scripts/budget.mjs with the reason.')
  process.exit(1)
}
