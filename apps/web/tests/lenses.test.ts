import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_KNOWLEDGE_LENSES, activeLensForPath } from '../src/features/knowledge/lenses.ts'

test('DEFAULT_KNOWLEDGE_LENSES declares all 7 unique lenses with href and packId', () => {
  assert.equal(DEFAULT_KNOWLEDGE_LENSES.length, 7)
  const ids = new Set(DEFAULT_KNOWLEDGE_LENSES.map((l) => l.id))
  assert.deepEqual(
    [...ids],
    ['ensiklopedia', 'bahasa', 'peta-kata', 'silsilah', 'penampil', 'lini-masa', 'data'],
  )
  for (const lens of DEFAULT_KNOWLEDGE_LENSES) {
    assert.ok(lens.href.startsWith('/'), `href must be root-relative: ${lens.href}`)
    assert.ok(lens.packId.length > 0, `packId required for ${lens.id}`)
    assert.ok(lens.labelKey.startsWith('lens_'), `labelKey must use lens_ prefix: ${lens.labelKey}`)
  }
})

test('activeLensForPath resolves all 7 lenses and canonical/alias subpaths', () => {
  assert.equal(activeLensForPath('/wiki'), 'ensiklopedia')
  assert.equal(activeLensForPath('/wiki/'), 'ensiklopedia')
  assert.equal(activeLensForPath('/wiki/jenis/tempat'), 'ensiklopedia')
  assert.equal(activeLensForPath('/wiki/jenis/bahasa'), 'bahasa')
  assert.equal(activeLensForPath('/wiki/jenis/bahasa?ada=kamus'), 'bahasa')
  assert.equal(activeLensForPath('/wiki/jenis/kamus'), 'bahasa')
  assert.equal(activeLensForPath('/wiki/peta-kata'), 'peta-kata')
  assert.equal(activeLensForPath('/peta-kata'), 'peta-kata')
  assert.equal(activeLensForPath('/silsilah'), 'silsilah')
  assert.equal(activeLensForPath('/silsilah/marga/nawipa'), 'silsilah')
  assert.equal(activeLensForPath('/wiki/lihat'), 'penampil')
  assert.equal(activeLensForPath('/wiki/lihat/cap-123'), 'penampil')
  assert.equal(activeLensForPath('/lini-masa'), 'lini-masa')
  assert.equal(activeLensForPath('/wiki/lini-masa'), 'lini-masa')
  assert.equal(activeLensForPath('/wiki/data'), 'data')
  assert.equal(activeLensForPath('/wiki/data/ds-1'), 'data')
  assert.equal(activeLensForPath('/'), null)
  assert.equal(activeLensForPath('/explore'), null)
})
