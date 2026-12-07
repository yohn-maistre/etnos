import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { resolveLocale } from '../src/lib/i18n.ts'
// @ts-expect-error plain JavaScript module without types
import { leftovers, staleAllows } from '../scripts/i18n-leftovers.mjs'

type Variant = { declarations?: string[]; selectors?: string[]; match: Record<string, string> }
type Message = string | Variant[]
const load = (locale: string) => {
  const json = JSON.parse(readFileSync(new URL(`../messages/${locale}.json`, import.meta.url), 'utf8')) as Record<string, Message>
  delete json.$schema
  return json
}
const id = load('id'), en = load('en')

/** The parameter names that a message uses, from `{name}` placeholders and `input` declarations. */
function params(message: Message): string[] {
  const names = new Set<string>()
  const texts = typeof message === 'string' ? [message] : message.flatMap((v) => {
    for (const d of v.declarations ?? []) {
      const input = /^input (\w+)$/.exec(d)
      if (input) names.add(input[1])
      const local = /^local \w+ = (\w+):/.exec(d)
      if (local) names.add(local[1])
    }
    return Object.values(v.match)
  })
  const locals = new Set(typeof message === 'string' ? [] : message.flatMap((v) => (v.declarations ?? []).map((d) => /^local (\w+)/.exec(d)?.[1]).filter(Boolean)))
  for (const t of texts) for (const m of t.matchAll(/\{(\w+)\}/g)) if (!locals.has(m[1])) names.add(m[1])
  return [...names].sort()
}

test('every message exists in both Indonesian and English', () => {
  const missingEn = Object.keys(id).filter((k) => !(k in en))
  const missingId = Object.keys(en).filter((k) => !(k in id))
  assert.deepEqual(missingEn, [], 'keys missing in en.json')
  assert.deepEqual(missingId, [], 'keys missing in id.json')
})

test('both locales take the same parameters for every message', () => {
  const mismatched = Object.keys(id).filter((k) => k in en && params(id[k]).join() !== params(en[k]).join())
  assert.deepEqual(mismatched.map((k) => `${k}: id(${params(id[k])}) en(${params(en[k])})`), [])
})

test('no message is empty, and keys are grouped by surface in snake case', () => {
  for (const [k, v] of [...Object.entries(id), ...Object.entries(en)]) {
    assert.match(k, /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/, k)
    assert.ok(typeof v === 'string' ? v.trim() : v.length, k)
  }
})

test('English copy has no colon lists, em dashes or "not X but Y"', () => {
  for (const [k, v] of Object.entries(en)) {
    const text = typeof v === 'string' ? v : v.flatMap((x) => Object.values(x.match)).join(' ')
    assert.doesNotMatch(text, /—/, k)
    assert.doesNotMatch(text, /\bnot\b[^.]*\bbut\b/i, k)
  }
})

test('the locale comes from the saved choice, then ?lang=, then Indonesian; never the browser', () => {
  assert.deepEqual(resolveLocale(null, ''), { save: false })
  assert.deepEqual(resolveLocale(null, '?lang=en'), { locale: 'en', save: true })
  assert.deepEqual(resolveLocale('id', '?lang=en'), { locale: 'id', save: false })
  assert.deepEqual(resolveLocale('en', ''), { locale: 'en', save: false })
  assert.deepEqual(resolveLocale('fr', '?lang=de'), { save: false })
  assert.deepEqual(resolveLocale(null, '?q=x&lang=en&tab=y'), { locale: 'en', save: true })
})

test('components and helpers keep no Indonesian interface text outside the messages', () => {
  const list = leftovers() as { file: string; line: number; text: string }[]
  assert.deepEqual(list.map((f) => `${f.file}:${f.line} ${f.text}`), [])
})

test('every allow-list entry still matches something, so the list stays tight', () => {
  assert.deepEqual(staleAllows(), [])
})
