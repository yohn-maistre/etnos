import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readdirSync, readFileSync, statSync} from 'node:fs'
import {join, relative} from 'node:path'

/** Every read of the `posts` table, counted per file (docs/architecture/post-visibility.md).
 *
 * A new `FROM posts` or `JOIN posts` anywhere in src/ fails this test until it is counted here. Before you raise a
 * count, take the condition from src/posts/visibility.ts (`visiblePosts`, `postState`, `canSeePost`), or say in the
 * note why the read needs none: a steward's or the operator's view, the author's own posts, or an internal read
 * that nothing shows. Files that show posts to a reader or a model must import the helper. */
const READS: Record<string, {reads: number; helper: boolean; note: string}> = {
  'src/core/core.ts': {reads: 28, helper: true, note: 'getPost, feed, feedPage (with previewReply and balanced reply stats), entryPolls and views; the rest are posting limits, the outbox and moderation'},
  'src/events/events.ts': {reads: 17, helper: true, note: 'event lists and thread answers; reminders and follow-ups recheck the person before sending'},
  'src/core/schema.ts': {reads: 15, helper: false, note: 'migrations, counters and notification triggers; src/accounts/push.ts checks the reader before sending'},
  'src/kamus/kamus-ask.ts': {reads: 10, helper: true, note: 'Kamus in posts: one community at a time, after its access check'},
  'src/community/forum.ts': {reads: 5, helper: true, note: 'edit and delete checks, the steward moderation view, posting rate'},
  'src/aksara/aksara-auto.ts': {reads: 7, helper: true, note: "Aksara's own recent posts and the replies under its daily questions, in public communities only (modelMayRead)"},
  'src/knowledge/tentang.ts': {reads: 4, helper: true, note: 'Percakapan: public opening posts'},
  'src/knowledge/knowledge-model.ts': {reads: 6, helper: true, note: 'cited posts; a steward cites, the witness scope is checked'},
  'src/accounts/social.ts': {reads: 4, helper: true, note: 'people and bookmarks as the reader; report lists for stewards'},
  'src/accounts/push.ts': {reads: 4, helper: true, note: 'checked as the person receiving it, at sending time'},
  'src/posts/ranking.ts': {reads: 4, helper: true, note: 'Jelajah: public only'},
  'src/knowledge/topic-classifier.ts': {reads: 3, helper: true, note: 'embeddings and related posts: MODEL'},
  'src/community/kios.ts': {reads: 3, helper: true, note: 'Kios: public only'},
  'src/community/groups.ts': {reads: 3, helper: true, note: 'Dibicarakan: public only'},
  'src/aksara/resident.ts': {reads: 7, helper: true, note: 'public Jadwal and public weekly desk (questions, news summaries, harvested contributor posts)'},
  'src/aksara/sleep-consolidation.ts': {reads: 1, helper: true, note: 'nightly Sleep Consolidation reads public communities only via visiblePosts(MODEL)'},
  'src/aksara/chronicles.ts': {reads: 2, helper: true, note: 'Jejak Hari tiles and day pages: public child communities for node/group scopes, checked community via postState'},
  'src/aksara/memory-store.ts': {reads: 2, helper: true, note: 'public-only Lembaga mental model post counts via visiblePosts(VISITOR) and postState'},
  'src/aksara/aksara-register.ts': {reads: 3, helper: false, note: "internal: chooses Aksara's register from a thread; nothing is shown"},
  'src/posts/visibility.ts': {reads: 1, helper: false, note: "the helper itself: the opening post's hidden flag, by primary key"},
  'src/posts/search.ts': {reads: 2, helper: true, note: 'people with a post this reader may see'},
  'src/posts/post-translation.ts': {reads: 1, helper: true, note: 'translation by a hosted model: MODEL'},
  'src/ops/angka.ts': {reads: 2, helper: false, note: "steward counts of open reports; the usage meter's community of a request"},
  'src/kamus/kamus.ts': {reads: 2, helper: true, note: 'one community, after its access check'},
  'src/kamus/kamus-card.ts': {reads: 2, helper: true, note: 'one community, after getPost and membership'},
  'src/community/offerings.ts': {reads: 2, helper: true, note: 'each item then goes through getPost; the offer limit counts own posts'},
  'src/aksara/resident-question.ts': {reads: 2, helper: true, note: 'the question for a hosted model: modelMayRead'},
  'src/accounts/dm.ts': {reads: 2, helper: true, note: 'who a person may find and write to'},
  'src/situs/situs.ts': {reads: 1, helper: true, note: 'Situs: public only'},
  'src/ops/node-backup.ts': {reads: 1, helper: false, note: 'operator: is the node empty before a restore'},
  'src/knowledge/wiki.ts': {reads: 1, helper: true, note: 'Ensiklopedia announcement: public only'},
  'src/knowledge/periksa.ts': {reads: 1, helper: true, note: "evidence from the card's own community"},
  'src/community/reports.ts': {reads: 1, helper: false, note: "operator: the node's report queue"},
  'src/community/public-work.ts': {reads: 1, helper: true, note: 'origin post: public only'},
  'src/aksara/aksara-requests.ts': {reads: 1, helper: true, note: 'the public post a request was made in'},
  'src/accounts/activity.ts': {reads: 2, helper: true, note: 'reply notifications as the reader'},
  'src/community/starter-pack.ts': {reads: 1, helper: true, note: 'idempotent starter seed checks whether a public room already has a visible post via postState'},
}

const ROOT = new URL('..', import.meta.url).pathname
const READ = /\b(FROM|JOIN)\s+posts\b/g
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') ? [path] : []
  })
}
/** Reads in code and SQL, not in comments: lines that start a comment are skipped. */
function count(source: string) {
  return source.split('\n').filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line)).reduce((n, line) => n + (line.match(READ)?.length ?? 0), 0)
}

test('every read of posts is counted and goes through src/posts/visibility.ts or says why it needs none', () => {
  const found: Record<string, number> = {}
  for (const path of files(join(ROOT, 'src'))) {
    const n = count(readFileSync(path, 'utf8'))
    if (n) found[relative(ROOT, path)] = n
  }
  const problems: string[] = []
  for (const [file, n] of Object.entries(found)) {
    const known = READS[file]
    if (!known) problems.push(`${file} reads posts ${n} times and is not listed here`)
    else if (known.reads !== n) problems.push(`${file} reads posts ${n} times, listed as ${known.reads}`)
  }
  for (const file of Object.keys(READS)) if (!found[file]) problems.push(`${file} is listed here but no longer reads posts; remove it`)
  for (const [file, known] of Object.entries(READS)) {
    if (!known.helper || !found[file]) continue
    if (!/from ['"](\.\.\/posts\/|\.\/)visibility\.ts['"]/.test(readFileSync(join(ROOT, file), 'utf8'))) problems.push(`${file} shows posts but does not use src/posts/visibility.ts`)
  }
  assert.deepEqual(problems, [], 'Route new reads of posts through src/posts/visibility.ts (docs/architecture/post-visibility.md), then update the count here.')
})

test('the helper is the only place that spells out who reaches a community for posts', () => {
  // The membership clause and the hidden/deleted pair, as they were copied by hand before the helper.
  const copies = /m\.actor_id=\? AND m\.active=1\)\)[^`'"]*\b(FROM|JOIN)\s+posts|\bp\.hidden=0 AND p\.deleted=0|\bhidden=0 AND deleted=0|\bdeleted=0 AND hidden=0/
  const offenders = files(join(ROOT, 'src')).filter((path) => !path.endsWith('visibility.ts') && !path.endsWith('schema.ts') && copies.test(readFileSync(path, 'utf8'))).map((path) => relative(ROOT, path))
  assert.deepEqual(offenders, [])
})
