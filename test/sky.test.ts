import test from 'node:test'
import assert from 'node:assert/strict'
import { Etnos } from '../src/core/store.ts'
import { api } from '../src/core/api.ts'
import { publicCacheTtl } from '../src/core/edge-cache.ts'
import { DEFAULT_SKY_PLACE, SKY_CACHE_TTL_MS, Sky, mapWmoCondition, resolveSkyPlace } from '../src/knowledge/sky.ts'

const ORIGIN = 'https://etnos.example'

test('sky: resolves Jayapura default, wilayah adat hubs, catalogue places, and unknown fallback', () => {
  assert.deepEqual(resolveSkyPlace(null), DEFAULT_SKY_PLACE)
  assert.deepEqual(resolveSkyPlace(''), DEFAULT_SKY_PLACE)
  assert.deepEqual(resolveSkyPlace('tanah-papua'), DEFAULT_SKY_PLACE)
  assert.deepEqual(resolveSkyPlace('tidak-ada-slug'), DEFAULT_SKY_PLACE)

  for (const [slug, label] of [
    ['mamta-tabi', 'Jayapura'],
    ['meepago', 'Enarotali'],
    ['la-pago', 'Wamena'],
    ['ha-anim', 'Merauke'],
    ['domberai', 'Manokwari'],
    ['bomberai', 'Fakfak'],
    ['saireri', 'Biak'],
  ] as const) {
    const place = resolveSkyPlace(slug)
    assert.equal(place.key, slug)
    assert.equal(place.label, label)
    assert.ok(place.latitude < 1 && place.latitude > -10, slug)
    assert.ok(place.longitude > 128 && place.longitude < 142, slug)
  }

  const paniai = resolveSkyPlace('paniai')
  assert.equal(paniai.key, 'paniai')
  assert.equal(paniai.label, 'Paniai')
  assert.ok(Number.isFinite(paniai.latitude) && Number.isFinite(paniai.longitude))
})

test('sky: maps WMO weather codes and cloud cover to clean sky conditions', () => {
  assert.equal(mapWmoCondition(0, 10), 'clear')
  assert.equal(mapWmoCondition(0, 45), 'partly-cloudy')
  assert.equal(mapWmoCondition(0, 85), 'cloudy')
  assert.equal(mapWmoCondition(1, 20), 'partly-cloudy')
  assert.equal(mapWmoCondition(2, 60), 'partly-cloudy')
  assert.equal(mapWmoCondition(3, 95), 'cloudy')
  assert.equal(mapWmoCondition(45, 50), 'mist')
  assert.equal(mapWmoCondition(48, 80), 'mist')
  assert.equal(mapWmoCondition(51, 80), 'rain')
  assert.equal(mapWmoCondition(63, 100), 'rain')
  assert.equal(mapWmoCondition(80, 70), 'rain')
  assert.equal(mapWmoCondition(95, 100), 'storm')
  assert.equal(mapWmoCondition(99, 100), 'storm')
})

test('sky: caches per place for 30 minutes and refreshes after TTL', async () => {
  let now = 1_700_000_000_000
  let calls = 0
  const fetcher: typeof fetch = async () => {
    calls++
    return Response.json({
      current: {
        weather_code: calls === 1 ? 2 : 61,
        temperature_2m: calls === 1 ? 28.6 : 24.2,
        cloud_cover: calls === 1 ? 42 : 88,
        is_day: 1,
      },
    })
  }
  const sky = new Sky({ fetcher, now: () => now })

  const first = await sky.read('meepago')
  assert.equal(first.ok, true)
  if (first.ok) {
    assert.equal(first.place.key, 'meepago')
    assert.equal(first.condition, 'partly-cloudy')
    assert.equal(first.tempC, 29)
    assert.equal(first.cloudCover, 42)
    assert.equal(first.isDay, true)
  }
  assert.equal(calls, 1)

  now += SKY_CACHE_TTL_MS - 1000
  const cached = await sky.read('meepago')
  assert.deepEqual(cached, first)
  assert.equal(calls, 1)

  now += 2000
  const refreshed = await sky.read('meepago')
  assert.equal(refreshed.ok, true)
  if (refreshed.ok) {
    assert.equal(refreshed.condition, 'rain')
    assert.equal(refreshed.tempC, 24)
  }
  assert.equal(calls, 2)
})

test('sky: reads rain and wind, and falls back to calm when Open-Meteo omits them', async () => {
  let payload: Record<string, unknown> = {
    weather_code: 63,
    temperature_2m: 22.1,
    cloud_cover: 96,
    is_day: 1,
    precipitation: 3.46,
    wind_speed_10m: 18.24,
    wind_direction_10m: 250,
  }
  const sky = new Sky({ fetcher: async () => Response.json({ current: payload }), ttlMs: 0 })
  const wet = await sky.read('la-pago')
  assert.equal(wet.ok, true)
  if (wet.ok) {
    assert.equal(wet.condition, 'rain')
    assert.equal(wet.precipMm, 3.5)
    assert.equal(wet.windKmh, 18.2)
    assert.equal(wet.windFromDeg, 250)
  }
  payload = { weather_code: 0, temperature_2m: 30, cloud_cover: 5, is_day: 1, precipitation: 'x', wind_speed_10m: -4 }
  const calm = await sky.read('la-pago')
  assert.equal(calm.ok, true)
  if (calm.ok) {
    assert.equal(calm.precipMm, 0)
    assert.equal(calm.windKmh, 0)
    assert.equal(calm.windFromDeg, 0)
  }
})

test('sky: GET /v1/sky fails open with HTTP 200 when offline and forwards zero user headers', async () => {
  const seenHeaders: Record<string, string>[] = []
  const seenUrls: string[] = []
  const okFetcher: typeof fetch = async (input, init) => {
    seenUrls.push(String(input))
    const headers = new Headers(init?.headers)
    seenHeaders.push(Object.fromEntries(headers.entries()))
    return Response.json({
      current: { weather_code: 0, temperature_2m: 29.4, cloud_cover: 15, is_day: 1 },
    })
  }
  const s = new Etnos(':memory:', ORIGIN)
  try {
    const member = s.provision('did:plc:' + 's'.repeat(24), 'Anggota (data uji)')
    const okHandler = api(s, { skyFetcher: okFetcher })
    const res = await okHandler(
      new Request(ORIGIN + '/v1/sky?place=la-pago', {
        headers: {
          cookie: '__Host-strata=secret-session',
          authorization: 'Bearer ' + member.token,
          'x-forwarded-for': '203.0.113.55',
          'user-agent': 'PrivateBrowser/9.0',
        },
      }),
    )
    assert.equal(res.status, 200)
    const body = (await res.json()) as { ok: boolean; place: { key: string; label: string }; condition?: string; tempC?: number }
    assert.equal(body.ok, true)
    assert.equal(body.place.key, 'la-pago')
    assert.equal(body.place.label, 'Wamena')
    assert.equal(body.condition, 'clear')
    assert.equal(body.tempC, 29)
    assert.equal(seenUrls.length, 1)
    assert.match(seenUrls[0]!, /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?latitude=-4\.0977&longitude=138\.9481/)
    assert.deepEqual(seenHeaders[0], { accept: 'application/json' })

    const failHandler = api(s, {
      skyFetcher: async () => {
        throw new Error('offline')
      },
    })
    const offline = await failHandler(new Request(ORIGIN + '/v1/sky?place=saireri'))
    assert.equal(offline.status, 200)
    const failBody = (await offline.json()) as { ok: boolean; place: { key: string; label: string } }
    assert.equal(failBody.ok, false)
    assert.equal(failBody.place.key, 'saireri')
    assert.equal(failBody.place.label, 'Biak')

    assert.equal(publicCacheTtl(new Request(ORIGIN + '/v1/sky?place=meepago')), 1800)
  } finally {
    s.close()
  }
})

test('sky: calls fetcher unbound so Cloudflare Workers global fetch does not throw Illegal invocation', async () => {
  // Simulates Cloudflare Workers global fetch, which rejects method-style `this.fetcher(...)` calls.
  async function strictUnboundFetch(this: unknown) {
    if (this !== undefined && this !== globalThis) {
      throw new TypeError('Illegal invocation')
    }
    return Response.json({
      current: { weather_code: 1, temperature_2m: 27.4, cloud_cover: 35, is_day: 1 },
    })
  }
  const sky = new Sky({ fetcher: strictUnboundFetch as unknown as typeof fetch })
  const res = await sky.read('mamta-tabi')
  assert.equal(res.ok, true)
  if (res.ok) {
    assert.equal(res.place.key, 'mamta-tabi')
    assert.equal(res.condition, 'partly-cloudy')
    assert.equal(res.tempC, 27)
  }
})
