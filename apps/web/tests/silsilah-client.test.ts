import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatSourceChip,
  isLineageRelation,
  isPlaceRelation,
  isValueRelation,
  osmPointUrl,
  relationLabel,
  uniqueSources,
} from '../src/features/silsilah/silsilah.ts'

test('osmPointUrl builds a point-only OpenStreetMap URL without boundary parameters', () => {
  const url = osmPointUrl(-4.06139, 136.0625)
  assert.equal(url, 'https://www.openstreetmap.org/?mlat=-4.06139&mlon=136.0625#map=12/-4.06139/136.0625')
  assert.doesNotMatch(url, /polygon|boundary|bbox/i)
})

test('formatSourceChip and uniqueSources keep author, year and locator crisp without duplicates', () => {
  const a = { id: 'nawipa', title: 'Suku Mee', author: 'Demianus Nawipa', year: 't.t.', kind: 'blog', at: 'bagian I.c' }
  const b = { id: 'nawipa', title: 'Suku Mee', author: 'Demianus Nawipa', year: 't.t.', kind: 'blog', at: 'bagian I.c' }
  const c = { id: 'aweida2026', title: 'Hubungan', author: 'Jach T. Gobai', year: '2026', kind: 'blog', at: 'daftar kelompok' }
  assert.equal(formatSourceChip(a), 'Demianus Nawipa (t.t.) · bagian I.c')
  assert.equal(uniqueSources([a, b, c]).length, 2)
})

test('relation helpers classify women lines, places, values and directional labels accurately', () => {
  assert.ok(isLineageRelation('istri-dari'))
  assert.ok(isLineageRelation('pemberi-istri'))
  assert.ok(isPlaceRelation('mendirikan-kampung'))
  assert.ok(isValueRelation('jumlah-kelompok'))
  assert.equal(isValueRelation('anggota-kelompok'), false)

  const msgs = {
    silsilah_rel_pemberi_istri: () => 'memberi istri kepada',
    silsilah_rel_pemberi_istri_in: () => 'menerima istri dari',
    silsilah_rel_saudara_cerita: () => 'saudara menurut cerita',
  }
  assert.equal(relationLabel('pemberi-istri', 'out', msgs), 'memberi istri kepada')
  assert.equal(relationLabel('pemberi-istri', 'in', msgs), 'menerima istri dari')
  assert.equal(relationLabel('saudara-cerita', 'in', msgs), 'saudara menurut cerita')
})
