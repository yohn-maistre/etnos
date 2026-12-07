/**
 * Acara: events from a thread (the internal note "events").
 *
 * Everything here is node code. Listing, drafting, reminders, the .ics file and the follow-up after an event
 * work with no model and no resident runtime. Aksara's answers are thread cards that this code writes in
 * Aksara's voice, labelled as Aksara (AI); they are not posts, because Aksara holds no membership or posting
 * mandate in most communities, and a private community never admits a hosted runtime. Access is checked
 * whenever something is read, published, copied or sent.
 */
import { randomUUID } from 'node:crypto'
import { EtnosCore, Fault, type Post, type Community } from '../core/core.ts'
import { Forum } from '../community/forum.ts'
import { Groups } from '../community/groups.ts'
import { contentOf } from '../posts/post-content.ts'
import { postState, readerOf, roomOf, visiblePosts, VISITOR } from '../posts/visibility.ts'
import type { Binding } from '../core/database.ts'
import { registerFor, type Register } from '../aksara/aksara-register.ts'
import {
  eventIntent, readThread, witDate, witInstant, addDays, parseYmd, parseHm, ymdText, hmText,
  type DraftField, type Ymd,
} from './event-parse.ts'

const HOUR = 3600000, DAY = 86400000
/** An event with no end is taken to last this long, for "is it over" and the follow-up. */
export const DEFAULT_LENGTH = 3 * HOUR
/** Reminders go this long before the start. */
export const REMIND_BEFORE = HOUR
/** Events that ended longer ago than this get no follow-up (a new node, or an old event). */
const FOLLOWUP_WINDOW = 7 * DAY
const ASKS_PER_DAY = 30
const EVENT = "json_type(p.content,'$.event')='object'"
const START = "json_extract(p.content,'$.event.startsAt')"
const END = `COALESCE(json_extract(p.content,'$.event.endsAt'),${START}+${DEFAULT_LENGTH})`
/** Live posts, for every read here (src/posts/visibility.ts). */
const LIVE = postState('live')

type Fields = { title: DraftField<string>; date: DraftField<string>; start: DraftField<string>; end: DraftField<string>; place: DraftField<string>; placeId: string | null }
type DraftRow = { id: string; root_post_id: string; community_id: string; requester_id: string; fields: string; state: 'draft' | 'published' | 'dismissed'; revision: number; post_id: string | null; square_post_id: string | null; created: number; updated: number }
type AskRow = { post_id: string; root_post_id: string; kind: 'list' | 'draft'; scope: string; items: string; created: number }
export type EventItem = {
  id: string; title: string; startsAt: number; endsAt: number | null; location: string
  community: { id: string; title: string; visibility: Community['visibility'] }
  going: number; interested: number; myResponse: string | null; place: { slug: string; title: string } | null
}
const missing = (): never => { throw new Fault(404, 'Not found') }
const short = (v: unknown, max: number) => {
  if (v === null) return null
  if (typeof v !== 'string' || v.length > max) throw new Fault(400, 'Isian acara tidak valid')
  return v.trim() || null
}
const titleOf = (p: { text: string; content: string }) => {
  const c = contentOf(p.content)
  return c.title?.trim() || p.text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').split('\n')[0].slice(0, 120) || 'Acara'
}

export class Events {
  readonly store: EtnosCore
  readonly forum: Forum
  readonly groups: Groups
  constructor(store: EtnosCore, groups = new Groups(store), forum = new Forum(store)) { this.store = store; this.groups = groups; this.forum = forum }

  // ---- Listing -------------------------------------------------------------------------------------

  /** Events the viewer may see now: public communities and the viewer's own. Copies made to Alun-Alun are
   * left out of general lists, since their public original is already there. */
  list(viewer: string | undefined, o: { communityId?: string; placeId?: string; publicOnly?: boolean; from?: number; to?: number; past?: boolean; limit?: number } = {}) {
    const s = this.store, now = s.clock(), limit = o.limit ?? 20
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Fault(400, 'Limit must be between 1 and 50')
    if (o.communityId && !s.canRead(viewer, s.community(o.communityId))) missing()
    // A place or "public only" reads as a visitor would; otherwise as this reader. Archived communities list no events.
    const seen = visiblePosts(o.publicOnly || o.placeId ? VISITOR : readerOf(viewer), { archived: true })
    const where = [EVENT, seen.sql, 'p.parent_id IS NULL'], args: Binding[] = [...seen.args]
    if (o.communityId) { where.push('p.community_id=?'); args.push(o.communityId) }
    else where.push('NOT EXISTS(SELECT 1 FROM event_drafts d WHERE d.square_post_id=p.id)')
    if (o.placeId) {
      where.push("EXISTS(SELECT 1 FROM record_contexts rc WHERE rc.record_kind='post' AND rc.record_id=p.id AND rc.context_id IN (WITH RECURSIVE down(id,depth) AS (SELECT ?,0 UNION SELECT l.context_id,down.depth+1 FROM context_parents l JOIN down ON l.parent_id=down.id WHERE down.depth<8) SELECT id FROM down))")
      args.push(o.placeId)
    }
    if (o.past) { where.push(`${END}<=?`); args.push(now) }
    else { where.push(`${END}>?`); args.push(o.from ?? now) }
    if (o.to !== undefined) { where.push(`${START}<?`); args.push(o.to) }
    const rows = s.all<Post>(`SELECT p.* FROM posts p JOIN communities c ON c.id=p.community_id WHERE ${where.join(' AND ')} ORDER BY ${START} ${o.past ? 'DESC' : 'ASC'},p.id LIMIT ?`, ...args, limit)
    return this.items(rows, viewer)
  }
  private items(rows: Post[], viewer?: string): EventItem[] {
    if (!rows.length) return []
    const s = this.store, views = new Map(s.postViews(rows, viewer).map(v => [v.id, v]))
    const communities = new Map(s.all<Community>('SELECT * FROM communities WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify([...new Set(rows.map(r => r.community_id))])).map(c => [c.id, c]))
    const places = new Map(s.all<{ record_id: string; slug: string; title: string }>("SELECT rc.record_id,x.slug,x.title FROM record_contexts rc JOIN contexts x ON x.id=rc.context_id WHERE rc.record_kind='post' AND x.active=1 AND x.kind IN ('place','region') AND rc.record_id IN (SELECT value FROM json_each(?)) ORDER BY x.kind='region',x.title", JSON.stringify(rows.map(r => r.id))).reverse().map(r => [r.record_id, { slug: r.slug, title: r.title }]))
    return rows.map(p => {
      const v = views.get(p.id)!, e = v.event!, c = communities.get(p.community_id)!
      return { id: p.id, title: titleOf(p), startsAt: e.startsAt, endsAt: e.endsAt ?? null, location: e.location, community: { id: c.id, title: c.title, visibility: c.visibility }, going: e.going, interested: e.interested, myResponse: e.myResponse, place: places.get(p.id) ?? null }
    })
  }
  /** Notes written after events at a place and below it. Only public communities, only posts still shown. */
  placeNotes(contextId: string, limit = 6) {
    const s = this.store
    const rows = s.all<{ note_id: string; text: string; created: number; author: string; event_id: string; event_text: string; event_content: string; starts: number }>(
      `WITH RECURSIVE down(id,depth) AS (SELECT ?,0 UNION SELECT l.context_id,down.depth+1 FROM context_parents l JOIN down ON l.parent_id=down.id WHERE down.depth<8)
       SELECT n.id note_id,n.text,n.created,a.name author,p.id event_id,p.text event_text,p.content event_content,${START} starts
       FROM event_followups f JOIN posts p ON p.id=f.post_id JOIN posts n ON n.id=f.note_post_id JOIN communities c ON c.id=p.community_id JOIN actors a ON a.id=n.author_id
       WHERE ${visiblePosts(VISITOR, { archived: true }).sql} AND ${postState('live', 'n')} AND n.community_id=p.community_id
         AND EXISTS(SELECT 1 FROM record_contexts rc WHERE rc.record_kind='post' AND rc.record_id=p.id AND rc.context_id IN (SELECT id FROM down))
       ORDER BY n.created DESC LIMIT ?`, contextId, limit)
    const media = new Map(s.all<{ post_id: string; id: string; alt: string }>('SELECT post_id,id,alt FROM media WHERE post_id IN (SELECT value FROM json_each(?)) ORDER BY position DESC', JSON.stringify(rows.map(r => r.note_id))).map(m => [m.post_id, m]))
    return rows.map(r => {
      const m = media.get(r.note_id)
      return { id: r.note_id, text: r.text.slice(0, 400), created: r.created, author: r.author, event: { id: r.event_id, title: titleOf({ text: r.event_text, content: r.event_content }), startsAt: r.starts }, image: m ? { url: '/v1/media/' + m.id, alt: m.alt } : null }
    })
  }

  // ---- Asking Aksara in a thread --------------------------------------------------------------------

  /** Called after a person's post is saved. When the post mentions Aksara and asks about events, the node
   * answers once: a list, or a draft built from this thread only. Returns whether it answered. */
  respond(caller: string, postId: string) {
    const s = this.store
    return s.tx(() => {
      const p = s.get<Post>(`SELECT * FROM posts p WHERE p.id=? AND ${LIVE}`, postId)
      if (!p || p.author_id !== caller || s.actor(caller).kind !== 'human' || !s.membership(caller, p.community_id)) return false
      const intent = eventIntent(p.text, p.created)
      if (!intent || s.get('SELECT 1 FROM event_asks WHERE post_id=?', p.id)) return false
      if (s.get<{ n: number }>('SELECT count(*) n FROM event_asks a JOIN posts q ON q.id=a.post_id WHERE q.author_id=? AND a.created>?', caller, s.clock() - DAY)!.n >= ASKS_PER_DAY) return false
      if (intent.kind === 'list') {
        const from = Math.max(witInstant(intent.from), p.created), to = witInstant(addDays(intent.from, intent.days))
        // The answer is read by everyone in this thread, so it lists public events and events of this
        // thread's own community. The asker's other private communities stay out of it.
        const seen = visiblePosts(roomOf(p.community_id), { archived: true })
        const ids = s.all<{ id: string }>(`SELECT p.id FROM posts p JOIN communities c ON c.id=p.community_id WHERE ${EVENT} AND ${seen.sql} AND p.parent_id IS NULL
          AND ${END}>? AND ${START}<? AND NOT EXISTS(SELECT 1 FROM event_drafts d WHERE d.square_post_id=p.id) ORDER BY ${START},p.id LIMIT 8`, ...seen.args, from, to).map(r => r.id)
        s.run("INSERT INTO event_asks VALUES(?,?,'list',?,?,?)", p.id, p.root_id, JSON.stringify({ from: ymdText(intent.from), days: intent.days, label: intent.label }), JSON.stringify(ids), s.clock())
        return true
      }
      this.draftFrom(caller, p)
      s.run("INSERT INTO event_asks VALUES(?,?,'draft','{}','[]',?)", p.id, p.root_id, s.clock())
      return true
    })
  }
  /** Reads the thread up to the asking post and keeps any field its author already edited. */
  private draftFrom(caller: string, trigger: Post) {
    const s = this.store, root = s.get<Post>(`SELECT * FROM posts p WHERE p.id=? AND ${LIVE}`, trigger.root_id)
    if (!root || root.community_id !== trigger.community_id || contentOf(root.content).event) return
    const posts = s.all<Post>(`SELECT * FROM posts p WHERE p.root_id=? AND p.community_id=? AND ${LIVE} AND p.created<=? ORDER BY p.created,p.id LIMIT 300`, root.id, root.community_id, trigger.created)
    const read = readThread(posts.map(p => ({ id: p.id, text: p.text, title: contentOf(p.content).title, created: p.created })))
    const fields: Fields = { ...read, placeId: read.place.value ? this.placeMatch(read.place.value) : null }
    const prior = s.get<DraftRow>('SELECT * FROM event_drafts WHERE root_post_id=?', root.id), now = s.clock()
    if (!prior) {
      s.run("INSERT INTO event_drafts VALUES(?,?,?,?,?,'draft',1,NULL,NULL,?,?)", randomUUID(), root.id, root.community_id, caller, JSON.stringify(fields), now, now)
      return
    }
    if (prior.state === 'published') return
    const old = JSON.parse(prior.fields) as Fields, next = { ...fields }
    if (prior.state === 'draft') for (const k of ['title', 'date', 'start', 'end', 'place'] as const) if (old[k].state === 'edited') {
      next[k] = old[k]
      if (k === 'place') next.placeId = old.placeId
    }
    s.run("UPDATE event_drafts SET fields=?,state='draft',revision=revision+1,updated=?,requester_id=? WHERE id=?", JSON.stringify(next), now, caller, prior.id)
  }
  /** A known place whose name or alias is exactly what the thread wrote. */
  private placeMatch(name: string) {
    const want = name.trim().toLocaleLowerCase('id')
    const rows = this.store.all<{ id: string; title: string; aliases: string }>("SELECT id,title,aliases FROM contexts WHERE active=1 AND kind IN ('place','region') AND (lower(title)=? OR instr(lower(aliases),?)>0)", want, JSON.stringify(want).slice(1, -1))
    const hits = rows.filter(r => r.title.toLocaleLowerCase('id') === want || (JSON.parse(r.aliases) as string[]).some(a => a.toLocaleLowerCase('id') === want))
    return hits.length === 1 ? hits[0].id : null
  }

  // ---- What a thread shows -------------------------------------------------------------------------

  /** Aksara's event cards for one thread: list answers, the draft and the follow-up after the event. */
  thread(viewer: string | undefined, postId: string) {
    const s = this.store, seen = s.getPost(viewer, postId), root = seen.rootId === seen.id ? seen : s.getPost(viewer, seen.rootId)
    const asks = s.all<AskRow>('SELECT * FROM event_asks WHERE root_post_id=? ORDER BY created,post_id', root.id)
    // The fixed lines follow the thread's register (src/aksara/aksara-register.ts): casual talk, or a calm civic thread.
    const register = registerFor(s, { communityId: root.community_id, postId: root.id }).register, line = EVENT_LINES[register]
    const visible = (id: string) => { try { const p = s.getPost(viewer, id); return p.deleted ? null : p } catch { return null } }
    const lists = asks.filter(a => a.kind === 'list' && visible(a.post_id)).map(a => {
      const scope = JSON.parse(a.scope) as { label: string }, ids = JSON.parse(a.items) as string[]
      const seen = visiblePosts(readerOf(viewer))
      const rows = ids.length ? s.all<Post>(`SELECT p.* FROM posts p JOIN communities c ON c.id=p.community_id WHERE p.id IN (SELECT value FROM json_each(?)) AND ${seen.sql} ORDER BY ${START},p.id`, JSON.stringify(ids), ...seen.args) : []
      const items = this.items(rows, viewer)
      return { postId: a.post_id, kind: 'list' as const, created: a.created, text: listText(items.length, scope.label, register), items }
    })
    const row = s.get<DraftRow>('SELECT * FROM event_drafts WHERE root_post_id=?', root.id)
    const ask = asks.filter(a => a.kind === 'draft' && visible(a.post_id)).at(-1)
    const draft = ask && row && row.state !== 'dismissed' ? this.draftView(viewer, row, root.author.name, register) : null
    const drafted = ask && (draft || root.event) ? [{ postId: ask.post_id, kind: 'draft' as const, created: ask.created, text: draft ? draft.text : line.became, items: [] as EventItem[] }] : []
    const f = root.event ? s.get<{ state: string; asked: number; note_post_id: string | null }>('SELECT state,asked,note_post_id FROM event_followups WHERE post_id=?', root.id) : undefined
    const note = f?.note_post_id ? visible(f.note_post_id) : null
    const followup = f?.state === 'asked' ? {
      asked: f.asked, text: note ? line.noted(root.author.name) : line.followup(root.author.name),
      canNote: !!viewer && viewer === root.author.id && !note, note: note ? { id: note.id, text: note.text.slice(0, 280) } : null,
    } : null
    return { rootId: root.id, register, answers: [...lists, ...drafted].sort((a, b) => a.created - b.created), draft, followup }
  }
  private draftView(viewer: string | undefined, row: DraftRow, authorName: string, register: Register = registerFor(this.store, { communityId: row.community_id, postId: row.root_post_id }).register) {
    const s = this.store, f = JSON.parse(row.fields) as Fields
    const root = s.get<{ author_id: string }>('SELECT author_id FROM posts WHERE id=?', row.root_post_id)!
    const canEdit = !!viewer && viewer === root.author_id && s.actor(viewer).kind === 'human' && !!s.membership(viewer, row.community_id)
    const sources = [...new Set(Object.values(f).flatMap(v => v && typeof v === 'object' && v.source ? [v.source] : []))]
    const posts = new Map(s.all<{ id: string; text: string; name: string }>(`SELECT p.id,p.text,a.name FROM posts p JOIN actors a ON a.id=p.author_id WHERE p.id IN (SELECT value FROM json_each(?)) AND p.root_id=? AND ${LIVE}`, JSON.stringify(sources), row.root_post_id).map(p => [p.id, { id: p.id, author: p.name, excerpt: p.text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').slice(0, 140) }]))
    const field = <T>(x: DraftField<T>) => ({ value: x.value, state: x.state, source: x.source ? posts.get(x.source) ?? null : null })
    const place = f.placeId ? s.get<{ slug: string; title: string }>("SELECT slug,title FROM contexts WHERE id=? AND active=1", f.placeId) ?? null : null
    const community = s.community(row.community_id)
    const square = s.get("SELECT 1 FROM starter_spaces ss JOIN communities c ON c.id=ss.community_id WHERE ss.slug='square' AND c.visibility='public' AND COALESCE(c.archived,0)=0 AND c.id<>?", row.community_id)
    const open = (['title', 'date', 'start', 'place'] as const).filter(k => f[k].value === null)
    return {
      id: row.id, state: row.state, revision: row.revision, updated: row.updated,
      title: field(f.title), date: field(f.date), start: field(f.start), end: field(f.end), place: { ...field(f.place), link: place },
      canEdit, canShareSquare: community.visibility === 'public' && !!square, postId: row.post_id, squarePostId: row.square_post_id,
      text: draftText(row.state, open, authorName, register),
    }
  }

  // ---- The thread author's choices -----------------------------------------------------------------

  private own(actor: string, id: string, revision: unknown) {
    const s = this.store
    if (s.actor(actor).kind !== 'human') throw new Fault(403, 'Hanya orang yang menulis percakapan ini yang dapat menerbitkan acaranya')
    const row = s.get<DraftRow>('SELECT * FROM event_drafts WHERE id=?', id) ?? missing()
    const root = s.get<Post>(`SELECT * FROM posts p WHERE p.id=? AND ${LIVE}`, row.root_post_id) ?? missing()
    if (!s.canRead(actor, s.community(row.community_id))) missing()
    if (root.author_id !== actor) throw new Fault(403, 'Hanya orang yang menulis percakapan ini yang dapat menerbitkan acaranya')
    s.requireMember(actor, row.community_id)
    if (revision !== row.revision) throw new Fault(409, 'Draf acara berubah. Muat ulang dulu.')
    return { row, root, fields: JSON.parse(row.fields) as Fields }
  }
  edit(actor: string, id: string, b: Record<string, unknown>) {
    const s = this.store
    return s.tx(() => {
      const { row, root, fields } = this.own(actor, id, b.revision)
      if (row.state !== 'draft') throw new Fault(409, 'Draf ini sudah ditutup')
      for (const k of Object.keys(b)) if (!['revision', 'title', 'date', 'start', 'end', 'place', 'placeId'].includes(k)) throw new Fault(400, 'Isian acara tidak valid')
      const set = (k: 'title' | 'date' | 'start' | 'end' | 'place', value: string | null) => { fields[k] = { value, source: null, state: 'edited' } }
      if (b.title !== undefined) set('title', short(b.title, 120))
      if (b.date !== undefined) { const v = short(b.date, 10); if (v && !parseYmd(v)) throw new Fault(400, 'Tanggal tidak valid'); set('date', v) }
      for (const k of ['start', 'end'] as const) if (b[k] !== undefined) { const v = short(b[k], 5); if (v && !parseHm(v)) throw new Fault(400, 'Jam tidak valid'); set(k, v) }
      if (b.place !== undefined) { set('place', short(b.place, 200)); fields.placeId = fields.place.value ? this.placeMatch(fields.place.value) : null }
      if (b.placeId !== undefined) {
        if (b.placeId === null) fields.placeId = null
        else { const c = this.groups.context(String(b.placeId)); if (c.kind !== 'place' && c.kind !== 'region') throw new Fault(400, 'Pilih tempat'); fields.placeId = c.id; if (!fields.place.value) set('place', c.title) }
      }
      s.run('UPDATE event_drafts SET fields=?,revision=revision+1,updated=? WHERE id=?', JSON.stringify(fields), s.clock(), id)
      s.audit(actor, 'event.draft.edit', id)
      return this.draftView(actor, s.get<DraftRow>('SELECT * FROM event_drafts WHERE id=?', id)!, s.actor(root.author_id).name)
    })
  }
  dismiss(actor: string, id: string, revision: unknown) {
    const s = this.store
    return s.tx(() => {
      const { row } = this.own(actor, id, revision)
      if (row.state !== 'draft') throw new Fault(409, 'Draf ini sudah ditutup')
      s.run("UPDATE event_drafts SET state='dismissed',revision=revision+1,updated=? WHERE id=?", s.clock(), id)
      s.audit(actor, 'event.draft.dismiss', id)
      return { ok: true }
    })
  }
  /** The thread's author publishes the event under their own name in the community, and on request also
   * in Alun-Alun. Only from a public community; an agent never publishes. */
  publish(actor: string, id: string, b: Record<string, unknown>) {
    const s = this.store
    return s.tx(() => {
      const { row, root, fields } = this.own(actor, id, b.revision)
      if (row.state !== 'draft') throw new Fault(409, 'Draf ini sudah ditutup')
      if (b.square !== undefined && typeof b.square !== 'boolean') throw new Fault(400, 'Pilihan Alun-Alun tidak valid')
      const date = parseYmd(fields.date.value), start = parseHm(fields.start.value), end = parseHm(fields.end.value)
      if (!fields.title.value || !date || !start) throw new Fault(400, 'Isi nama acara, tanggal dan jam mulai dulu')
      const startsAt = witInstant(date, start)
      let endsAt = end ? witInstant(date, end) : undefined
      if (endsAt !== undefined && endsAt <= startsAt) endsAt += DAY
      const community = s.community(row.community_id)
      let square: Community | undefined
      if (b.square === true) {
        if (community.visibility !== 'public') throw new Fault(403, 'Acara dari komunitas privat tidak dapat dibagikan ke Alun-Alun')
        const sq = s.get<{ community_id: string }>("SELECT ss.community_id FROM starter_spaces ss JOIN communities c ON c.id=ss.community_id WHERE ss.slug='square' AND c.visibility='public' AND COALESCE(c.archived,0)=0")
        if (!sq) throw new Fault(409, 'Alun-Alun belum ada di node ini')
        square = s.community(sq.community_id)
        if (square.id === community.id) square = undefined
      }
      const place = fields.placeId && community.visibility === 'public' ? [fields.placeId] : []
      const event = { startsAt, ...(endsAt !== undefined ? { endsAt } : {}), location: fields.place.value ?? '' }
      const post = this.forum.create(actor, { communityId: community.id, text: `Rencana acara ini dibuat di [percakapan ini](/square/${root.id}).`, content: { title: fields.title.value, format: 'markdown', event }, contextIds: place }, this.groups)
      let copy: { id: string } | undefined
      if (square) {
        if (!s.membership(actor, square.id)) s.join(actor, square.id)
        copy = this.forum.create(actor, { communityId: square.id, text: `Acara dari komunitas ${community.title}. [Lihat acara di komunitasnya](/square/${post.id}).`, content: { title: fields.title.value, format: 'markdown', event }, contextIds: place }, this.groups)
      }
      s.run("UPDATE event_drafts SET state='published',post_id=?,square_post_id=?,revision=revision+1,updated=? WHERE id=?", post.id, copy?.id ?? null, s.clock(), id)
      s.audit(actor, 'event.publish', post.id)
      return { postId: post.id, squarePostId: copy?.id ?? null }
    })
  }

  // ---- Calendar file --------------------------------------------------------------------------------

  ics(viewer: string | undefined, postId: string) {
    const s = this.store, p = s.getPost(viewer, postId), event = p.event
    if (!event || p.deleted) throw new Fault(404, 'Not found')
    const raw = s.get<Post>('SELECT * FROM posts WHERE id=?', p.id)!
    const host = new URL(s.base).hostname, stamp = utc(raw.updated ?? raw.created)
    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ETNOS//Acara//ID', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VEVENT', 'UID:' + p.id + '@' + host, 'DTSTAMP:' + stamp, 'DTSTART:' + utc(event.startsAt),
      ...(event.endsAt ? ['DTEND:' + utc(event.endsAt)] : []),
      'SUMMARY:' + icsText(titleOf(raw)),
      ...(event.location ? ['LOCATION:' + icsText(event.location)] : []),
      ...(p.text.trim() ? ['DESCRIPTION:' + icsText(p.text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').slice(0, 1000))] : []),
      'URL:' + s.base + '/square/' + p.id,
      'END:VEVENT', 'END:VCALENDAR',
    ]
    return lines.map(fold).join('\r\n') + '\r\n'
  }

  // ---- Alarm work: reminders and the follow-up ------------------------------------------------------

  /** The next time the alarm has event work: a reminder window opening or an event ending. */
  nextWake(): number | undefined {
    const s = this.store, now = s.clock()
    const remind = s.get<{ t: number | null }>(`SELECT MIN(${START}) t FROM posts p WHERE ${EVENT} AND ${START}>? AND ${LIVE}
      AND EXISTS(SELECT 1 FROM event_responses r WHERE r.post_id=p.id AND r.response='going' AND NOT EXISTS(SELECT 1 FROM event_reminders e WHERE e.post_id=r.post_id AND e.actor_id=r.actor_id))`, now)?.t
    const after = s.get<{ t: number | null }>(`SELECT MIN(${END}) t FROM posts p WHERE ${EVENT} AND ${START}>? AND p.parent_id IS NULL AND ${LIVE}
      AND ${END}>? AND NOT EXISTS(SELECT 1 FROM event_followups f WHERE f.post_id=p.id) AND NOT EXISTS(SELECT 1 FROM event_drafts d WHERE d.square_post_id=p.id)`, now - FOLLOWUP_WINDOW - 30 * DAY, now - FOLLOWUP_WINDOW)?.t
    const times = [remind != null ? remind - REMIND_BEFORE : null, after ?? null].filter((t): t is number => t !== null)
    return times.length ? Math.max(now, Math.min(...times)) : undefined
  }
  /** Queues reminders that are due and asks for notes after events that ended. Each row is written before
   * anything is queued, so nothing is sent twice. Visibility is checked here and again when sending. */
  tick() {
    const s = this.store, now = s.clock()
    return s.tx(() => {
      let reminders = 0, followups = 0
      const due = s.all<{ post_id: string; actor_id: string; community_id: string }>(`SELECT r.post_id,r.actor_id,p.community_id FROM posts p JOIN event_responses r ON r.post_id=p.id
        WHERE ${EVENT} AND ${START}>? AND ${START}<=? AND ${LIVE} AND r.response='going'
        AND NOT EXISTS(SELECT 1 FROM event_reminders e WHERE e.post_id=r.post_id AND e.actor_id=r.actor_id) LIMIT 500`, now, now + REMIND_BEFORE)
      for (const r of due) {
        s.run('INSERT INTO event_reminders VALUES(?,?,?)', r.post_id, r.actor_id, now)
        if (s.actor(r.actor_id).kind !== 'human' || !s.canRead(r.actor_id, s.community(r.community_id))) continue
        s.run("INSERT OR IGNORE INTO push_outbox(actor_id,kind,target,created) SELECT ?,'event',?,? WHERE EXISTS(SELECT 1 FROM push_subscriptions WHERE actor_id=?)", r.actor_id, r.post_id, now, r.actor_id)
        reminders++
      }
      const ended = s.all<Post>(`SELECT p.* FROM posts p WHERE ${EVENT} AND ${START}>? AND p.parent_id IS NULL AND ${LIVE} AND ${END}<=? AND ${END}>?
        AND NOT EXISTS(SELECT 1 FROM event_followups f WHERE f.post_id=p.id) AND NOT EXISTS(SELECT 1 FROM event_drafts d WHERE d.square_post_id=p.id) LIMIT 100`, now - FOLLOWUP_WINDOW - 30 * DAY, now, now - FOLLOWUP_WINDOW)
      for (const p of ended) {
        const ok = s.actor(p.author_id).kind === 'human' && s.canRead(p.author_id, s.community(p.community_id)) && !p.locked
        s.run('INSERT INTO event_followups(post_id,state,asked) VALUES(?,?,?)', p.id, ok ? 'asked' : 'skipped', now)
        if (!ok) continue
        s.run("INSERT OR IGNORE INTO push_outbox(actor_id,kind,target,created) SELECT ?,'event-note',?,? WHERE EXISTS(SELECT 1 FROM push_subscriptions WHERE actor_id=?)", p.author_id, p.id, now, p.author_id)
        followups++
      }
      return { reminders, followups }
    })
  }
}

/** Aksara's fixed lines for Acara, one set per register. The casual set keeps the texting voice with a light,
 * friendly tease; the calm set is plain and factual. */
export const EVENT_LINES = {
  santai: {
    none: (when: string) => `Sa su cek, belum ada acara${when} yang tercatat. Sepi e. Kalau tong ada rencana, tulis di sini lalu minta sa bikin drafnya.`,
    some: (n: number, when: string) => `Sa su cek acara${when || ' yang akan datang'}. Ada ${n} yang ko bisa lihat di bawah.`,
    intro: (author: string) => `Sa su siapkan draf acara dari percakapan ini. ${author} yang periksa dan terbitkan.`,
    ask: (said: string, asks: string) => `${said} belum jelas. Kam bisa balas di sini, ${asks}?`,
    published: 'Acara ini su terbit. Jangan lupa datang e.',
    became: 'Percakapan ini su jadi acara. Tekan Ikut kalau ko mau datang.',
    followup: (author: string) => `Acaranya su selesai. ${author}, ko bisa kirim satu foto atau catatan pendek di sini? Balasan pertama dari ko jadi catatan acara.`,
    noted: (author: string) => `Terima kasih, ${author}. Balasan ini sa simpan sebagai catatan acara.`,
  },
  tenang: {
    none: (when: string) => `Belum ada acara${when} yang tercatat. Rencana acara dapat ditulis di sini, lalu Aksara dapat diminta menyiapkan drafnya.`,
    some: (n: number, when: string) => `Ada ${n} acara${when || ' yang akan datang'} yang tercatat. Daftarnya ada di bawah.`,
    intro: (author: string) => `Draf acara sudah disiapkan dari percakapan ini. ${author} yang memeriksa dan menerbitkannya.`,
    ask: (said: string, asks: string) => `${said} belum jelas. Silakan balas di sini, ${asks}?`,
    published: 'Acara ini sudah terbit.',
    became: 'Percakapan ini sudah menjadi acara. Tekan Ikut untuk hadir.',
    followup: (author: string) => `Acara ini sudah selesai. ${author} dapat mengirim satu foto atau catatan pendek di sini. Balasan pertama dari penulis menjadi catatan acara.`,
    noted: (author: string) => `Terima kasih, ${author}. Balasan ini disimpan sebagai catatan acara.`,
  },
} satisfies Record<Register, unknown>

function listText(n: number, label: string, register: Register = 'santai') {
  const when = label ? ' ' + label : ''
  return n ? EVENT_LINES[register].some(n, when) : EVENT_LINES[register].none(when)
}
const FIELD_NAMES: Record<string, [string, string]> = { title: ['nama acara', 'acaranya apa'], date: ['tanggal', 'hari apa'], start: ['jam mulai', 'jam berapa'], place: ['tempat', 'di mana'] }
function draftText(state: string, open: string[], author: string, register: Register = 'santai') {
  const line = EVENT_LINES[register]
  if (state === 'published') return line.published
  const intro = line.intro(author)
  if (!open.length) return intro
  const names = open.map(k => FIELD_NAMES[k][0]), asks = open.map(k => FIELD_NAMES[k][1])
  const join = (x: string[]) => x.length > 1 ? x.slice(0, -1).join(', ') + ' dan ' + x.at(-1) : x[0]
  const said = join(names)
  return `${intro} ${line.ask(said.charAt(0).toUpperCase() + said.slice(1), join(asks))}`
}
/** RFC 5545 date-time in UTC. */
function utc(ms: number) { return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z') }
/** RFC 5545 TEXT: backslash, semicolon, comma and newlines are escaped. */
export function icsText(v: string) { return v.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n') }
/** Lines longer than 75 octets are folded with CRLF and a space, never inside a UTF-8 character. */
export function fold(line: string) {
  const out: string[] = []
  let current = '', size = 0
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length
    if (size + n > (out.length ? 74 : 75)) { out.push(current); current = ''; size = 0 }
    current += ch; size += n
  }
  out.push(current)
  return out.join('\r\n ')
}
export { ymdText, hmText, type Ymd }
