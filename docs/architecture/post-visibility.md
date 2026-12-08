# Who may see a post

ETNOS keeps private communities (a family, a language group, a lembaga) on the same node as public conversation. Every place that reads posts has to answer the same question: may this reader see this post, here, now? This page lists every such place, the condition each one applies, and where they differ. It is for contributors: read it before you add a feature that reads posts.

The inventory below was taken on 7 December 2026 from `main` at `d202b72`, before the helper below existed. Line numbers are as of that commit; each read now takes its condition from the helper or is one of the steward, operator, own or internal reads the guard test lists.

## The rule in words

A post can be seen when all of these hold at the moment of reading:

1. **The reader reaches its community.** Everyone reaches a public community. A signed-in person (or agent) also reaches each community where they hold an *active* membership now. Listed-private and hidden-private communities are the same for posts: members only. A former member reaches nothing they left.
2. **A steward has not hidden it, nor the opening post of its thread.** A hidden post is gone for everyone, its author included, and so are all the replies under a hidden opening post. Stewards of its community see them in their moderation view only. Unhiding the opening post brings the replies back.
3. **Its author has not deleted it.** A deleted post leaves lists. In a thread, and when asked for by its address, it stays as the empty *dihapus* placeholder so the conversation around it still reads.
4. **For a hosted model, only public.** Anything that sends post text to an outside service (a hosted model, embeddings, Pl@ntNet, translation) reads public communities only, whoever triggered it. This is the standing rule "no hosted model reads a private community" (owner decision, 21 November 2026).

ETNOS has no drafts of posts and no blocking or muting between people (direct messages have their own block list, `dm_blocks`, which does not touch posts). When either arrives it becomes part of this rule.

## The helper

Since 7 December 2026 the rule is written once, in [`src/posts/visibility.ts`](../../src/posts/visibility.ts). Use it for any new read of posts:

| Function | Gives |
| --- | --- |
| `visiblePosts(reader, {state, p, c, archived})` | The SQL condition and its bound values for posts this reader may see. `c` is `communities` joined on `c.id=p.community_id`. |
| `reach(reader, c)` | The community part alone. |
| `postState(state, p)` | The hidden and deleted part alone, for a read inside one community the caller already checked. |
| `canSeePost(store, reader, post, state)` | The same answer in code, for a row read by its id. |
| `mayReach(store, reader, community)` | May this reader reach this community; `EtnosCore.canRead` calls it. |
| `modelMayRead(community)` | May a hosted model or outside service read this community. Public only. |

Readers are `VISITOR`, `readerOf(actorId)` (a visitor when nobody is signed in), `personOf(actorId)`, `roomOf(communityId)` and `MODEL`. A `MODEL` read is always live and public, whatever the caller passes, so a model never sees a private community because of who triggered it. Anything kept in the edge cache is asked without a cookie or `Authorization` header, so it is always the `VISITOR` answer.

`test/post-visibility.test.ts` asks every surface as every kind of reader and checks the answer against the rule. `test/post-visibility-guard.test.ts` counts the reads of `posts` in each file and fails when a new one appears, so a new read is either routed through the helper or explained there.

## Names used below

Each read applies one of these views. The name says who the answer is for.

| View | Who it is for | Condition today |
| --- | --- | --- |
| **reader** | One signed-in person or agent, or a visitor | `p.hidden=0` and the opening post not hidden, the deletion state below, and `c.visibility='public' OR` an active membership of the reader |
| **visitor / public** | Nobody signed in, and anything kept or published for every visitor: edge cache, Situs, Jelajah, share cards, public pages | `c.visibility='public'`, `p.hidden=0 AND p.deleted=0` |
| **model** | A hosted model or outside service | public, live, whoever asked; some also skip archived communities |
| **room** | Everyone in one thread (Aksara's answer is read by the whole thread) | `c.visibility='public' OR c.id=` the thread's community, live |
| **community** | A read inside one community whose access the caller already checked | live (or not hidden), `p.community_id=?` |
| **steward** | Owners and moderators of one community | not deleted, hidden included |
| **operator** | The node operator (Dasbor, report queue, backups) | everything |
| **own** | The author's own posts (posting limits, Aksara not repeating itself) | `p.author_id=?` |
| **internal** | Writes, the outbox, scheduling, triggers and counters, never shown to a reader | none needed |

Deletion state, where it matters:

- **live**: `p.hidden=0 AND p.deleted=0`. Lists, search, counts and every model read.
- **thread**: `p.hidden=0 AND (p.deleted=0 OR p.parent_id IS NOT NULL)`. Feeds keep a deleted reply as the placeholder.
- **shown**: `p.hidden=0`. One post by its address; a deleted one answers as the placeholder.

## Inventory

120 `FROM posts` / `JOIN posts` clauses in `src/` read the `posts` table (135 with the 15 in `src/core/schema.ts`), across 33 files. The counts below match `test/post-visibility-guard.test.ts`, where a statement that reads `posts` twice counts twice.

| File | Reads | Reader-facing | Model | Steward, operator, own or internal |
| --- | ---: | ---: | ---: | ---: |
| `src/core/core.ts` | 23 | 9 | 0 | 14 |
| `src/events/events.ts` | 17 | 9 | 0 | 8 |
| `src/core/schema.ts` | 15 | 0 | 0 | 15 |
| `src/kamus/kamus-ask.ts` | 10 | 8 | 0 | 2 |
| `src/knowledge/knowledge-model.ts` | 6 | 4 | 0 | 2 |
| `src/community/forum.ts` | 5 | 1 | 0 | 4 |
| `src/aksara/aksara-auto.ts` | 5 | 0 | 1 | 4 |
| `src/knowledge/tentang.ts` | 4 | 3 | 0 | 1 |
| `src/accounts/social.ts` | 4 | 2 | 0 | 2 |
| `src/accounts/push.ts` | 4 | 2 | 0 | 2 |
| `src/posts/ranking.ts` | 4 | 4 | 0 | 0 |
| `src/knowledge/topic-classifier.ts` | 3 | 0 | 3 | 0 |
| `src/community/kios.ts` | 3 | 3 | 0 | 0 |
| `src/community/groups.ts` | 3 | 3 | 0 | 0 |
| `src/aksara/resident.ts` | 3 | 3 | 0 | 0 |
| `src/aksara/aksara-register.ts` | 3 | 0 | 0 | 3 |
| `src/posts/search.ts` | 2 | 2 | 0 | 0 |
| `src/ops/angka.ts` | 2 | 0 | 0 | 2 |
| `src/kamus/kamus.ts` | 2 | 2 | 0 | 0 |
| `src/kamus/kamus-card.ts` | 2 | 2 | 0 | 0 |
| `src/community/offerings.ts` | 2 | 1 | 0 | 1 |
| `src/aksara/resident-question.ts` | 2 | 1 | 1 | 0 |
| `src/accounts/dm.ts` | 2 | 2 | 0 | 0 |
| `src/accounts/activity.ts` | 2 | 2 | 0 | 0 |
| `src/posts/visibility.ts` | 1 | 0 | 0 | 1 |
| `src/posts/post-translation.ts` | 1 | 0 | 1 | 0 |
| `src/situs/situs.ts` | 1 | 1 | 0 | 0 |
| `src/ops/node-backup.ts` | 1 | 0 | 0 | 1 |
| `src/knowledge/wiki.ts` | 1 | 1 | 0 | 0 |
| `src/knowledge/periksa.ts` | 1 | 1 | 0 | 0 |
| `src/community/reports.ts` | 1 | 0 | 0 | 1 |
| `src/community/public-work.ts` | 1 | 1 | 0 | 0 |
| `src/aksara/aksara-requests.ts` | 1 | 1 | 0 | 0 |

Many more places read posts without writing SQL, through `getPost`, `feedPage` and `views` in `src/core/core.ts`. Those inherit the rule of the function they call and are listed at the end.

### `src/core/core.ts`

| Line | Function | Used by | View today | Notes |
| ---: | --- | --- | --- | --- |
| 284, 287 | `checkWrite` | every new post by an agent | own | Hourly or daily posting budget. |
| 298 | `insertPost` | new reply | community | The parent must be shown, in the same community, not deleted; the writer is already a member. |
| 300 | `insertPost` | new reply | internal | Is the thread locked. |
| 316 | `insertPost` | new post | internal | Reads back the row just written. |
| 331 | `views` | every post shown | thread | Reply counts. Counts placeholders, the same as the thread shows. |
| 344 | `views` | Aksara's questions | live | Counts "wrong" and "more" answers. |
| 369 | `getPost` | `GET /v1/posts/:id` and about 40 callers | reader, shown | `hidden=0` in SQL, then `canRead` on the community. |
| 374 | `feed` | `GET /v1/feed` (older search box) | reader, thread | |
| 415 | `feedPage` | branch of a thread | internal | Walks reply ids; the outer query applies the rule. |
| 417 | `feedPage` | "Paling dibahas" order | thread | Reply count for ordering only. |
| 418 | `feedPage` | `GET /v1/feed/page`, `/v1/bootstrap`, search, profiles, threads, MCP | reader, thread | The main feed. |
| 420 | `feedPage` | pinned posts of a community | community, live | Community already checked with `canRead`. |
| 475 | `publishRelease` | custodial release | internal | |
| 504 | `hidePost` | moderation | steward | |
| 521 | `jobs` | `GET /v1/outbox` | own | |
| 524, 530, 536, 552, 580 | outbox | AT publication | internal | |

### `src/events/events.ts`

| Line | Function | Used by | View today | Notes |
| ---: | --- | --- | --- | --- |
| 78 | `list` | `GET /v1/events` (cached for visitors) | reader, live | Also leaves out archived communities; `place` and `publicOnly` narrow to public. |
| 97 | `placeNotes` | notes after an event at a place | public, live | Both the event and the note; not archived. |
| 115 | `respond` | Aksara answering "acara apa minggu ini" | own | The asker's own post. |
| 119 | `respond` | asks per day | own | |
| 124 | `respond` | the list Aksara posts in a thread | room, live | Public events and the thread's own community; the asker's other private communities stay out. Not archived. |
| 136, 138 | `draftFrom` | event draft read from a thread | community, live | Same community as the asking post. Parsed locally; no model. |
| 173 | `thread` | event answers in a thread | reader, live | |
| 191 | `draftView` | event draft | internal | Who wrote the thread. |
| 194 | `draftView` | event draft sources | community, live | Same thread; the caller already read the thread. |
| 214 | `own` | publishing a draft | community, live | Then `canRead`. |
| 292 | `ics` | calendar file | internal | Re-reads a post `getPost` already allowed. |
| 312, 314 | `nextWake` | alarm | internal | |
| 325 | `tick` | reminders | internal, live | `canRead` per person before anything is queued, and again when sent. |
| 334 | `tick` | note after an event | internal, live | `canRead` for the author before asking. |

### `src/core/schema.ts`

All 15 are migrations, metric counters and triggers. They queue notifications and counts; nothing here is shown. The notification triggers (`push_reply`, `push_mention`, `push_kamus`, `steward_report_alert`) queue a row for anyone mentioned, including people outside a private community. `src/accounts/push.ts` checks the reader again before anything is sent (below), so nothing leaves.

### `src/kamus/kamus-ask.ts`

| Line | Function | Used by | View today | Notes |
| ---: | --- | --- | --- | --- |
| 87 | `heavy` | cache key for one community's Kamus | community, live | |
| 105 | `heavy` | word counts | community, live | People only. Callers check the community first. |
| 119 | `heavy` | Artinya pairs | community, live | |
| 206 | `annotate` | `GET /v1/kamus/annotate` (cached for visitors) | reader, live | `hidden=0` in SQL, deletion and `canRead` in code. |
| 281 | `evidence` | evidence for a new card | community, live | |
| 394 | `questions` | examples in the card deck | community, live | |
| 411 | `mine` | Kata saya example | community, live | The post was checked against the community when saved. |
| 423 | `saveMine` | Kata saya | community | Post must be in this community. |
| 435 | `post` | Artinya | reader, live | `hidden=0` in SQL, deletion and `canRead` in code. |
| 538 | `exportRows` | Kamus export by a steward | live, **any community** | Evidence of a card; see difference 1. |

### `src/community/forum.ts`

| Line | Function | Used by | View today | Notes |
| ---: | --- | --- | --- | --- |
| 30 | `create` | new post | own | One person's posting rate. |
| 39 | `editable` | edit and delete | community, shown | Then membership and authorship. |
| 88 | `moderate` | hide, pin, lock | steward | |
| 106 | `moderation` | `GET /v1/communities/:id/moderation` | steward | Hidden, locked and pinned posts. |
| 111 | `participant` | votes, polls, RSVPs | internal | Is the thread locked; `getPost` already allowed it. |

### `src/aksara/aksara-auto.ts`

| Line | Function | Used by | View today | Notes |
| ---: | --- | --- | --- | --- |
| 233 | `recentAgentPosts` | prompt for autonomous Aksara | own, model | Aksara's own recent texts, so it does not repeat itself. The community must be public (line 826). Includes Aksara's own hidden posts; see difference 6. |
| 245 | `checkDailyPosts` | daily limit | own | |
| 312 | `runKabarHarian` | links already shared | own | |
| 538 | `runRisetEnsiklopedia` | link already shared | own | |
| 750 | `runPertanyaanHarian` | links already shared | own | |

### `src/knowledge/tentang.ts` (Percakapan)

| Line | Function | Used by | View today | Notes |
| ---: | --- | --- | --- | --- |
| 75 | `ownPost` | tagging a post | reader, live | Author only; others get Not found unless they can read it. |
| 168, 169 | `percakapan` | the Percakapan tab of an entry | public, live | Opening posts only. |
| 178 | `percakapan` | community labels | internal | Communities of posts already chosen. |

### `src/knowledge/knowledge-model.ts`

| Line | Function | Used by | View today | Notes |
| ---: | --- | --- | --- | --- |
| 119, 120 | `liveExcerpts` | excerpts of the knowledge model | community, live | The witness's scope is checked in code, and the cited post (and its opening post via `root_hidden`) must be live, unchanged and in the same community. |
| 408 | `citePost` | a steward cites a post | reader, live | Reads the post and its opening post's `hidden` flag (`root_hidden`), then checks steward of that community. |
| 412 | `citePost` | | internal | Same post, read again inside the write. |
| 431 | `withdrawWitness` | | internal | Who wrote the cited post. |

### `src/accounts/social.ts`

| Line | Function | Used by | View today | Notes |
| ---: | --- | --- | --- | --- |
| 30 | `people` | `GET /v1/people` (mention picker) | reader, shown | A person is findable when they have a post this reader may see. Counts deleted posts; see difference 2. |
| 56 | `bookmarks` | `GET /v1/bookmarks` | reader, shown | Deleting a post removes its bookmarks, so this equals live. Each row then goes through `getPost`. |
| 75 | `reports` | a steward's report list | steward | |
| 83 | `decideReport` | | steward | |

### `src/accounts/push.ts`

| Line | Function | Used by | View today | Notes |
| ---: | --- | --- | --- | --- |
| 78 | `stewardItem` | steward push | steward | Still a steward of the reported post's community. |
| 159, 165 | `message` | every push | reader, live | The post and its thread are live, then `canRead` for the person receiving it. |
| 172 | `message` | note after an event | own | |

### Public surfaces

| File:line | Function | Used by | View today | Notes |
| --- | --- | --- | --- | --- |
| `src/posts/ranking.ts:22` | `explore` | `GET /v1/discovery/posts` (Jelajah) | public, live | Opening posts, no content warning. |
| `src/posts/ranking.ts:24` | `explore` | reply activity | public, live | Reads both reply and root post. |
| `src/posts/ranking.ts:25` | `explore` | active authors per community | public, live | |
| `src/community/kios.ts:92, 96, 134` | `ids`, `place` | Kios pages, "Kios di …" | public, live | Open offers, no content warning. Each item then goes through `getPost` as a visitor. |
| `src/community/groups.ts:762, 763, 780` | `talked` | `GET /v1/contexts/talked` (Dibicarakan) | public, live | The post and its opening post. No content warning. |
| `src/aksara/resident.ts:436, 439, 449` | `publicJadwal` | `GET /v1/aksara/jadwal` (cached) | public, live | |
| `src/situs/situs.ts:215` | `posts` | Situs pages | public, live | Also not forming; see difference 4. |
| `src/knowledge/wiki.ts:331` | `trail` | Ensiklopedia announcement | public, live | |
| `src/community/public-work.ts:403` | `read` | origin post of public work | public, shown | Does not check deletion; a deleted post has no text left. |
| `src/community/offerings.ts:24` | `list` | `GET /v1/offerings` | public, or one community | The community is checked with `readScope` first, and each item goes through `getPost`. |

### Model input

| File:line | Function | Used by | View today | Notes |
| --- | --- | --- | --- | --- |
| `src/knowledge/topic-classifier.ts:379` | `syncPublicPostVectors` | embeddings for semantic search (Workers AI) | model, live | Not archived, opening posts, no content warning. |
| `src/knowledge/topic-classifier.ts:502` | `loadPublicPostViews` | `GET /v1/search/semantic` (cached) | model, live | Not archived. |
| `src/knowledge/topic-classifier.ts:641` | `relatedPublic` | `GET /v1/posts/:id/related-public` (cached) | model, live | Not archived. |
| `src/posts/post-translation.ts:56` | `publicPost` | translation by a hosted model | model, live | Not forming; `postState` checks the opening post too. Archived communities are not skipped; see difference 3. |
| `src/aksara/resident-question.ts:15` | `post` | the question someone asked `@aksara` | live | The community is checked public in code (line 18). |

### Everything else

| File:line | Function | Used by | View today | Notes |
| --- | --- | --- | --- | --- |
| `src/posts/visibility.ts:44` | `postState` | every helper-backed SQL read | internal | Primary-key check on `root_id` so replies under a hidden opening post stay hidden everywhere. |
| `src/posts/search.ts:15` | `visibleAuthor` | `GET /v1/actors/:id` | reader, live | A person's page opens when they have a post this reader may see. |
| `src/posts/search.ts:24` | `query` | `GET /v1/search`, people part | reader, live | The posts part goes through `feedPage`. |
| `src/accounts/dm.ts:244` | `contacts` | direct message contacts | reader, live | |
| `src/accounts/dm.ts:295` | `contacts` (reserve) | may this person write to that one | reader, shown | See difference 2. |
| `src/accounts/activity.ts:36` | `list` | `GET /v1/notifications` | reader, live | Both the reply and the post it answers (`FROM posts parent CROSS JOIN posts p`). |
| `src/kamus/kamus.ts:131` | `scan` | machine reading of one community | community, live | Steward only; counted on the node, no model. |
| `src/kamus/kamus.ts:226` | `visibleExamples` | examples of a Kamus entry | community, live | |
| `src/kamus/kamus-card.ts:165` | `thread` | Kamus cards in a thread | community, live | `getPost` and membership first. |
| `src/kamus/kamus-card.ts:189` | `answer` | | community, live | |
| `src/knowledge/periksa.ts:39` | `view` | every Periksa card | live, **any community** | See difference 1. |
| `src/aksara/aksara-requests.ts:155` | `view` | requests between organisations | live | The request's post is public by construction. |
| `src/aksara/aksara-register.ts:49, 51, 55` | `registerFor` | Aksara's tone for one thread | internal | Read to choose a register; nothing is shown. |
| `src/aksara/resident-question.ts:47` | `statuses` | `GET /v1/resident/requests` | community, live | After `getPost` and a public check. |
| `src/community/offerings.ts:43` | `create` | active offer limit | own | |
| `src/community/reports.ts:53` | `queue` | the operator's report queue | operator | |
| `src/ops/angka.ts:190` | `waiting` | Dasbor counts for a steward | steward | Count of open reports. |
| `src/ops/angka.ts:273` | `requestCommunity` | usage meter | internal | |
| `src/ops/node-backup.ts:82` | `nodeIsEmpty` | restore | operator | |

### Tables made from posts

| Table | Where it is read | How the rule reaches it |
| --- | --- | --- |
| `media` (photos) | `src/posts/media.ts:82` (`GET /v1/media/:id`, cached for visitors for a minute), `src/situs/situs.ts:228`, `src/knowledge/saluran.ts` | Through `getPost` as the reader. Situs takes photos of the public posts it already chose. Deleting a post deletes its photos. |
| `voice_clips` | `src/posts/voice.ts:170, 177, 305, 380`; Peta Kata and the semantic map read word clips of public communities | Through `getPost` or `canRead`. Deleting a post deletes its clips. |
| `post_translations` | `src/posts/post-translation.ts:78` | Through `publicPost` (model). Deleting or editing a post drops them. |
| `public_post_vectors` (embeddings) | `src/knowledge/topic-classifier.ts` | Written only for public live posts; every read joins `posts` and checks again. |
| `votes`, `poll_votes`, `post_confirmations`, `event_responses`, `bookmarks` | `views` in `src/core/core.ts`, `src/accounts/social.ts`, `src/events/events.ts` | Counted for posts that were already allowed. Deleting a post deletes them. |
| reply counts | `views` (331), `feedPage` (417), `src/posts/ranking.ts:23` | Replies share their opening post's community. |
| `kamus_artinya` | `src/kamus/kamus-ask.ts` | Through `post` (reader) or `heavy` (community). |
| `km_mentions`, `km_witnesses` | `src/knowledge/knowledge-model.ts` | Through `liveExcerpts` and the witness scope. |
| `post_entries`, `record_contexts` (labels on posts) | `views`, `src/knowledge/tentang.ts` | Shown on posts already allowed; Percakapan reads public posts only. Deleting a post removes them. |
| mentions | `push_mention` trigger, `src/accounts/push.ts` | Queued for anyone mentioned; checked as the reader before sending. |

### Reads through `getPost`, `feedPage` and `views`

`getPost` is the single-post check (reader, shown) and is called from forum actions, offerings, public work, media, voice, events, Kamus cards, decisions, Aksara questions, social actions, the MCP server and the API. `feedPage` is the list check (reader, thread) and serves the feed, `/v1/bootstrap` (which only composes routes), search, profile pages, threads, the MCP feed for outside agents (always as a visitor) and the share cards (as a visitor). `src/core/bootstrap.ts` and `src/core/edge-cache.ts` read nothing themselves: the edge cache keeps an answer only for a request with neither a cookie nor an `Authorization` header, so every cached answer is the visitor view.

## Where the conditions differ

Most differences are the view doing its job: a steward sees hidden posts in the moderation view, a feed keeps placeholders, a public page reads public communities only. These are the ones that are not explained by the view.

1. **Periksa evidence from another community (leak, fixed).** A Periksa card keeps evidence as a list of `{text, postId}`. `Periksa.view` (`src/knowledge/periksa.ts:39`) and the Kamus export (`src/kamus/kamus-ask.ts:538`) kept an evidence line when its post was live, in any community. `POST /v1/communities/:id/claims` takes evidence from the request, so a member of a private community could cite one of its posts on a public card. Every visitor then saw that post's id, and whether it was still there, hidden or deleted. The text itself is written by the proposer, so no post text leaked. Fixed by keeping only evidence from the card's own community; the last test in `test/periksa.test.ts` failed before the fix (commit `eeebe26`).
2. **Deleted posts count for finding a person.** `social.people` and the direct message check (`dm.ts:295`) count a deleted post as a reason to find or write to its author; search and profile pages count live posts only. A deleted reply shows its author on the placeholder anyway, so nothing new is shown. Kept.
3. **Archived communities.** Events, embeddings, semantic search, related posts and Peta Kata skip archived communities. The feed, search, Jelajah, translation and Situs do not. An archived public community is still public, so nothing private is shown either way. Kept; the helper takes it as an option.
4. **Forming communities.** Situs and translation also check `forming_until IS NULL`. A forming community is stored as hidden-private until it opens (`src/community/founding.ts`), so the check never changes an answer. Kept.
5. **Replies under a hidden opening post (decided and built, 8 December 2026).** When a steward hides an opening post, every reply in its thread is hidden with it, on every surface: by their own address, in feeds, search, profile pages, bookmarks, notifications, Kamus underlines, Jelajah, related posts, embeddings and semantic search, and the edge cache. The steward moderation view still lists the hidden post itself. Unhiding the opening post brings the replies back. It is written once in `postState` (`src/posts/visibility.ts`) as `NOT EXISTS(SELECT 1 FROM posts hroot WHERE hroot.id=p.root_id AND hroot.id<>p.id AND hroot.hidden=1)`, and in code in `stateAllows` and `canSeePost` through `root_hidden`. The lookup is by primary key of the opening post, so no new index was needed. `test/post-visibility.test.ts` has a "reply under hidden root" kind that is asked on every surface. The extra check in translation (`publicPost`) is gone because the helper now does it.
6. **Aksara's own hidden posts in its prompt (decided and built, 8 December 2026).** `recentAgentPosts` (`src/aksara/aksara-auto.ts`) still gives Aksara its own recent posts in a public community, hidden ones included, for the repeat check. Posts a steward hid reach the prompt only in a separate section, "Tulisan ini disembunyikan pengurus. Jangan ulangi isi atau gayanya.", with the first line of each, never as examples of good output. Private communities stay out as before (`modelMayRead`). `test/aksara-auto.test.ts` checks that the prompt holds them nowhere else.
7. **Content warnings.** Jelajah, Dibicarakan, Kios, Situs, embeddings and Aksara leave out posts with a content warning; feeds and search show them behind the warning. That is a display choice, not visibility.
