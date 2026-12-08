// Screenshots of a fixed list of pages at 390 and 1280 px, light and dark, signed out and signed in, against the
// local server from scripts/visual/serve.mjs. Compare two runs with scripts/visual/diff.mjs. See README.md here.
// Usage: node scripts/visual/shoot.mjs --out=DIR [--origin=https://etnos.test:8798] [--only=home,explore]
//        [--widths=390,1280] [--themes=light,dark] [--who=out,in]
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { request } from 'node:https'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? 'playwright')

const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v ?? '1'] }))
if (!flags.out) throw Error('Pass --out=DIR')
const origin = flags.origin ?? 'https://etnos.test:8798', host = new URL(origin).hostname
const list = (v, d) => (v ?? d).split(',').filter(Boolean)
const widths = list(flags.widths, '390,1280').map(Number), themes = list(flags.themes, 'light,dark'), who = list(flags.who, 'out,in')
// One fixed moment (noon in Jayapura), so relative dates, Kata hari ini and the clock theme never move between runs.
// Not reducedMotion: 'reduce', because PetaKataMap.svelte loops forever with it (8 December 2026); screenshots
// disable CSS animations instead.
const NOW = new Date('2026-12-10T03:00:00Z')
mkdirSync(flags.out, { recursive: true })

// The local server's names resolve to this machine, and Chromium must not send them through a proxy.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/proxy/i.test(k)))
const browser = await chromium.launch({ args: [`--host-resolver-rules=MAP ${host} 127.0.0.1`], env })
// Node requests go straight to this machine with the local name in the Host header (the certificate is self-signed).
const api = (path, method = 'GET') => new Promise((resolve, reject) => {
  const u = new URL(origin + path)
  const req = request({ host: '127.0.0.1', port: u.port, path: u.pathname + u.search, method, servername: host, rejectUnauthorized: false, headers: { host: u.host } }, (res) => {
    let body = ''
    res.on('data', (c) => (body += c))
    res.on('end', () => resolve(res.statusCode === 200 ? body : null))
  })
  req.on('error', reject)
  req.end()
})
const communities = JSON.parse(await api('/v1/communities'))
const room = communities[0].id
const feed = JSON.parse(await api('/v1/feed/page?community=' + room) ?? 'null')
const items = Array.isArray(feed) ? feed : feed?.items ?? []
if (!items.length) throw Error('No posts in the seeded feed')
// A post with replies makes a fuller thread; the seed replies to every third post.
const thread = items.find((p) => (p.replyCount ?? p.replies ?? 0) > 0) ?? items[0]
const author = thread?.author_id ?? thread?.author?.id ?? thread?.actor_id

const wikiPage = JSON.parse(await api('/v1/wiki'))[0]?.id

const pages = {
  home: '/',
  welcome: '/?welcome',
  explore: '/explore',
  community: '/communities/' + room,
  'community-kamus': '/communities/' + room + '?tab=kamus',
  profile: '/people/' + author,
  thread: '/square/' + thread?.id,
  kamus: '/wiki/jenis/kamus',
  wiki: '/wiki',
  'wiki-entry': '/wiki/bahasa-biak',
  'wiki-page': '/wiki/' + wikiPage,
  'peta-kata': '/peta-kata',
  dasbor: '/dashboard',
  messages: '/messages',
  settings: '/preferences',
  about: '/tentang',
}
const only = flags.only ? list(flags.only) : Object.keys(pages)
const failures = []
for (const signedIn of who) {
  const sid = signedIn === 'in' ? await api('/__visual/session', 'POST') : null
  if (signedIn === 'in' && !sid) throw Error('No session from /__visual/session; is scripts/visual/serve.mjs running?')
  for (const theme of themes) for (const width of widths) {
    const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: 1, timezoneId: 'Asia/Jayapura', locale: 'id-ID' })
    await ctx.clock.setFixedTime(NOW)
    if (sid) await ctx.addCookies([{ name: '__Host-strata', value: sid, domain: host, path: '/', secure: true, httpOnly: true, sameSite: 'Lax' }])
    await ctx.addInitScript((mode) => {
      const keep = (k, v) => { try { if (localStorage.getItem(k) === null) localStorage.setItem(k, v) } catch {} }
      keep('etnos.ui.appearance', JSON.stringify({ theme: mode, themeMode: mode, accent: '#6b2550', base: 'catatan', texture: 'grain', textureStrength: 'soft', fontPair: 'geist', externalMedia: true, version: 3 }))
      // The first-visit welcome would cover every page (the welcome page shoots it on its own), and the boot splash
      // shows once a session.
      try { if (location.search === '?welcome') localStorage.removeItem('etnos.welcome.v1'); else keep('etnos.welcome.v1', 'seen') } catch {}
      try { sessionStorage.setItem('etnos.boot.v1', 'shown') } catch {}
    }, theme)
    // Outside hosts (map tiles, news images) answer differently from run to run, so they are refused.
    await ctx.route((url) => url.host !== new URL(origin).host, (route) => route.abort())
    const page = await ctx.newPage()
    for (const name of only) {
      const path = pages[name]
      if (!path) continue
      const file = join(flags.out, `${name}--${width}--${theme}--${signedIn}.png`)
      try {
        await page.goto(origin + path, { waitUntil: 'load', timeout: 45000 })
        await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {})
        await page.evaluate(() => document.fonts.ready)
        // Lazy screens, previews and the Markdown renderer settle after the network goes quiet.
        await page.waitForTimeout(1500)
        await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
        await page.addStyleTag({ content: '*,*::before,*::after{caret-color:transparent!important}' })
        await page.screenshot({ path: file, fullPage: true, animations: 'disabled' })
        process.stdout.write('.')
      } catch (e) { failures.push(`${name} ${width} ${theme} ${signedIn}: ${e.message.split('\n')[0]}`); process.stdout.write('x') }
    }
    await ctx.close()
  }
}
await browser.close()
console.log(`\n${flags.out}: done` + (failures.length ? `, ${failures.length} failed:\n  ` + failures.join('\n  ') : ''))
