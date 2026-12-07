import assert from 'node:assert/strict'
import test from 'node:test'
import { bytes, num, phoneNumber, range, readyMessage, whatsappLink } from '../src/features/ops/dasbor.ts'

test('counts: "<5" stays as it is, ranges show only when the ends differ', () => {
  assert.equal(num('<5'), '<5')
  assert.equal(num(1234), '1.234')
  assert.equal(range({ low: 7, high: 7 }), '7')
  assert.equal(range({ low: '<5', high: 6 }), '<5–6')
  assert.equal(bytes(2048), '2 KB')
  assert.equal(bytes('<5'), '<5 B')
})

test('ready message and WhatsApp link: Indonesian numbers that start with 0 become 62, other text gets no link', () => {
  assert.equal(phoneNumber('0812-3456-7890'), '6281234567890')
  assert.equal(phoneNumber('+62 812 3456 7890'), '6281234567890')
  assert.equal(phoneNumber('(0967) 123 456'), '62967123456')
  assert.equal(phoneNumber('812 3456 7890'), '6281234567890')
  assert.equal(phoneNumber('+61 412 345 678'), '61412345678')
  assert.equal(phoneNumber('nama@contoh.id'), null)
  assert.equal(phoneNumber('WA 0812 3456 7890'), null)
  assert.equal(phoneNumber('12345'), null)
  const message = readyMessage(' Dina (data uji) ', 'https://etnos.space/gabung?kode=abc')
  assert.equal(message, 'Halo Dina (data uji), ini undangan ETNOS kamu: https://etnos.space/gabung?kode=abc')
  assert.equal(whatsappLink('6281234567890', message), 'https://wa.me/6281234567890?text=' + encodeURIComponent(message))
})
