import type { Binding } from '../core/database.ts'

/** Who may see a post: the one rule, written once (docs/architecture/post-visibility.md).
 *
 * A post can be seen when the reader reaches its community (public for everyone, private for its active members,
 * checked now), no steward has hidden it (or, for a reply, the opening post of its thread), and its author has not deleted it (a deleted post stays as the empty
 * placeholder where a thread needs one). Anything that sends post text to a hosted model or an outside service reads
 * public communities only, whoever triggered it. Every read of the `posts` table either takes its condition from
 * here or is listed in `test/post-visibility-guard.test.ts` with the reason it needs none. */

/** Who the answer is for. */
export type Reader =
  /** Nobody signed in. Also anything kept or published for every visitor: the edge cache, Situs, Jelajah, share cards. */
  | { kind: 'visitor' }
  /** A signed-in person or agent: public communities and the communities where they are an active member now. */
  | { kind: 'person'; actorId: string }
  /** Everyone reading one community's thread: public communities and that community, never the asker's other ones. */
  | { kind: 'room'; communityId: string }
  /** A hosted model or an outside service: public communities only, whoever asked. */
  | { kind: 'model' }

export const VISITOR: Reader = { kind: 'visitor' }
export const MODEL: Reader = { kind: 'model' }
/** The reader for a request: a person when someone is signed in, else a visitor. */
export const readerOf = (actorId?: string | null): Reader => (actorId ? { kind: 'person', actorId } : VISITOR)
/** A signed-in person or agent, for code that already required one. */
export const personOf = (actorId: string): Reader => ({ kind: 'person', actorId })
/** What everyone in a thread of this community may see. */
export const roomOf = (communityId: string): Reader => ({ kind: 'room', communityId })

/** Which posts of a reachable community show.
 * - `live`: not hidden and not deleted. Lists, search, counts, and every model read.
 * - `thread`: not hidden; a deleted reply stays as the placeholder so a thread holds together. Feeds.
 * - `shown`: not hidden; a deleted post answers as its placeholder. One post by its address. */
export type PostState = 'live' | 'thread' | 'shown'

export type Clause = { sql: string; args: Binding[] }

/** The state part only, for a read inside one community whose access the caller already checked. */
export function postState(state: PostState = 'live', p = 'p'): string {
  const at = p ? p + '.' : ''
  // A reply under an opening post a steward hid is hidden with it (owner decision, 8 December 2026). A primary key
  // lookup on the root, and only replies have a root other than themselves. An unaliased read names the table.
  const root = `NOT EXISTS(SELECT 1 FROM posts hroot WHERE hroot.id=${at || 'posts.'}root_id AND hroot.id<>${at || 'posts.'}id AND hroot.hidden=1)`
  if (state === 'live') return `${at}hidden=0 AND ${at}deleted=0 AND ${root}`
  if (state === 'thread') return `${at}hidden=0 AND (${at}deleted=0 OR ${at}parent_id IS NOT NULL) AND ${root}`
  return `${at}hidden=0 AND ${root}`
}

/** Which communities the reader reaches. `c` is the alias of `communities` joined on the post's community. `param` is
 * the placeholder for the bound value, for a statement that numbers its parameters (`?1`). */
export function reach(reader: Reader, c = 'c', param = '?'): Clause {
  if (reader.kind === 'person') return { sql: `(${c}.visibility='public' OR EXISTS(SELECT 1 FROM memberships m WHERE m.community_id=${c}.id AND m.actor_id=${param} AND m.active=1))`, args: [reader.actorId] }
  if (reader.kind === 'room') return { sql: `(${c}.visibility='public' OR ${c}.id=${param})`, args: [reader.communityId] }
  return { sql: `${c}.visibility='public'`, args: [] }
}

export type VisibleOptions = {
  /** Deletion state; a model always reads live posts. */
  state?: PostState
  /** Alias of `posts`. */
  p?: string
  /** Alias of `communities`, joined by the caller on `c.id=p.community_id`. */
  c?: string
  /** Leave out archived communities as well (events, embeddings, related posts). */
  archived?: boolean
  /** Placeholder for the bound value; see `reach`. */
  param?: string
}

/** Posts this reader may see: reach and state together, as SQL with its bound values in order. */
export function visiblePosts(reader: Reader, o: VisibleOptions = {}): Clause {
  const p = o.p ?? 'p', c = o.c ?? 'c', state = reader.kind === 'model' ? 'live' : o.state ?? 'live'
  if (reader.kind === 'model' && o.state && o.state !== 'live') throw new Error('A model reads live posts only')
  const r = reach(reader, c, o.param)
  const sql = [postState(state, p), r.sql, ...(o.archived ? [`COALESCE(${c}.archived,0)=0`] : [])].join(' AND ')
  return { sql, args: r.args }
}

/** What the rule needs to know about a community, for checks made in code. */
export type CommunityFacts = { id: string; visibility: string; archived?: number | null }
/** Looks up a person's active membership now; the node's `membership` satisfies it. */
export type Memberships = { membership(actorId: string | undefined, communityId: string): unknown }

/** May this reader reach this community now. */
export function mayReach(store: Memberships, reader: Reader, community: CommunityFacts): boolean {
  if (community.visibility === 'public') return true
  if (reader.kind === 'person') return !!store.membership(reader.actorId, community.id)
  if (reader.kind === 'room') return reader.communityId === community.id
  return false
}

/** May a hosted model or outside service read this community's content. */
export const modelMayRead = (community: Pick<CommunityFacts, 'visibility'>): boolean => community.visibility === 'public'

/** The state check for one post row, as `postState` says it in SQL. `root_hidden` is the opening post's `hidden`, for
 * a reply (read it with `SELECT (SELECT hidden FROM posts r WHERE r.id=p.root_id AND r.id<>p.id) root_hidden`).*/
export function stateAllows(post: { hidden: number; deleted: number; parent_id?: string | null; root_hidden?: number | null }, state: PostState = 'live'): boolean {
  if (post.hidden || post.root_hidden) return false
  if (state === 'live') return !post.deleted
  if (state === 'thread') return !post.deleted || post.parent_id != null
  return true
}

/** May this reader see this one post: the code form of `visiblePosts`, for a row already read by its id. */
export function canSeePost(store: Memberships & { community(id: string): CommunityFacts }, reader: Reader, post: { hidden: number; deleted: number; parent_id?: string | null; root_hidden?: number | null; community_id: string }, state: PostState = 'live'): boolean {
  if (!stateAllows(post, reader.kind === 'model' ? 'live' : state)) return false
  return mayReach(store, reader, store.community(post.community_id))
}
