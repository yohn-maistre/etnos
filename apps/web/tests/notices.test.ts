import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

test('third-party-notices.txt is deterministic, excludes platform dev bindings, and keeps Photon AGPL attribution', () => {
  execFileSync(process.execPath, [resolve(webRoot, 'scripts/notices.mjs'), '--check'], {
    cwd: webRoot,
    stdio: 'pipe',
  })
  const text = readFileSync(resolve(webRoot, 'public/third-party-notices.txt'), 'utf8')
  assert.match(text, /photon-AGPL\.txt/)
  assert.match(text, /https:\/\/github\.com\/Xyphyn\/photon/)
  assert.match(text, /AGPL-3\.0-only/)
  assert.match(text, /shadcn-svelte-MIT\.txt/)
  assert.match(text, /ts-mls-MIT\.txt/)
  assert.doesNotMatch(text, /@bytecodealliance\/jco-node-fs/)
  assert.doesNotMatch(text, /@oxc-minify\/binding-/)
})
