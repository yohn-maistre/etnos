import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { resolve, join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const normalize = (s) => s.replace(/\r\n?/g, '\n').trimEnd()

const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))
const output = [
  'ETNOS connected app - third-party notices',
  'Application: AGPL-3.0-only. This inventory lists runtime client dependencies and bundled notices.',
  'Package source references and original license texts follow.',
]

// Collect runtime (non-dev, non-platform-specific) packages deterministically from package-lock.json,
// deduplicated by name@version and sorted by ASCII code point so output never drifts across OS/arch.
const byPkg = new Map()
for (const [pkgPath, entry] of Object.entries(lock.packages ?? {})) {
  if (!pkgPath.startsWith('node_modules/')) continue
  if (entry.dev || entry.devOptional || entry.os || entry.cpu) continue
  const folder = resolve(root, pkgPath)
  const name = pkgPath.slice(pkgPath.lastIndexOf('node_modules/') + 13)
  if (!folder.startsWith(join(root, 'node_modules') + '/')) {
    throw Error('Unexpected dependency path')
  }
  const key = `${name}@${entry.version ?? ''}`
  const existing = byPkg.get(key)
  if (!existing || byCodePoint(pkgPath, existing.pkgPath) < 0) {
    byPkg.set(key, { pkgPath, folder, name, entry })
  }
}

const sortedPackages = [...byPkg.values()].sort(
  (a, b) =>
    byCodePoint(a.name, b.name) ||
    byCodePoint(a.entry.version ?? '', b.entry.version ?? ''),
)

for (const { folder, name, entry } of sortedPackages) {
  output.push(
    '\n' + name + '@' + entry.version + ' - ' + (entry.license ?? 'see source'),
  )
  const pkgFile = join(folder, 'package.json')
  if (!existsSync(pkgFile)) continue
  const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'))
  if (pkg.repository) {
    const repo =
      typeof pkg.repository === 'string'
        ? pkg.repository
        : (pkg.repository.url ?? '')
    if (repo) output.push(repo)
  }
  const licenseFiles = readdirSync(folder)
    .filter((n) => /^(licen[sc]e|copying|ofl)(\.|$)/i.test(n))
    .sort(byCodePoint)
  for (const file of licenseFiles) {
    output.push(normalize(readFileSync(join(folder, file), 'utf8')))
  }
}

const bundled = readdirSync(join(root, 'licenses')).sort(byCodePoint)
for (const file of bundled) {
  output.push(
    '\n' + file + '\n' + normalize(readFileSync(join(root, 'licenses', file), 'utf8')),
  )
}

const target = join(root, 'public/third-party-notices.txt')
const next = output.join('\n\n') + '\n'

if (process.argv.includes('--check')) {
  const current = existsSync(target) ? readFileSync(target, 'utf8') : ''
  if (current !== next) {
    console.error('apps/web/public/third-party-notices.txt is out of date. Run: node scripts/notices.mjs')
    process.exit(1)
  }
  process.exit(0)
}

mkdirSync(join(root, 'public'), { recursive: true })
const current = existsSync(target) ? readFileSync(target, 'utf8') : null
if (current !== next) {
  writeFileSync(target, next)
}
