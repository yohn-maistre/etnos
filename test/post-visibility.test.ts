import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Etnos} from '../src/core/store.ts'
import {api} from '../src/core/api.ts'
import {Forum} from '../src/community/forum.ts'
import {Social} from '../src/accounts/social.ts'
import {Media} from '../src/posts/media.ts'
import {PostTranslations} from '../src/posts/post-translation.ts'
import {TopicClassifier} from '../src/knowledge/topic-classifier.ts'
import {image} from './media-fixture.ts'

/** Who may see which post, on every surface that lists posts (docs/architecture/post-visibility.md).
 *
 * One node, six readers and eight posts. Each surface is asked as each reader and must answer exactly the posts
 * the rule allows: public communities for everyone, a private community for its current members, nothing hidden by
 * a steward (and no reply under an opening post a steward hid), deleted posts only as the "dihapus" placeholder where a thread needs one, and for anything that feeds
 * a hosted model only public live posts, whoever asked. ETNOS has no drafts of posts and no blocking or muting
 * between people; when it gets them, they join this table. */

type Reader = 'visitor' | 'outsider' | 'member' | 'former' | 'steward' | 'author'
type Kind = 'public' | 'listed' | 'secret' | 'hidden' | 'deleted' | 'reply' | 'deletedReply' | 'hiddenReply'
const READERS: Reader[] = ['visitor', 'outsider', 'member', 'former', 'steward', 'author']
const KINDS: Kind[] = ['public', 'listed', 'secret', 'hidden', 'deleted', 'reply', 'deletedReply', 'hiddenReply']

function node() {
  const s = new Etnos(':memory:', 'https://visibility.example')
  const who = {
    steward: s.provision('did:web:steward.example', 'Pengelola (data uji)'),
    member: s.provision('did:web:member.example', 'Anggota (data uji)'),
    former: s.provision('did:web:former.example', 'Mantan anggota (data uji)'),
    author: s.provision('did:web:author.example', 'Penulis (data uji)'),
    outsider: s.provision('did:web:outsider.example', 'Orang luar (data uji)'),
  }
  const id = (r: Reader) => (r === 'visitor' ? undefined : who[r].actor.id)
  const open = s.createCommunity(who.steward.actor.id, 'Alun-alun (data uji)', 'Publik', 'public')
  const listed = s.createCommunity(who.steward.actor.id, 'Terdaftar (data uji)', 'Terdaftar', 'listed-private')
  const secret = s.createCommunity(who.steward.actor.id, 'Lingkar keluarga (data uji)', 'Tertutup', 'hidden-private')
  for (const r of ['member', 'author'] as const) s.join(who[r].actor.id, open.id)
  for (const r of ['member', 'former'] as const) for (const c of [listed, secret]) s.setMember(who.steward.actor.id, c.id, who[r].actor.id, true)
  const m = new Media(s), forum = new Forum(s), social = new Social(s)
  // Kamus on in every room, so its underlines (cached for visitors) are asked of every post.
  for (const c of [open, listed, secret]) s.run('INSERT INTO kamus_settings(community_id,machine_reading,language,updated,updated_by) VALUES(?,0,?,?,?)', c.id, 'mee', s.clock(), who.steward.actor.id)
  const photo = (r: Reader, c: string) => m.upload(id(r)!, c, image, 'Foto (data uji)').id
  const media: Partial<Record<Kind, string>> = {}
  const post = (k: Kind, r: Reader, c: string, text: string, parent?: string) => {
    const mediaId = parent ? undefined : photo(r, c)
    const p = s.createPost(id(r)!, c, text + ' kata-uji (data uji)', parent, undefined, {mediaIds: mediaId ? [mediaId] : []})
    if (mediaId) media[k] = mediaId
    return p
  }
  const posts: Record<Kind, string> = {} as never
  posts.public = post('public', 'steward', open.id, 'Kabar umum').id
  posts.listed = post('listed', 'member', listed.id, 'Kabar terdaftar').id
  posts.secret = post('secret', 'member', secret.id, 'Kabar keluarga').id
  posts.hidden = post('hidden', 'author', open.id, 'Kabar yang disembunyikan').id
  posts.deleted = post('deleted', 'author', open.id, 'Kabar yang dihapus').id
  posts.reply = post('reply', 'member', open.id, 'Balasan umum', posts.public).id
  posts.deletedReply = post('deletedReply', 'author', open.id, 'Balasan yang dihapus', posts.public).id
  // A reply written while its opening post was still shown; the steward hides the opening post afterwards.
  posts.hiddenReply = post('hiddenReply', 'member', open.id, 'Balasan di bawah kabar tersembunyi', posts.hidden).id
  // Everyone who can see a post when it is new keeps it; what they still see later is the question.
  for (const r of READERS) if (r !== 'visitor') for (const k of KINDS) try { social.bookmark(id(r)!, posts[k], true) } catch { /* not theirs to see */ }
  forum.moderate(who.steward.actor.id, posts.hidden, {action: 'hide', reason: 'Uji moderasi (data uji)'})
  forum.delete(who.author.actor.id, posts.deleted, 1)
  forum.delete(who.author.actor.id, posts.deletedReply, 1)
  s.setMember(who.steward.actor.id, secret.id, who.former.actor.id, false)
  s.setMember(who.steward.actor.id, listed.id, who.former.actor.id, false)
  const handle = api(s)
  const get = async (r: Reader, path: string) => {
    const r2 = r === 'visitor' ? undefined : who[r].token
    const res = await handle(new Request(s.base + path, {headers: r2 ? {authorization: 'Bearer ' + r2} : {}}))
    return {status: res.status, body: res.status === 200 && res.headers.get('content-type')?.includes('json') ? await res.json() : null}
  }
  return {s, who, id, open, listed, secret, posts, media, get}
}

type Seen = 'shown' | 'placeholder' | 'absent'
/** The rule, written once for the test. A list shows live posts; a thread and a single read also show the placeholder. */
function rule(r: Reader, k: Kind): Seen {
  const inPrivate = k === 'listed' || k === 'secret'
  if (inPrivate) return r === 'member' || r === 'steward' ? 'shown' : 'absent'
  if (k === 'hidden' || k === 'hiddenReply') return 'absent'
  if (k === 'deleted' || k === 'deletedReply') return 'placeholder'
  return 'shown'
}
/** Visible to a hosted model, and to anything kept for every visitor: public and live, whoever asked. */
const forModel = (k: Kind): boolean => k === 'public' || k === 'reply'
const roots: Kind[] = ['public', 'listed', 'secret', 'hidden', 'deleted']
const ids = (items: {id: string}[] | undefined) => new Set((items ?? []).map((p) => p.id))

test('who may see which post: one rule on every surface that lists posts', async () => {
  const n = node()
  const {posts, get} = n
  try {
    const kindOf = new Map(Object.entries(posts).map(([k, v]) => [v, k as Kind]))
    const report: string[] = []
    const check = (surface: string, r: Reader, k: Kind, seen: boolean, want: boolean) => {
      if (seen !== want) report.push(`${surface} as ${r}: ${k} ${seen ? 'shown' : 'missing'}, rule says ${want ? 'shown' : 'absent'}`)
    }
    for (const r of READERS) {
      // Lists of opening posts: the home feed (and /v1/bootstrap, which answers with it), the MCP feed for outside
      // agents (read as a visitor) and search. A deleted opening post leaves lists.
      const feed = ids((await get(r, '/v1/feed/page?roots=true&limit=100')).body?.items)
      const search = ids((await get(r, '/v1/search?q=kata-uji')).body?.posts)
      for (const k of roots) {
        check('feed', r, k, feed.has(posts[k]), rule(r, k) === 'shown')
        check('search', r, k, search.has(posts[k]), rule(r, k) === 'shown')
      }
      // One community's feed: a private one answers Not found to anyone outside it.
      for (const [c, k] of [[n.open.id, 'public'], [n.listed.id, 'listed'], [n.secret.id, 'secret']] as const) {
        const page = await get(r, `/v1/feed/page?community=${c}&roots=true`)
        check('community feed', r, k, ids(page.body?.items).has(posts[k]), rule(r, k) === 'shown')
        if (rule(r, k) === 'absent') assert.equal(page.status, 404, `community feed of ${k} as ${r}`)
      }
      // A person's page lists what this reader may see of them.
      const byAuthor = new Set([...ids((await get(r, `/v1/feed/page?author=${n.who.author.actor.id}&limit=100`)).body?.items), ...ids((await get(r, `/v1/feed/page?author=${n.who.member.actor.id}&limit=100`)).body?.items)])
      for (const k of ['listed', 'secret', 'hidden', 'deleted', 'reply', 'hiddenReply'] as Kind[]) check('author page', r, k, byAuthor.has(posts[k]), rule(r, k) === 'shown')
      // The whole feed with replies keeps deleted replies as placeholders so a thread holds together.
      const all = (await get(r, '/v1/feed/page?limit=100')).body?.items as {id: string; deleted: boolean}[]
      for (const k of KINDS) check('feed with replies', r, k, all.some((p) => p.id === posts[k]), rule(r, k) === 'shown' || (rule(r, k) === 'placeholder' && k === 'deletedReply'))
      // A thread: replies, with the deleted one as a placeholder.
      const thread = (await get(r, `/v1/posts/${posts.public}/replies`)).body?.items as {id: string; deleted: boolean}[]
      check('thread', r, 'reply', thread.some((p) => p.id === posts.reply && !p.deleted), true)
      check('thread', r, 'deletedReply', thread.some((p) => p.id === posts.deletedReply && p.deleted && !(p as unknown as {text: string}).text), true)
      // The thread of the hidden opening post: nothing in it, for anyone.
      const gone = await get(r, `/v1/posts/${posts.hidden}/replies`)
      check('thread of hidden root', r, 'hiddenReply', (gone.body?.items as {id: string}[] | undefined)?.some((p) => p.id === posts.hiddenReply) ?? false, false)
      // Search for the reply's own words, and the replies of the opening post as a branch of the feed.
      const found = ids((await get(r, '/v1/search?q=tersembunyi')).body?.posts)
      check('search (reply text)', r, 'hiddenReply', found.has(posts.hiddenReply), false)
      // One post by its address: the placeholder for a deleted one, Not found for anything the reader may not see.
      for (const k of KINDS) {
        const one = await get(r, `/v1/posts/${posts[k]}`), want = rule(r, k)
        const seen: Seen = one.status === 404 ? 'absent' : one.body?.deleted ? 'placeholder' : 'shown'
        if (seen !== want) report.push(`single post as ${r}: ${k} ${seen}, rule says ${want}`)
        // Its photo follows the post (the edge cache keeps a visitor's copy for a minute).
        if (n.media[k]) {
          const photo = await get(r, `/v1/media/${n.media[k]}`)
          check('media', r, k, photo.status === 200, want === 'shown')
        }
      }
      // Saved posts: kept while the reader may still see them.
      if (r !== 'visitor') {
        const saved = ids((await get(r, '/v1/bookmarks')).body as {id: string}[])
        for (const k of KINDS) check('bookmarks', r, k, saved.has(posts[k]), rule(r, k) === 'shown')
      }
      // Kamus underlines for the posts on a page: only posts this reader may see get any (cached for visitors).
      const marks = (await get(r, `/v1/kamus/annotate?posts=${KINDS.map((k) => posts[k]).join(',')}`)).body as Record<string, unknown>
      for (const k of KINDS) check('kamus annotate', r, k, !!marks && posts[k] in marks, rule(r, k) === 'shown')
      // Notifications: the opening post's author hears of replies they may still see.
      if (r !== 'visitor') {
        const heard = ((await get(r, '/v1/notifications')).body ?? []) as {id: string}[]
        check('notifications', r, 'hiddenReply', Array.isArray(heard) && heard.some((x) => x.id === 'reply:' + posts.hiddenReply), false)
      }
      // Jelajah ranks public opening posts only, whoever asks.
      const explore = ids((await get(r, '/v1/discovery/posts?limit=24')).body?.items)
      for (const k of roots) check('explore', r, k, explore.has(posts[k]), forModel(k))
      // Related public conversations (cached for visitors, built from embeddings): public live opening posts only.
      for (const k of roots) check('related-public', r, k, (await get(r, `/v1/posts/${posts[k]}/related-public`)).status === 200, forModel(k))
    }
    // A steward sees what was hidden, in the moderation view of their community only.
    const moderation = await get('steward', `/v1/communities/${n.open.id}/moderation`)
    assert.ok((moderation.body?.posts as {id: string}[]).some((p) => p.id === posts.hidden))
    // Unhiding the opening post brings its replies back, for the same readers.
    new Forum(n.s).moderate(n.who.steward.actor.id, posts.hidden, {action: 'restore', reason: 'Uji pemulihan (data uji)'})
    assert.equal((await get('visitor', `/v1/posts/${posts.hiddenReply}`)).status, 200)
    assert.ok(ids((await get('member', '/v1/feed/page?limit=100')).body?.items).has(posts.hiddenReply))
    new Forum(n.s).moderate(n.who.steward.actor.id, posts.hidden, {action: 'hide', reason: 'Uji moderasi (data uji)'})
    assert.equal((await get('visitor', `/v1/posts/${posts.hiddenReply}`)).status, 404)
    for (const r of ['outsider', 'member', 'author'] as Reader[]) assert.notEqual((await get(r, `/v1/communities/${n.open.id}/moderation`)).status, 200)
    // Hosted models: translation and embeddings read public live posts only, whoever asks.
    const tr = new PostTranslations(n.s)
    for (const k of KINDS) {
      let ok = true
      try { tr.publicPost(posts[k]) } catch { ok = false }
      check('translation (model)', 'visitor', k, ok, forModel(k))
    }
    await new TopicClassifier(n.s).searchSemantic({query: 'kabar'})
    const embedded = new Set(n.s.all<{post_id: string}>('SELECT post_id FROM public_post_vectors').map((v) => v.post_id))
    for (const k of roots) check('embeddings (model)', 'visitor', k, embedded.has(posts[k]), forModel(k))
    for (const p of embedded) assert.ok(kindOf.has(p))
    assert.deepEqual(report, [])
  } finally { n.s.close() }
})
