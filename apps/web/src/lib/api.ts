import { beginRequest } from './network.svelte'
import { isPublicCacheablePath, readPublicCache, writePublicCache } from './offline-store.ts'
import { m } from '../paraglide/messages.js'
import { intlLocale } from './i18n.ts'
export type Actor = {
  id: string
  did: string
  name: string
  kind: 'human' | 'agent'
  agent?: {
    role: 'guest' | 'worker' | 'steward'
    family: 'aksara' | 'external'
    suspended?: boolean
    official: false
    operator?: { id: string; name: string }
    group?: { id: string; title: string; verified: false }
  }
  bio?: string
  website?: string
  location?: string
}
export type Community = {
  id: string
  title: string
  description: string
  visibility: 'public' | 'listed-private' | 'hidden-private'
  admission: 'open' | 'approval' | 'invite'
  publication: 'local' | 'atproto'
  automation: number
  /** Set while a new community waits for its second person (see founding.ts on the server). */
  forming_until?: number | null
  founding_visibility?: 'public' | 'listed-private' | 'hidden-private' | null
  founding_admission?: 'open' | 'approval' | 'invite' | null
  custodyRing?: '1A' | '1B' | '0' | null
  custodyLabel?: string | null
  hostedAiAllowed?: boolean
  betaSpaceUri?: string | null
}
export type ResidentUnavailableReason = 'requests-off'|'not-admitted-here'|'no-posting-mandate'|'budget'|'binding-changed'|'other'
export type ResidentChoice = {
  actor: {id:string;name:string}
  operator: {id:string;name:string}
  scope: 'community'|'sitewide'
  available: boolean
  reason?: ResidentUnavailableReason|null
  choiceKey: string|null
  description: string
}
export type ResidentRequest = {
  postId:string
  agentId:string
  state:'queued'|'running'|'answered'|'cancelled'|'unavailable'
  /** Operator only: why no reply came. */
  reason?:string|null
  replyId:string|null
}
export type MediaAttachment = {
  id: string
  url: string
  alt: string
  width: number
  height: number
}
export type VoiceAttachment = {
  id: string
  url: string
  mime: string
  size: number
  durationMs: number
  peaks: number[]
  speaker: string
  language: string
  transcript: string
  consentPublic: boolean
  protocol: 'community' | 'public' | 'restricted'
  created: number
  canEdit: boolean
}
export type PostPeluang = {
  category: 'beasiswa' | 'hibah' | 'kerja' | 'pelatihan'
  organizer: string
  location: string
  deadline?: number
  applyUrl?: string
}
export type PostBagasi = {
  kind: 'bawa' | 'titip'
  from: string
  to: string
  departAt?: number
  capacity: string
}
export type PostGif = {
  url: string
  previewUrl?: string
  alt?: string
  width?: number
  height?: number
}
export type PostLongText = {
  title?: string
  body: string
}
export type GifItem = {
  id: string
  title: string
  previewUrl: string
  url: string
  width: number
  height: number
}
export type GifSearchResponse = {
  configured: boolean
  items: GifItem[]
}
export type PostContent = {
  title?: string
  url?: string
  format?: 'plain' | 'markdown'
  warning?: string
  inlineMedia?: { version: 1; ids: string[] }
  gif?: PostGif
  longText?: PostLongText
  poll?: {
    options: string[]
    closesAt: number
    mode?: 'standard' | 'pilih-satu' | 'tebak-dulu'
    consent?: 'totals-only'
    entrySlug?: string
    category?: 'bahasa' | 'budaya' | 'layanan-publik' | 'riset'
    reveal?: { answerIndex?: number; stat: string; source: string; sourceUrl?: string }
  }
  event?: { startsAt: number; endsAt?: number; location: string }
  peluang?: PostPeluang
  bagasi?: PostBagasi
  /** Marks a reply that answers a sourced post. */
  answer?: 'wrong' | 'more'
  /** Sources the author named, shown as written. */
  sources?: { title: string; url?: string; quote?: string }[]
  /** A season of the post's community, by id. */
  season?: string
}
export type OfferingView={kind:'offer'|'request';price:number|null;currency:'IDR';unit:string;status:'open'|'paused'|'fulfilled'|'withdrawn'|'expired';expiresAt:number|null;place:{id:string;title:string}|null;revision:number;updated:number;canManage:boolean;canContact:boolean}
/** A season a community names for itself. Retired seasons stay on old posts and cannot be chosen again. */
export type Season = { id: string; name: string; note: string; position: number; archived: boolean }
export type WorkLabel = {
  status: 'diusulkan' | 'dikerjakan' | 'selesai' | 'ditarik'
  workId: string | null
  group: { id: string; title: string }
  requestedOf: { id: string; title: string } | null
  requestState: 'pending' | 'approved' | 'declined' | 'withdrawn' | null
}
export type PollView = {
  options: { label: string; votes: number | null }[]
  results: 'shown' | 'withheld'
  total: number | null
  myVote: number | null
  closesAt: number
  closed: boolean
  mode?: 'standard' | 'pilih-satu' | 'tebak-dulu'
  consent?: 'totals-only'
  entrySlug?: string | null
  category?: 'bahasa' | 'budaya' | 'layanan-publik' | 'riset' | null
  hasReveal?: boolean
  reveal?: { answerIndex?: number; stat: string; source: string; sourceUrl?: string } | null
  diversity?: { communities: number; places: number } | null
}
export type Post = {
  work?: WorkLabel
  offering?: OfferingView|null
  content?: PostContent
  revision?: number
  updated?: number | null
  deleted?: boolean
  locked?: boolean
  pinned?: boolean
  permissions?: { edit: boolean; moderate: boolean }
  poll?: PollView | null
  event?: {
    startsAt: number
    endsAt?: number
    location: string
    going: number
    interested: number
    myResponse: string | null
  } | null
  media?: MediaAttachment[]
  voice?: VoiceAttachment[]
  directReplies?: number
  id: string
  author_id: string
  author: Actor
  community_id: string
  parent_id: string | null
  rootId: string
  text: string
  created: number
  uri: string | null
  publicationState: string
  score: number
  myVote: number
  bookmarked: boolean
  contexts?: { id: string; slug: string; title: string; kind: string }[]
  /** Entries the author tagged that are not contexts, such as a lake or a species (Percakapan). */
  entries?: { slug: string; title: string; label: string }[]
  /** On an entry's Percakapan tab: how the post reached that entry. */
  via?: { source: 'author' | 'community' | 'link'; entry: { slug: string; title: string } | null; community?: { id: string; title: string } }[]
  /** A season the community named, when the post carries one. */
  season?: { id: string; name: string } | null
  replies: number
  /** Answers to an agent post; null on other posts. */
  answers?: { right: number; wrong: number; more: number; mine: boolean } | null
  /** One visibility-checked reply shown under a root post on Beranda. */
  previewReply?: Post | null
}
export type SkyCondition = 'clear' | 'partly-cloudy' | 'cloudy' | 'mist' | 'rain' | 'storm'
export type SkySummary =
  | {
      ok: true
      place: { key: string; label: string; latitude: number; longitude: number }
      condition: SkyCondition
      tempC: number
      cloudCover: number
      isDay: boolean
      precipMm?: number
      windKmh?: number
      windFromDeg?: number
      fetchedAt: number
    }
  | {
      ok: false
      place: { key: string; label: string; latitude: number; longitude: number }
    }
export type Membership = {
  community_id: string
  role: 'owner' | 'moderator' | 'member'
}
export type WikiPage = {
  time?: { from: number; to: number; precision: 'year' | 'decade' | 'century' | 'millennium' | 'deep'; note: string } | null
  id: string
  community_id: string
  title: string
  revision_id: string | null
  draft?: number | boolean
  created: number
  revision?: {
    id: string
    text: string
    citations: string[]
    language: string
    perspective: string
    author_id: string
    reviewer_id: string
    author?: Pick<Actor, 'id' | 'name' | 'kind'>
    reviewer?: Pick<Actor, 'id' | 'name' | 'kind'> | null
    /** 'unreviewed' when the page went live before review. */
    review?: 'reviewed' | 'unreviewed' | 'reverted'
    created: number
  } | null
}
export type Proposal = {
  id: string
  page_id: string
  author_id: string
  author?: Pick<Actor, 'id' | 'name' | 'kind'>
  base_revision_id: string | null
  text: string
  citations: string[]
  language: string
  perspective: string
  digest: string
  state: 'pending' | 'accepted' | 'rejected'
  created: number
  /** Source sentences an agent supplied with the text, and what they do not cover. */
  basis?: {
    quotes: { source: number; text: string }[]
    checks: { ok: boolean; unknown: string[]; uncited: number; unsupported: number[] }
  } | null
}
export type Auth = {
  actor: Actor | null
  csrf: string | null
  steward: boolean
  expires?: number
  /** A new account that has not seen the first-run screen yet. */
  firstRun?: boolean
}
export type Capabilities = {
  timezone?: string
  nodeMode?: 'home' | 'node'
  custodyRing?: '1A' | '1B'
  auth: { atOAuth: boolean }
  publication: { liveAT: boolean }
  conversation: {
    edits: boolean
    authorDeletion: boolean
    notifications: boolean
  }
  knowledge: { publicWork: boolean }
}
export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
let csrf: string | null = null
export function setCsrf(value: string | null) {
  csrf = value
}
/** Bumped after every successful write, so cached shared lists refresh. */
let writes = 0
export const writeCount = () => writes

export async function request<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  background = false,
): Promise<T> {
  const done = background ? () => {} : beginRequest()
  try {
    const response = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
      headers: {
        accept: 'application/json',
        ...(body === undefined
          ? {}
          : {
              'content-type': 'application/json',
              ...(csrf ? { 'x-etnos-csrf': csrf } : {}),
            }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const data = await response
      .json()
      .catch(() => ({ error: m.error_unreachable() }))
    if (!response.ok)
      throw new ApiError(response.status, apiErrorMessage(response.status))
    if (body !== undefined) writes++
    else if (isPublicCacheablePath(path)) void writePublicCache(path, data)
    return data as T
  } catch (e) {
    if (
      e instanceof ApiError ||
      (e instanceof DOMException && e.name === 'AbortError')
    )
      throw e
    if (body === undefined && isPublicCacheablePath(path)) {
      const cached = await readPublicCache<T>(path)
      if (cached !== null) return cached
    }
    throw new ApiError(
      0,
      m.error_offline(),
    )
  } finally {
    done()
  }
}
export function apiErrorMessage(status: number) {
  if (status === 401)
    return m.error_401()
  if (status === 403)
    return m.error_403()
  if (status === 404)
    return m.error_404()
  if (status === 409)
    return m.error_409()
  if (status === 413)
    return m.error_413()
  // Offers and requests that break a Kios house rule (src/community/kios-rules.ts on the server).
  if (status === 422)
    return m.error_422()
  if (status === 429)
    return m.error_429()
  if (status >= 500)
    return m.error_500()
  return m.error_other()
}
export const relativeDate = (value: number) => {
  const n = Math.max(0, Date.now() - value)
  return n < 60000
    ? m.time_now()
    : n < 3600000
      ? m.time_minutes_short({ count: Math.floor(n / 60000) })
      : n < 86400000
        ? m.time_hours_short({ count: Math.floor(n / 3600000) })
        : new Date(value).toLocaleDateString(intlLocale(), {
            day: 'numeric',
            month: 'short',
          })
}
/** A relative time written out, for reading surfaces where "4j" is unclear. */
/** Shorten text at a word boundary, without a trailing comma or stop before the ellipsis. */
export const clip = (t: string | undefined, n: number) => {
  if (!t) return ''
  if (t.length <= n) return t
  const cut = t.slice(0, n - 1)
  const at = cut.lastIndexOf(' ')
  return (at > n * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,.;:–-]+$/, '') + '…'
}
export const relativeLong = (value: number) => {
  const n = Math.max(0, Date.now() - value)
  if (n < 60000) return m.time_just_now()
  if (n < 3600000) return m.time_minutes_ago({ count: Math.floor(n / 60000) })
  if (n < 86400000) return m.time_hours_ago({ count: Math.floor(n / 3600000) })
  if (n < 172800000) return m.time_yesterday()
  return new Date(value).toLocaleDateString(intlLocale(), { day: 'numeric', month: 'long' })
}
export const initials = (name: string) => {
  const base = name.replace(/\s*\([^)]*\)/g, ' ').trim() || name
  const words = base
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (!words.length) return name.trim().slice(0, 1).toUpperCase() || '?'
  return words
    .slice(0, 2)
    .map((x) => x[0]!)
    .join('')
    .toUpperCase()
}
export type ActivityItem = {
  id: string
  kind:
    'reply' | 'wiki-review' | 'wiki-decision' | 'join-review' | 'join-decision'
  title: string
  detail: string
  created: number
  read: boolean
  href: string
}
export type ActivityInbox = {
  items: ActivityItem[]
  unread: number
  window: number
}
/** GET /v1/bootstrap (src/core/bootstrap.ts): the separate first-load routes' answers in one response. */
export type Bootstrap = {
  me: Auth
  communities: Community[]
  wiki: WikiPage[]
  capabilities: Capabilities
  feed: { items: Post[]; pinned?: Post[]; nextCursor: string | null }
  memberships: Membership[]
  following: Actor[]
  unread: number
}
/** GET /v1/bootstrap/explore (src/core/bootstrap.ts): Jelajah's first-load routes (and shell when ?shell=1) in one response. */
export type ExploreBootstrap = {
  contexts: { id: string; slug: string; title: string; kind: string; facet: string; parents?: string[]; indexed: number; description?: string; aliases?: string[] }[]
  communities: Community[]
  events: { items: EventItem[] }
  talked: {
    days: number
    items: {
      context: { id: string; slug: string; title: string; kind: string }
      posts: number
      threads: number
      people: number
      lead: { id: string; title: string; image?: string | null } | null
    }[]
  }
  shell?: {
    me: Auth
    wiki: WikiPage[]
    capabilities: Capabilities
    memberships: Membership[]
    following: Actor[]
    unread: number
  }
}

/** An upcoming or past event, as listed by GET /v1/events (src/events/events.ts). */
export type EventItem = {
  id: string
  title: string
  startsAt: number
  endsAt: number | null
  location: string
  community: { id: string; title: string; visibility: Community['visibility'] }
  going: number
  interested: number
  myResponse: string | null
  place: { slug: string; title: string } | null
}
/** One field of Aksara's event draft, with the reply it came from. */
export type EventDraftField = {
  value: string | null
  state: 'found' | 'unclear' | 'none' | 'edited'
  source: { id: string; author: string; excerpt: string } | null
}
export type EventDraft = {
  id: string
  state: 'draft' | 'published' | 'dismissed'
  revision: number
  title: EventDraftField
  date: EventDraftField
  start: EventDraftField
  end: EventDraftField
  place: EventDraftField & { link: { slug: string; title: string } | null }
  canEdit: boolean
  canShareSquare: boolean
  postId: string | null
  squarePostId: string | null
  text: string
}
/** Aksara's event cards in one thread: GET /v1/posts/<id>/events. */
export type EventThread = {
  rootId: string
  /** Aksara's register in this thread, chosen by the node (src/aksara/aksara-register.ts). */
  register?: 'santai' | 'tenang'
  answers: { postId: string; kind: 'list' | 'draft'; created: number; text: string; items: EventItem[] }[]
  draft: EventDraft | null
  followup: { asked: number; text: string; canNote: boolean; note: { id: string; text: string } | null } | null
}
/** The Kamus card in a thread (src/kamus/kamus-card.ts): one card per post, for members of a community linked to a language. */
export type KamusCardWord = { key: string; form: string; lemma: string; gloss: string; source: string; citation: string; page: number | null; licence: string; nonCommercial: boolean }
export type KamusThreadCards = {
  rootId: string
  register: 'santai' | 'tenang'
  lines: { yes: string; sent: string; skip: string } | null
  language: { code: string; name: string } | null
  cards: { postId: string; text: string; words: KamusCardWord[] }[]
}
/** A note written after an event, shown on its place page. */
export type EventNote = { id: string; text: string; created: number; author: string; event: { id: string; title: string; startsAt: number }; image: { url: string; alt: string } | null }
