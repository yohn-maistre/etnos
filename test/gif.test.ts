import test from 'node:test'
import assert from 'node:assert/strict'
import { Etnos } from '../src/core/store.ts'
import { api } from '../src/core/api.ts'
import { publicCacheTtl } from '../src/core/edge-cache.ts'
import { service, effectiveServiceKey } from '../src/ops/service-keys.ts'
import { contentInput } from '../src/posts/post-content.ts'
import {
  GIF_CACHE_TTL_MS,
  cleanGifUrl,
  clearGifCache,
  isAllowedGifUrl,
  searchGifs,
} from '../src/posts/gif.ts'

const ORIGIN = 'https://etnos.example'

test('gif: service key is registered in SERVICES and validates against Giphy trending', async () => {
  const gifService = service('gif')
  assert.ok(gifService)
  assert.equal(gifService.env, 'ETNOS_GIF_KEY')
  assert.equal(gifService.label, 'GIF (Giphy)')
  assert.equal(
    effectiveServiceKey(gifService, null, { ETNOS_GIF_KEY: 'env-gif-key-1234' }),
    'env-gif-key-1234',
  )
  assert.equal(
    effectiveServiceKey(gifService, { key: 'studio-gif-key-5678', added: 1 }, { ETNOS_GIF_KEY: 'env-gif-key-1234' }),
    'studio-gif-key-5678',
  )
  let seenUrl = ''
  const okFetcher: typeof fetch = async (input) => {
    seenUrl = String(input)
    return Response.json({ data: [] })
  }
  assert.equal(await gifService.check('giphy-test-key', okFetcher), true)
  assert.match(seenUrl, /^https:\/\/api\.giphy\.com\/v1\/gifs\/trending\?api_key=giphy-test-key&limit=1&rating=g$/)
  assert.equal(
    await gifService.check('bad-key', async () => new Response('nope', { status: 403 })),
    false,
  )
})

test('gif: unconfigured search returns { configured: false, items: [] } without touching network', async () => {
  clearGifCache()
  let called = 0
  const fetcher: typeof fetch = async () => {
    called++
    return Response.json({ data: [] })
  }
  const result = await searchGifs('kopi', { fetcher })
  assert.deepEqual(result, { configured: false, items: [] })
  assert.equal(called, 0)
})

test('gif: allowlist validates Giphy and Tenor HTTPS media URLs and strips tracking query params', () => {
  assert.equal(isAllowedGifUrl('https://media0.giphy.com/media/abc123/giphy.gif?cid=track&rid=xyz#frag'), true)
  assert.equal(
    cleanGifUrl('https://media0.giphy.com/media/abc123/giphy.gif?cid=track&rid=xyz#frag'),
    'https://media0.giphy.com/media/abc123/giphy.gif',
  )
  assert.equal(isAllowedGifUrl('https://i.giphy.com/xyz789.webp'), true)
  assert.equal(isAllowedGifUrl('https://media.tenor.com/abc/clip.gif'), true)
  assert.equal(isAllowedGifUrl('https://c.tenor.com/abc/clip.webp'), true)

  for (const bad of [
    'http://media0.giphy.com/media/abc/giphy.gif',
    'https://evil.example/giphy.gif',
    'https://media0.giphy.com.evil.example/a.gif',
    'https://media0.giphy.com/media/abc/index.html',
    'https://user:pass@media0.giphy.com/media/abc/giphy.gif',
    'https://media0.giphy.com:8443/media/abc/giphy.gif',
    'https://media0.giphy.com/media/../secret.gif',
    'javascript:alert(1)',
    '',
  ]) {
    assert.equal(isAllowedGifUrl(bad), false, bad)
  }
})

test('gif: maps Giphy search and trending responses, strips tracking params, drops untrusted URLs, and caches 10 minutes', async () => {
  clearGifCache()
  let now = 1_700_000_000_000
  const seenUrls: string[] = []
  const fetcher: typeof fetch = async (input) => {
    seenUrls.push(String(input))
    return Response.json({
      data: [
        {
          id: 'g1',
          title: 'Kopi Pagi',
          images: {
            fixed_width_small: {
              webp: 'https://media2.giphy.com/media/g1/100w.webp?cid=abc&ct=g',
              width: '100',
              height: '80',
            },
            fixed_width: {
              webp: 'https://media2.giphy.com/media/g1/200w.webp?cid=abc&ct=g',
              width: '200',
              height: '160',
            },
          },
        },
        {
          id: 'bad-host',
          title: 'Untrusted',
          images: {
            fixed_width: {
              url: 'https://tracker.evil.example/x.gif',
              width: '200',
              height: '200',
            },
          },
        },
      ],
    })
  }

  const cache = new Map()
  const first = await searchGifs('  Kopi   pagi ', { key: 'secret-key', fetcher, now: () => now, cache })
  assert.equal(first.configured, true)
  assert.equal(first.items.length, 1)
  assert.deepEqual(first.items[0], {
    id: 'g1',
    title: 'Kopi Pagi',
    previewUrl: 'https://media2.giphy.com/media/g1/100w.webp',
    url: 'https://media2.giphy.com/media/g1/200w.webp',
    width: 200,
    height: 160,
  })
  assert.match(seenUrls[0]!, /^https:\/\/api\.giphy\.com\/v1\/gifs\/search\?api_key=secret-key&q=Kopi%20pagi&limit=24&rating=g&lang=id$/)

  // Cache hit within 10 minutes for same normalized query (different case/spacing).
  now += GIF_CACHE_TTL_MS - 1000
  const hit = await searchGifs('kopi pagi', { key: 'secret-key', fetcher, now: () => now, cache })
  assert.deepEqual(hit, first)
  assert.equal(seenUrls.length, 1)

  // Cache expires after 10 minutes.
  now += 2000
  await searchGifs('kopi pagi', { key: 'secret-key', fetcher, now: () => now, cache })
  assert.equal(seenUrls.length, 2)

  // Empty query hits /trending endpoint.
  await searchGifs('', { key: 'secret-key', fetcher, now: () => now, cache })
  assert.match(seenUrls[2]!, /^https:\/\/api\.giphy\.com\/v1\/gifs\/trending\?api_key=secret-key&limit=24&rating=g$/)
})

test('gif: fails open with empty items on upstream error or timeout', async () => {
  const errResult = await searchGifs('hujan', {
    key: 'secret-key',
    cache: new Map(),
    fetcher: async () => new Response('rate limited', { status: 429 }),
  })
  assert.deepEqual(errResult, { configured: true, items: [] })

  const timeoutResult = await searchGifs('hujan', {
    key: 'secret-key',
    cache: new Map(),
    timeoutMs: 25,
    fetcher: async (_input, init) =>
      await new Promise<Response>((resolve, reject) => {
        const slow = setTimeout(() => resolve(Response.json({ data: [] })), 1000)
        init?.signal?.addEventListener('abort', () => {
          clearTimeout(slow)
          reject(new DOMException('aborted', 'AbortError'))
        })
      }),
  })
  assert.deepEqual(timeoutResult, { configured: true, items: [] })
})

test('gif: GET /v1/media/gif proxies without forwarding caller headers, fails open, and is edge-cached 600s', async () => {
  const seenHeaders: Record<string, string>[] = []
  const fetcher: typeof fetch = async (_input, init) => {
    seenHeaders.push(Object.fromEntries(new Headers(init?.headers).entries()))
    return Response.json({
      data: [
        {
          id: 'p1',
          title: 'Senyum',
          images: {
            fixed_width: { url: 'https://i.giphy.com/p1.gif?cid=track', width: '240', height: '180' },
          },
        },
      ],
    })
  }
  const s = new Etnos(':memory:', ORIGIN)
  try {
    const member = s.provision('did:plc:' + 'g'.repeat(24), 'Anggota (data uji)')
    const handler = api(s, { gifKey: () => 'test-giphy-key', gifFetcher: fetcher })
    const res = await handler(
      new Request(ORIGIN + '/v1/media/gif?q=senyum', {
        headers: {
          cookie: '__Host-strata=secret-cookie',
          authorization: 'Bearer ' + member.token,
          'x-forwarded-for': '203.0.113.10',
          'user-agent': 'PrivateBrowser/1.0',
        },
      }),
    )
    assert.equal(res.status, 200)
    const body = (await res.json()) as { configured: boolean; items: { id: string; url: string }[] }
    assert.equal(body.configured, true)
    assert.equal(body.items.length, 1)
    assert.equal(body.items[0]!.url, 'https://i.giphy.com/p1.gif')
    assert.deepEqual(seenHeaders[0], { accept: 'application/json' })

    const unconfiguredHandler = api(s, { gifFetcher: fetcher })
    const unconf = await unconfiguredHandler(new Request(ORIGIN + '/v1/media/gif?q=senyum'))
    assert.equal(unconf.status, 200)
    assert.deepEqual(await unconf.json(), { configured: false, items: [] })

    assert.equal(publicCacheTtl(new Request(ORIGIN + '/v1/media/gif?q=kopi')), 600)
  } finally {
    s.close()
  }
})

test('post-content: validates gif and longText attachments and allows gif-only or longText-only posts', () => {
  const now = Date.now()
  const okGif = contentInput(
    {
      gif: {
        url: 'https://media1.giphy.com/media/abc/giphy.gif?cid=remove-me',
        previewUrl: 'https://media1.giphy.com/media/abc/100w.webp?cid=remove-me',
        alt: 'Reaksi gembira',
        width: 320,
        height: 240,
      },
    },
    now,
  )
  assert.deepEqual(okGif.gif, {
    url: 'https://media1.giphy.com/media/abc/giphy.gif',
    previewUrl: 'https://media1.giphy.com/media/abc/100w.webp',
    alt: 'Reaksi gembira',
    width: 320,
    height: 240,
  })

  assert.throws(() => contentInput({ gif: { url: 'https://evil.example/a.gif' } }, now), /Invalid GIF link/)
  assert.throws(() => contentInput({ gif: { url: 'https://media1.giphy.com/a.gif', width: -10 } }, now), /Invalid GIF dimensions/)
  assert.throws(() => contentInput({ gif: { url: 'https://media1.giphy.com/a.gif', alt: 'a'.repeat(161) } }, now), /Invalid post field/)
  assert.throws(() => contentInput({ gif: { url: 'https://media1.giphy.com/a.gif', extra: 1 } }, now), /Invalid GIF attachment/)

  const okLong = contentInput({ longText: { title: 'Catatan lapangan', body: '  Isi cerita panjang.  ' } }, now)
  assert.deepEqual(okLong.longText, { title: 'Catatan lapangan', body: 'Isi cerita panjang.' })
  assert.throws(() => contentInput({ longText: { body: '   ' } }, now), /Long text body required/)

  const s = new Etnos(':memory:', ORIGIN)
  try {
    const member = s.provision('did:plc:' + 'p'.repeat(24), 'Penulis (data uji)')
    const community = s.createCommunity(member.actor.id, 'Ruang Uji', 'Deskripsi uji', 'public')
    const gifPost = s.createPost(member.actor.id, community.id, '', undefined, undefined, {
      content: { gif: { url: 'https://media.tenor.com/demo/wave.gif', alt: 'Sapaan' } },
    })
    assert.equal(gifPost.content?.gif?.url, 'https://media.tenor.com/demo/wave.gif')
    const longPost = s.createPost(member.actor.id, community.id, '', undefined, undefined, {
      content: { longText: { title: 'Catatan', body: 'Paragraf lengkap.' } },
    })
    assert.equal(longPost.content?.longText?.body, 'Paragraf lengkap.')
  } finally {
    s.close()
  }
})
