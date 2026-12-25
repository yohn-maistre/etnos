/**
 * Situs (the internal note "one page system" §8): a lembaga's own website, built only from what the lembaga
 * already shows in public. A Situs is a `situs.yaml` draft (template, theme, navigation, typed blocks) plus
 * published versions. Publishing copies what the blocks point at into a snapshot, so a page view never asks a
 * PDS or anything private; the page is rendered from that snapshot (src/situs/situs-render.ts).
 *
 * Boundaries, each tested in test/situs.test.ts:
 * - Only a public lembaga has a Situs, and only its stewards edit it. Only the node operator switches `situs_aktif`;
 *   without it a steward can draft and preview but not publish. Payment for a Situs happens outside ETNOS.
 * - Content comes from public communities of the lembaga only (never listed-private or hidden-private), from posts
 *   by its active members that are not hidden, deleted, content-warned or offers. This is checked when the draft
 *   is saved, when it is published and again on every page view: anything that is no longer public, or a post
 *   whose text changed since publishing, drops out of the page until the next publish.
 * - The address name follows the handle rules of the identity host and its reserved list (one shared list), so
 *   `<name>.etnos.space` can serve the Situs once the owner switches the subdomains on (src/situs/situs-dispatch.ts).
 */
import { Fault, type EtnosCore } from '../core/core.ts'
import { visiblePosts, VISITOR } from '../posts/visibility.ts'
import type { Groups } from '../community/groups.ts'
import type { Lembaga, Contact } from '../community/lembaga.ts'
import type { Kios } from '../community/kios.ts'
import { contentOf } from '../posts/post-content.ts'
import { check } from '../core/schema-check.ts'
import { stringify } from '../core/yaml.ts'
import { checkHandle } from '../../packages/pds/src/host/handles.ts'
import situsSchema from '../../schemas/situs.schema.json' with { type: 'json' }
import lembagaSchema from '../../schemas/lembaga.schema.json' with { type: 'json' }
import {
  BLOCK_LABELS,
  BLOCK_TYPES,
  DEFAULT_BLOCKS_BY_TEMPLATE,
  FONTS,
  PALETTE,
  TEMPLATES,
  TEMPLATE_FAMILIES,
  familyForJenis,
  recommendedTemplateFor,
  type BlockType,
  type FontId,
  type TemplateFamily,
  type TemplateId,
} from './situs-theme.ts'
import { resolveWilayah } from './situs-maps.ts'
import { paidSafe } from '../knowledge/licence.ts'
import { checkCustomHostname, type CfCustomHostname, type CfSaasClient, type CustomDomainStatus } from './situs-domains.ts'

export type SitusLinkItem = { label: string; url: string; note?: string; primary?: boolean }
export type SitusSubpage = 'karya' | 'pustaka' | 'kontak'
export type SitusBlock =
  | { id: string; type: 'hero'; title?: string; text?: string; image?: 'cover' | 'logo' | 'none' }
  | { id: string; type: 'wilayah' | 'tentang' | 'publikasi' | 'komunitas' | 'kios' | 'kontak'; title?: string }
  | { id: string; type: 'kegiatan'; title?: string; limit?: number }
  | { id: string; type: 'acara'; title?: string; limit?: number }
  | { id: string; type: 'galeri'; title?: string; images: string[] }
  | { id: string; type: 'tautan'; title?: string; items: SitusLinkItem[] }
export type SitusConfig = {
  version: 1
  name?: string
  shortName?: string
  bilingual?: boolean
  pages?: SitusSubpage[]
  template: TemplateId
  theme: { primary: string; accent?: string; fonts?: FontId }
  navigation?: { block: string; label: string }[]
  blocks: SitusBlock[]
}
export type ImageRef = { ref: string; url?: string; alt?: string }
export type LembagaFile = {
  version: 1
  id?: string
  name: string
  kind: 'institution' | 'collective'
  jenis?: string | null
  description?: string
  about?: string
  logo?: ImageRef | null
  cover?: ImageRef | null
  places?: string[]
  languages?: string[]
  contacts?: { email?: string[]; whatsapp?: string; phone?: string[]; links?: { label: string; url: string }[]; other?: { label: string; value: string }[] }
  recognition?: { by: string; source: string }[]
  communities?: string[] | null
}

export type SnapshotEvent = {
  id: string
  revision: number
  title: string
  startsAt: number
  endsAt: number | null
  location: string
  community: { id: string; title: string }
}
export type SnapshotKamusHero = {
  communityId: string
  words: { lemma: string; gloss: string }[]
  alphabet: string[]
  total: number
}

/** What a page shows, copied at publish time. Every list is filtered again when the page is viewed. */
export type Snapshot = {
  lembaga: {
    id: string
    title: string
    kind: string
    jenis: string | null
    jenisSlug?: string | null
    description: string
    about: string
    logo: boolean
    cover: Picture | null
    places: { slug: string; title: string }[]
    languages: { slug: string; title: string }[]
    contacts: Contact[]
    recognition?: { by: string; source: string }[]
    website: string
    whatsapp: string
  }
  posts: { id: string; revision: number; title: string; excerpt: string; created: number; community: { id: string; title: string }; image: Picture | null }[]
  events?: SnapshotEvent[]
  gallery: Picture[]
  communities: { id: string; title: string; description: string }[]
  entry: { slug: string; title: string } | null
  pages: { id: string; title: string }[]
  books?: SnapshotBook[]
  kamusHero?: SnapshotKamusHero | null
  kios: { whatsapp: string; items: { id: string; title: string; price: number | null; unit: string; place: string | null }[] } | null
}
export type SnapshotBook = { kind: 'kamus' | 'cerita'; communityId: string; title: string; subtitle: string }
export type Picture = { id: string; alt: string; width: number; height: number }
export type SitusPage = { name: string; config: SitusConfig; snapshot: Snapshot; version: number | null; published: number | null; draft: boolean }

type Row = { group_id: string; name: string; draft: string; active: number; activated_by: string | null; activated: number | null; published: number | null; updated: number; updated_by: string }
type VersionRow = { group_id: string; version: number; name: string; situs: string; lembaga: string; snapshot: string; created: number; created_by: string }
type DomainRow = { group_id: string; hostname: string; cf_id: string | null; status: CustomDomainStatus; ssl_status: string; txt_name: string; txt_value: string; error: string; created: number; updated: number; updated_by: string }
export type CustomDomainView = { hostname: string; status: CustomDomainStatus; sslStatus: string; txtName: string; txtValue: string; error: string; cnameTarget: string; updated: number }
export type SitusReadinessItem = { key: 'logo' | 'about' | 'contacts' | 'photos' | 'event' | 'place' | 'shortName'; done: boolean; have?: number; need?: number }
export type SitusReadiness = { done: number; total: number; ready: boolean; items: SitusReadinessItem[] }
type EntryTitle = (slug: string) => string | null

const MAX_VERSIONS_LISTED = 20
/** The name space of Situs addresses; also the AT handle domain of the identity host. */
export const SITUS_ZONE = 'etnos.space'
export type SitusOptions = {
  /** Check whether the identity host already holds `<label>.<zone>` (true = taken, false = free, null = host unreachable). */
  handleTaken?: (label: string) => Promise<boolean | null>
  /** Cloudflare for SaaS Custom Hostnames adapter (configured when ETNOS_CF_ZONE_ID + ETNOS_CF_CUSTOM_HOSTNAMES_TOKEN are set). */
  saas?: CfSaasClient
  /** DNS CNAME target shown to stewards connecting a custom domain (default situs.<zone>). */
  cnameTarget?: string
  zone?: string
}
const GENERIC_ORG_WORDS = new Set([
  'yayasan', 'lembaga', 'perkumpulan', 'komunitas', 'paguyuban', 'organisasi',
  'dewan', 'dinas', 'kantor', 'badan', 'balai', 'museum', 'sanggar', 'rumah',
  'gereja', 'jemaat', 'paroki', 'sekolah', 'universitas', 'institut', 'festival',
  'kabupaten', 'kota', 'provinsi', 'distrik', 'kampung',
])
const missing = (): never => {
  throw new Fault(404, 'Not found')
}
const plain = (md: string) =>
  md.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#*_>`~]/g, '').replace(/\s+/g, ' ').trim()
const clip = (t: string, n: number) => (t.length > n ? t.slice(0, n - 20).replace(/\s+\S*$/, '') + '…' : t)
const wordsOf = (title: string) =>
  title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]+/g) ?? []
function fitWords(words: string[], max = 20): string {
  let out = ''
  for (const w of words) {
    const next = out ? `${out}-${w}` : w
    if (next.length <= max) out = next
    else break
  }
  return out || (words[0] ?? '').slice(0, max)
}
/** The suggested address name for a lembaga title: lowercase words joined by hyphens, cut at word boundaries within 20 characters. */
export const suggestName = (title: string) => fitWords(wordsOf(title), 20)
/** Up to 4 clean short-name candidates for a lembaga title (word-boundary prefix, prefix-trimmed name, key word, acronym + place). */
export function suggestNames(title: string, zone = SITUS_ZONE): string[] {
  const words = wordsOf(title)
  if (!words.length) return []
  const out: string[] = []
  const push = (raw: string) => {
    const c = raw.replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-')
    if (!c || out.includes(c)) return
    if (checkHandle(c, zone).ok) out.push(c)
  }
  push(fitWords(words, 20))
  const trimmed = words.filter((w) => !GENERIC_ORG_WORDS.has(w))
  if (trimmed.length) {
    push(fitWords(trimmed, 20))
    if (trimmed[0].length >= 3) push(trimmed[0].slice(0, 20))
  }
  if (words.length >= 3) {
    const last = words[words.length - 1]
    const head = words.slice(0, -1).map((w) => w[0]).join('')
    if (head.length >= 2 && last.length >= 2 && `${head}-${last}`.length <= 20) push(`${head}-${last}`)
    const initials = words.map((w) => w[0]).join('')
    if (initials.length >= 3 && initials.length <= 20) push(initials)
  }
  return out.slice(0, 4)
}

/** The checks that need the lembaga's data, after the schema: block ids, navigation, images, at most one hero. */
function semantic(config: SitusConfig) {
  const ids = new Set<string>()
  for (const b of config.blocks) {
    if (ids.has(b.id)) throw new Fault(400, 'Nama blok ' + b.id + ' dipakai dua kali.')
    ids.add(b.id)
    if (b.type === 'tautan') {
      for (const item of b.items) {
        let u: URL
        try {
          u = new URL(item.url)
        } catch {
          throw new Fault(400, 'Alamat tautan pada blok Kartu tautan & aksi harus berupa HTTPS yang valid.')
        }
        if (u.protocol !== 'https:' || u.username || u.password) {
          throw new Fault(400, 'Alamat tautan pada blok Kartu tautan & aksi harus berupa HTTPS tanpa kredensial.')
        }
      }
    }
  }
  if (config.blocks.filter((b) => b.type === 'hero').length > 1) throw new Fault(400, 'Satu situs hanya punya satu blok pembuka.')
  for (const n of config.navigation ?? []) if (!ids.has(n.block)) throw new Fault(400, 'Navigasi menunjuk blok ' + n.block + ' yang tidak ada.')
}
export function validConfig(value: unknown): SitusConfig {
  const problems = check(situsSchema, value)
  if (problems.length) throw new Fault(400, problems.slice(0, 3).map((p) => p.message).join(' '))
  const config = value as SitusConfig
  semantic(config)
  return config
}

export class Situs {
  private s: EtnosCore
  private groups: Groups
  private lembaga: Lembaga
  private kios: Kios
  private handleTaken?: (label: string) => Promise<boolean | null>
  private saas?: CfSaasClient
  private zone: string
  private cnameTarget: string
  constructor(store: EtnosCore, groups: Groups, lembaga: Lembaga, kios: Kios, opts: SitusOptions = {}) {
    this.s = store
    this.groups = groups
    this.lembaga = lembaga
    this.kios = kios
    this.handleTaken = opts.handleTaken
    this.saas = opts.saas
    this.zone = opts.zone ?? SITUS_ZONE
    this.cnameTarget = opts.cnameTarget ?? 'situs.' + this.zone
  }
  private row(groupId: string) {
    return this.s.get<Row>('SELECT * FROM situs WHERE group_id=?', groupId)
  }
  private domainRow(groupId: string) {
    return this.s.get<DomainRow>('SELECT * FROM situs_domains WHERE group_id=?', groupId)
  }
  private domainView(d: DomainRow | undefined): CustomDomainView | null {
    if (!d) return null
    return {
      hostname: d.hostname,
      status: d.status,
      sslStatus: d.ssl_status,
      txtName: d.txt_name,
      txtValue: d.txt_value,
      error: d.error,
      cnameTarget: this.cnameTarget,
      updated: d.updated,
    }
  }
  private operator(actorId: string | undefined) {
    if (!actorId) return false
    try {
      this.groups.nodeSteward(actorId)
      return true
    } catch {
      return false
    }
  }
  /** Stewards of a public lembaga manage its Situs; the operator may read it to decide activation. */
  private requireSteward(actorId: string, groupId: string) {
    this.groups.requireSteward(actorId, groupId)
    if (this.groups.group(groupId).visibility !== 'public') throw new Fault(400, 'Situs hanya untuk lembaga publik.')
  }
  private canManage(actorId: string | undefined, groupId: string) {
    if (!actorId) return false
    try {
      this.requireSteward(actorId, groupId)
      return true
    } catch {
      return false
    }
  }
  /** A name for the address, checked against handle rules, reserved list, other Situs and local ETNOS handles. */
  checkName(name: unknown, groupId?: string, opts: { checkActors?: boolean } = {}) {
    if (typeof name !== 'string') throw new Fault(400, 'Nama alamat wajib diisi.')
    const checked = checkHandle(name, this.zone)
    if (!checked.ok) throw new Fault(400, checked.reason)
    const held = this.s.get<{ group_id: string }>('SELECT group_id FROM situs WHERE name=?', checked.label)
    if (held && held.group_id !== groupId) throw new Fault(409, 'Nama ini sudah dipakai lembaga lain.')
    if (opts.checkActors !== false) {
      const actor = this.s.get<{ id: string }>('SELECT id FROM actors WHERE lower(name)=?', checked.handle)
      if (actor) throw new Fault(409, 'Nama ini sudah dipakai sebagai akun etnos.')
    }
    return checked.label
  }
  /** Full unified namespace check (local Situs + actors + remote identity host when configured). Fail-closed if host is unreachable. */
  async assertHostFree(name: unknown, groupId?: string): Promise<string> {
    const label = this.checkName(name, groupId)
    if (!this.handleTaken) return label
    const taken = await this.handleTaken(label)
    if (taken === true) throw new Fault(409, 'Nama ini sudah dipakai sebagai akun etnos.')
    if (taken === null) throw new Fault(503, 'Tidak dapat memeriksa ketersediaan nama di server akun saat ini. Coba lagi sebentar.')
    return label
  }
  /** Non-throwing availability check for the Situs editor and the identity host (`scope: 'situs'` skips actor/host check to avoid loops). */
  async inspectName(name: unknown, opts: { groupId?: string; scope?: 'all' | 'situs' } = {}): Promise<{ ok: boolean; available: boolean; label?: string; handle?: string; reason?: string; status: number }> {
    if (typeof name !== 'string' || !name.trim()) return { ok: false, available: false, reason: 'Nama alamat wajib diisi.', status: 200 }
    const checked = checkHandle(name, this.zone)
    if (!checked.ok) return { ok: false, available: false, reason: checked.reason, status: 200 }
    const situsOnly = opts.scope === 'situs'
    try {
      this.checkName(checked.label, opts.groupId, { checkActors: !situsOnly })
    } catch (e) {
      return { ok: true, available: false, label: checked.label, handle: checked.handle, reason: e instanceof Error ? e.message : 'Nama ini tidak tersedia.', status: 200 }
    }
    if (!situsOnly && this.handleTaken) {
      const taken = await this.handleTaken(checked.label)
      if (taken === true) return { ok: true, available: false, label: checked.label, handle: checked.handle, reason: 'Nama ini sudah dipakai sebagai akun etnos.', status: 200 }
      if (taken === null) return { ok: false, available: false, label: checked.label, handle: checked.handle, reason: 'Tidak dapat memeriksa ketersediaan nama di server akun saat ini.', status: 503 }
    }
    return { ok: true, available: true, label: checked.label, handle: checked.handle, status: 200 }
  }
  /** Returns the candidate name that `save()` will claim/change so HTTP routes can await `assertHostFree()` before opening SQLite tx. */
  pendingName(actorId: string, groupId: string, name: unknown): string | null {
    this.requireSteward(actorId, groupId)
    const r = this.row(groupId)
    if (name !== undefined && name !== r?.name) {
      if (r?.active) throw new Fault(409, 'Nama alamat tidak bisa diubah setelah situs diaktifkan. Minta pengelola etnos bila perlu diganti.')
      return typeof name === 'string' ? name : ''
    }
    if (!r) return typeof name === 'string' ? name : this.freeName(this.groups.group(groupId).title)
    return null
  }
  /** A first draft from the lembaga's jenis and linked place wilayah. */
  defaultConfig(groupId: string): SitusConfig {
    const g = this.groups.group(groupId)
    const jenis = this.lembaga.jenis(groupId)?.slug ?? ''
    const extra = this.profileExtra(groupId)
    const places = (this.groups.contextLinks('group', groupId) as { slug: string; kind: string }[])
      .filter((c) => c.kind === 'place' || c.kind === 'region')
      .map((c) => c.slug)
    const wilayah = resolveWilayah(places)
    const tpl = recommendedTemplateFor({
      jenisSlug: jenis,
      kind: g.kind,
      hasCover: Boolean(extra?.cover),
      wilayahSlugs: wilayah?.wilayahSlugs ?? [],
    })
    const primary =
      jenis === 'dewan-adat'
        ? tpl === 'pesisir' ? 'laut' : 'tanah'
        : jenis === 'gereja'
          ? 'merah'
          : ['sekolah-universitas', 'pemerintah', 'layanan-kesehatan'].includes(jenis)
            ? 'biru'
            : 'hutan'
    const order = DEFAULT_BLOCKS_BY_TEMPLATE[tpl]
    const blocks: SitusBlock[] = order.map((type) => {
      if (type === 'hero') return { id: 'pembuka', type: 'hero', image: 'cover' }
      if (type === 'kegiatan') return { id: 'kegiatan', type: 'kegiatan', limit: 6 }
      if (type === 'acara') return { id: 'acara', type: 'acara', limit: 6 }
      if (type === 'galeri') return { id: 'galeri', type: 'galeri', images: [] }
      return { id: type, type } as SitusBlock
    })
    const navOrder: BlockType[] = ['wilayah', 'tentang', 'acara', 'kegiatan', 'kontak']
    const navigation = navOrder
      .filter((t) => order.includes(t))
      .slice(0, 4)
      .map((t) => ({ block: t, label: BLOCK_LABELS[t] }))
    return {
      version: 1,
      template: tpl,
      theme: { primary, fonts: tpl === 'tanah' ? 'newsreader' : 'geist' },
      navigation,
      blocks,
    }
  }

  // What may appear: read live, as an anonymous reader would see it.

  /** Communities of the lembaga a Situs may show: public, open (not forming), bound to it. */
  publicCommunities(groupId: string) {
    return this.s.all<{ id: string; title: string; description: string }>(
      "SELECT c.id,c.title,c.description FROM spaces s JOIN communities c ON c.id=s.community_id WHERE s.group_id=? AND c.visibility='public' AND c.forming_until IS NULL ORDER BY s.created,s.id LIMIT 100",
      groupId,
    )
  }
  /** The communities the lembaga chose to show (lembaga.yaml `communities`), or every public one. */
  private shown(groupId: string) {
    const all = this.publicCommunities(groupId)
    const chosen = this.s.get<{ communities: string | null }>('SELECT communities FROM lembaga_profiles WHERE group_id=?', groupId)?.communities
    if (!chosen) return all
    const ids = JSON.parse(chosen) as string[]
    return all.filter((c) => ids.includes(c.id))
  }
  /** Root posts by active members in the shown public communities, newest first. */
  private posts(groupId: string, limit: number) {
    const ids = JSON.stringify(this.shown(groupId).map((c) => c.id))
    return this.s.all<{ id: string; revision: number; text: string; content: string; created: number; community_id: string; community_title: string }>(
      `SELECT p.id,p.revision,p.text,p.content,p.created,c.id community_id,c.title community_title FROM posts p JOIN communities c ON c.id=p.community_id
       JOIN spaces s ON s.community_id=c.id AND s.group_id=? JOIN group_members m ON m.group_id=s.group_id AND m.actor_id=p.author_id AND m.active=1
       WHERE c.id IN (SELECT value FROM json_each(?)) AND ${visiblePosts(VISITOR).sql} AND c.forming_until IS NULL AND p.parent_id IS NULL
         AND COALESCE(json_extract(p.content,'$.warning'),'')='' AND NOT EXISTS(SELECT 1 FROM offerings o WHERE o.post_id=p.id)
       ORDER BY p.created DESC,p.id DESC LIMIT ?`,
      groupId, ids, limit,
    )
  }
  /** Upcoming public events extracted from posts in shown public communities. */
  private events(groupId: string, limit = 12): SnapshotEvent[] {
    const cutoff = this.s.clock() - 86400_000
    const rows = this.posts(groupId, 400)
    const out: SnapshotEvent[] = []
    for (const p of rows) {
      const c = contentOf(p.content) as { title?: string; event?: { startsAt?: unknown; endsAt?: unknown; location?: unknown } }
      if (!c.event || typeof c.event !== 'object') continue
      const startsAt = Number(c.event.startsAt)
      if (!Number.isFinite(startsAt) || startsAt <= 0) continue
      const endsRaw = c.event.endsAt === undefined || c.event.endsAt === null ? null : Number(c.event.endsAt)
      const endsAt = endsRaw !== null && Number.isFinite(endsRaw) && endsRaw >= startsAt ? endsRaw : null
      if ((endsAt ?? startsAt) < cutoff) continue
      const title = clip(c.title?.trim() || plain(p.text).split(/(?<=[.!?])\s/)[0] || 'Acara', 120)
      const location = typeof c.event.location === 'string' ? c.event.location.trim().slice(0, 120) : ''
      out.push({ id: p.id, revision: p.revision, title, startsAt, endsAt, location, community: { id: p.community_id, title: p.community_title } })
    }
    return out.sort((a, b) => a.startsAt - b.startsAt || a.id.localeCompare(b.id)).slice(0, limit)
  }
  /** Checked, non-sensitive public Kamus words for the Bahasa template hero (paidSafe enforced when Situs is active). */
  private kamusHero(groupId: string, paid: boolean): SnapshotKamusHero | null {
    const shown = this.shown(groupId)
    if (!shown.length) return null
    const ids = JSON.stringify(shown.map((c) => c.id))
    const rows = this.s.all<{ community_id: string; lemma: string; gloss: string; licence: string }>(
      `SELECT e.community_id, e.lemma, e.gloss, COALESCE(e.licence,'') licence
       FROM kamus_entries e
       LEFT JOIN claims cl ON cl.id=e.claim_id
       WHERE e.community_id IN (SELECT value FROM json_each(?))
         AND COALESCE(e.sensitive,0)=0
         AND (cl.state='checked' OR (e.claim_id IS NULL AND e.state='checked'))
       ORDER BY e.lemma ASC LIMIT 500`,
      ids,
    )
    const usable = paid ? rows.filter((r) => paidSafe(r.licence)) : rows
    if (!usable.length) return null
    const byComm = new Map<string, { lemma: string; gloss: string }[]>()
    for (const r of usable) {
      const lemma = r.lemma.trim()
      const gloss = r.gloss.trim()
      if (!lemma || !gloss) continue
      const list = byComm.get(r.community_id) ?? []
      list.push({ lemma, gloss })
      byComm.set(r.community_id, list)
    }
    let bestId = ''
    let bestWords: { lemma: string; gloss: string }[] = []
    for (const [cid, list] of byComm.entries()) {
      if (list.length > bestWords.length) {
        bestId = cid
        bestWords = list
      }
    }
    if (!bestId || !bestWords.length) return null
    const letters = new Set<string>()
    for (const w of bestWords) {
      for (const ch of w.lemma.toLowerCase()) {
        if (/^[a-zà-ÿ]$/.test(ch)) letters.add(ch)
      }
    }
    return {
      communityId: bestId,
      words: bestWords.slice(0, 60),
      alphabet: [...letters].sort((a, b) => a.localeCompare(b, 'id')),
      total: bestWords.length,
    }
  }
  /** Photos a Situs may show: images of the posts above. The steward picks which ones go in a gallery. */
  pictures(groupId: string, limit = 120): (Picture & { post_id: string })[] {
    const posts = this.posts(groupId, 400)
    if (!posts.length) return []
    return this.s.all<Picture & { post_id: string }>(
      'SELECT m.id,m.alt,m.width,m.height,m.post_id FROM media m WHERE m.post_id IN (SELECT value FROM json_each(?)) ORDER BY m.created DESC,m.id LIMIT ?',
      JSON.stringify(posts.map((p) => p.id)), limit,
    )
  }
  private pages(groupId: string) {
    const ids = JSON.stringify(this.shown(groupId).map((c) => c.id))
    return this.s.all<{ id: string; title: string }>(
      'SELECT w.id,w.title FROM wiki_pages w WHERE w.community_id IN (SELECT value FROM json_each(?)) AND w.draft=0 AND w.revision_id IS NOT NULL ORDER BY w.title LIMIT 50',
      ids,
    )
  }
  /** Printable public Cetak books (checked non-sensitive Kamus and published Wiki stories) from shown public communities. */
  private books(groupId: string): SnapshotBook[] {
    const shown = this.shown(groupId)
    if (!shown.length) return []
    const ids = JSON.stringify(shown.map((c) => c.id))
    const kamusCounts = new Map(
      this.s
        .all<{ community_id: string; n: number }>(
          `SELECT e.community_id, COUNT(*) n
           FROM kamus_entries e
           LEFT JOIN claims cl ON cl.id=e.claim_id
           WHERE e.community_id IN (SELECT value FROM json_each(?))
             AND COALESCE(e.sensitive,0)=0
             AND (cl.state='checked' OR (e.claim_id IS NULL AND e.state='checked'))
           GROUP BY e.community_id`,
          ids,
        )
        .map((r) => [r.community_id, r.n]),
    )
    const wikiCounts = new Map(
      this.s
        .all<{ community_id: string; n: number }>(
          'SELECT w.community_id, COUNT(*) n FROM wiki_pages w WHERE w.community_id IN (SELECT value FROM json_each(?)) AND w.draft=0 AND w.revision_id IS NOT NULL GROUP BY w.community_id',
          ids,
        )
        .map((r) => [r.community_id, r.n]),
    )
    const out: SnapshotBook[] = []
    for (const c of shown) {
      const kc = kamusCounts.get(c.id) ?? 0
      if (kc > 0) out.push({ kind: 'kamus', communityId: c.id, title: 'Kamus ' + c.title, subtitle: `Buku kamus siap cetak (${kc} kata terperiksa)` })
      const wc = wikiCounts.get(c.id) ?? 0
      if (wc > 0) out.push({ kind: 'cerita', communityId: c.id, title: 'Cerita dan catatan ' + c.title, subtitle: `Buku cerita siap cetak (${wc} halaman terbit)` })
    }
    return out
  }
  private profileExtra(groupId: string) {
    return this.s.get<{ cover: string | null; communities: string | null; logo: Uint8Array | null }>('SELECT cover,communities,logo FROM lembaga_profiles WHERE group_id=?', groupId)
  }

  /** Everything a page shows, collected now. Used for a draft preview and frozen into a version on publish. */
  collect(groupId: string, config: SitusConfig, entryTitle: EntryTitle = () => null): Snapshot {
    const g = this.groups.group(groupId)
    if (g.visibility !== 'public') missing()
    const profile = this.lembaga.profile(groupId),
      extra = this.profileExtra(groupId),
      jenis = this.lembaga.jenis(groupId),
      contexts = this.groups.contextLinks('group', groupId) as { slug: string; title: string; kind: string }[]
    const pictures = this.pictures(groupId, 400),
      byId = new Map(pictures.map((p) => [p.id, p]))
    const kegiatan = config.blocks.find((b) => b.type === 'kegiatan') as { limit?: number } | undefined
    const acara = config.blocks.find((b) => b.type === 'acara') as { limit?: number } | undefined
    const posts = kegiatan ? this.posts(groupId, kegiatan.limit ?? 6) : []
    const events = acara ? this.events(groupId, acara.limit ?? 6) : this.events(groupId, 6)
    const firstImage = new Map<string, Picture>()
    for (const p of [...pictures].reverse()) firstImage.set(p.post_id, { id: p.id, alt: p.alt, width: p.width, height: p.height })
    const wanted = config.blocks.flatMap((b) => (b.type === 'galeri' ? b.images : [])).map((r) => r.slice(6))
    const pic = (p: Picture & { post_id?: string }): Picture => ({ id: p.id, alt: p.alt, width: p.width, height: p.height })
    const cover = extra?.cover && byId.get(extra.cover) ? pic(byId.get(extra.cover)!) : null
    const claimed = this.lembaga.claimedEntry(groupId)
    const kios = this.kios.view({ kind: 'group', id: groupId })
    const isPaid = Boolean(this.row(groupId)?.active)
    const kamusHero = config.template === 'bahasa' ? this.kamusHero(groupId, isPaid) : null
    return {
      lembaga: {
        id: g.id,
        title: g.title,
        kind: g.kind,
        jenis: jenis?.title ?? null,
        jenisSlug: jenis?.slug ?? null,
        description: g.description,
        about: profile.about,
        logo: !!extra?.logo,
        cover,
        places: contexts.filter((c) => c.kind === 'place' || c.kind === 'region').map(({ slug, title }) => ({ slug, title })),
        languages: contexts.filter((c) => c.kind === 'language').map(({ slug, title }) => ({ slug, title })),
        contacts: profile.contacts,
        recognition: profile.recognition,
        website: profile.website,
        whatsapp: kios?.open ? kios.whatsapp : '',
      },
      posts: posts.map((p) => {
        const c = contentOf(p.content),
          text = plain(p.text)
        return { id: p.id, revision: p.revision, title: clip(c.title?.trim() || text.split(/(?<=[.!?])\s/)[0] || 'Kabar', 120), excerpt: c.title ? clip(text, 280) : clip(text.slice(text.split(/(?<=[.!?])\s/)[0].length).trim(), 280), created: p.created, community: { id: p.community_id, title: p.community_title }, image: firstImage.get(p.id) ?? null }
      }),
      events,
      gallery: wanted.filter((id) => byId.has(id)).map((id) => pic(byId.get(id)!)),
      communities: this.shown(groupId).map((c) => ({ id: c.id, title: c.title, description: clip(c.description, 240) })),
      entry: claimed ? { slug: claimed, title: entryTitle(claimed) ?? claimed } : null,
      pages: this.pages(groupId),
      books: this.books(groupId),
      kamusHero,
      kios: kios?.open
        ? {
            whatsapp: kios.whatsapp,
            items: kios.items.map((i) => {
              const o = i.offering as { price: number | null; unit: string; place: { title: string } | null }
              return { id: i.id, title: clip((i.content as { title?: string }).title || plain(i.text), 100), price: o.price, unit: o.unit, place: o.place?.title ?? null }
            }),
          }
        : null,
    }
  }
  /**
   * The snapshot as it may be shown now. Each list keeps only what is still public: a lembaga that turned private
   * shows nothing, and a post/event that was hidden, deleted, warned, moved out, past or edited drops out.
   */
  private live(groupId: string, snap: Snapshot): Snapshot {
    const g = this.groups.group(groupId)
    if (g.visibility !== 'public') missing()
    const posts = new Map(this.posts(groupId, 1000).map((p) => [p.id, p.revision]))
    const pictures = new Set(this.pictures(groupId, 2000).map((p) => p.id))
    const communities = new Set(this.shown(groupId).map((c) => c.id))
    const pages = new Set(this.pages(groupId).map((p) => p.id))
    const currentBooks = new Set(this.books(groupId).map((b) => `${b.kind}:${b.communityId}`))
    const extra = this.profileExtra(groupId)
    const kios = this.kios.view({ kind: 'group', id: groupId })
    const offers = new Set(kios?.open ? kios.items.map((i) => i.id) : [])
    const okPicture = (p: Picture | null) => (p && pictures.has(p.id) ? p : null)
    const cutoff = this.s.clock() - 86400_000
    const liveEvents = (snap.events ?? []).filter(
      (e) => posts.get(e.id) === e.revision && (e.endsAt ?? e.startsAt) >= cutoff,
    )
    const liveKamusHero = snap.kamusHero && communities.has(snap.kamusHero.communityId)
      ? this.kamusHero(groupId, Boolean(this.row(groupId)?.active))
      : null
    return {
      lembaga: { ...snap.lembaga, logo: snap.lembaga.logo && !!extra?.logo, cover: okPicture(snap.lembaga.cover), whatsapp: kios?.open ? snap.lembaga.whatsapp : '' },
      posts: snap.posts.filter((p) => posts.get(p.id) === p.revision).map((p) => ({ ...p, image: okPicture(p.image) })),
      events: liveEvents,
      gallery: snap.gallery.filter((p) => pictures.has(p.id)),
      communities: snap.communities.filter((c) => communities.has(c.id)),
      entry: snap.entry && this.lembaga.claimedEntry(groupId) === snap.entry.slug ? snap.entry : null,
      pages: snap.pages.filter((p) => pages.has(p.id)),
      books: (snap.books ?? []).filter((b) => currentBooks.has(`${b.kind}:${b.communityId}`)),
      kamusHero: liveKamusHero,
      kios: snap.kios && kios?.open ? { ...snap.kios, items: snap.kios.items.filter((i) => offers.has(i.id)) } : null,
    }
  }

  // Steward and operator actions

  /** The editor's view: the draft, the state, the versions, and what blocks can draw from. */
  state(actorId: string, groupId: string) {
    const operator = this.operator(actorId)
    if (!operator) this.requireSteward(actorId, groupId)
    else if (this.groups.group(groupId).visibility !== 'public') throw new Fault(400, 'Situs hanya untuk lembaga publik.')
    const r = this.row(groupId),
      g = this.groups.group(groupId)
    const versions = this.s.all<{ version: number; name: string; created: number; created_by: string }>('SELECT version,name,created,created_by FROM situs_versions WHERE group_id=? ORDER BY version DESC LIMIT ?', groupId, MAX_VERSIONS_LISTED)
    const profile = this.lembaga.profile(groupId)
    const extra = this.profileExtra(groupId)
    const kios = this.kios.view({ kind: 'group', id: groupId })
    const allPosts = this.posts(groupId, 400)
    const pictures = allPosts.length
      ? this.s.all<Picture & { post_id: string }>(
          'SELECT m.id,m.alt,m.width,m.height,m.post_id FROM media m WHERE m.post_id IN (SELECT value FROM json_each(?)) ORDER BY m.created DESC,m.id LIMIT ?',
          JSON.stringify(allPosts.map((p) => p.id)),
          120,
        )
      : []
    const eventCount = allPosts.filter((p) => {
      const c = contentOf(p.content) as { event?: unknown }
      return !!c.event && typeof c.event === 'object'
    }).length
    const draft = r ? (JSON.parse(r.draft) as SitusConfig) : this.defaultConfig(groupId)
    const jenisSlug = this.lembaga.jenis(groupId)?.slug ?? null
    const placeLinks = (this.groups.contextLinks('group', groupId) as { slug: string; title: string; kind: string }[])
      .filter((c) => c.kind === 'place' || c.kind === 'region')
    const wilayah = resolveWilayah(placeLinks.map((p) => p.slug))
    const family: TemplateFamily = familyForJenis(jenisSlug, g.kind)
    const recommendedTemplate = recommendedTemplateFor({
      jenisSlug,
      kind: g.kind,
      hasCover: Boolean(extra?.cover),
      wilayahSlugs: wilayah?.wilayahSlugs ?? [],
    })
    const kamusInfo = this.kamusHero(groupId, Boolean(r?.active))
    const hasContact = profile.contacts.length > 0 || !!profile.website.trim() || !!(kios?.open && kios.whatsapp)
    const items: SitusReadinessItem[] =
      family === 'adat'
        ? [
            { key: 'about', done: profile.about.trim().length > 0 },
            { key: 'contacts', done: hasContact },
            { key: 'place', done: placeLinks.length > 0 },
          ]
        : family === 'institusi'
          ? [
              { key: 'logo', done: !!extra?.logo },
              { key: 'about', done: profile.about.trim().length > 0 },
              { key: 'contacts', done: hasContact },
              { key: 'shortName', done: Boolean(draft.shortName?.trim()) },
            ]
          : [
              { key: 'logo', done: !!extra?.logo },
              { key: 'about', done: profile.about.trim().length > 0 },
              { key: 'contacts', done: hasContact },
              { key: 'photos', done: pictures.length >= 3, have: pictures.length, need: 3 },
              { key: 'event', done: eventCount >= 1, have: eventCount, need: 1 },
            ]
    const readinessDone = items.filter((i) => i.done).length
    const readiness: SitusReadiness = { done: readinessDone, total: items.length, ready: readinessDone === items.length, items }
    const suggestions = this.freeNames(g.title, groupId)
    const activeColour = draft.theme.primary
    const paletteChoices = PALETTE.filter((p) => !p.retired || p.id === activeColour).map((p) => ({
      id: p.id,
      label: p.label,
      light: p.light.field,
      dark: p.dark.field,
    }))
    return {
      group: { id: g.id, title: g.title },
      name: r?.name ?? null,
      suggestedName: r ? r.name : (suggestions[0] ?? this.freeName(g.title, groupId)),
      suggestedNames: suggestions,
      draft,
      saved: !!r,
      active: !!r?.active,
      published: r?.published ?? null,
      customDomain: this.domainView(this.domainRow(groupId)),
      customDomainConfigured: !!this.saas,
      cnameTarget: this.cnameTarget,
      readiness,
      family,
      recommendedTemplate,
      kamusWordCount: kamusInfo?.total ?? 0,
      versions: versions.map((v) => ({ ...v, by: this.s.get<{ name: string }>('SELECT name FROM actors WHERE id=?', v.created_by)?.name ?? '' })),
      canManage: this.canManage(actorId, groupId),
      canActivate: operator,
      // The fixed lists the editor offers, from src/situs/situs-theme.ts, so the web app keeps no copy of them.
      choices: {
        families: TEMPLATE_FAMILIES,
        templates: TEMPLATES,
        defaultBlocksByTemplate: DEFAULT_BLOCKS_BY_TEMPLATE,
        palette: paletteChoices,
        fonts: FONTS.map((f) => ({ id: f.id, label: f.label })),
        blocks: BLOCK_TYPES.map((t) => ({ type: t, label: BLOCK_LABELS[t] })),
      },
      sources: {
        pictures: pictures.map((p) => ({ ...p, url: '/v1/media/' + p.id })),
        communities: this.publicCommunities(groupId),
        shownCommunities: extra?.communities ? (JSON.parse(extra.communities) as string[]) : null,
        cover: extra?.cover ?? null,
        logo: !!extra?.logo,
        posts: Math.min(allPosts.length, 12),
        kios: !!kios?.open,
      },
    }
  }
  private freeNames(title: string, groupId?: string): string[] {
    const out: string[] = []
    for (const candidate of suggestNames(title, this.zone)) {
      try {
        out.push(this.checkName(candidate, groupId))
      } catch {
        /* skip taken or reserved */
      }
    }
    if (!out.length) {
      const fallback = this.freeName(title, groupId)
      if (fallback) out.push(fallback)
    }
    return out
  }
  private freeName(title: string, groupId?: string) {
    const base = suggestName(title)
    for (const candidate of [base, base.slice(0, 17).replace(/-+$/, '') + '-2', base.slice(0, 17).replace(/-+$/, '') + '-3']) {
      try {
        return this.checkName(candidate, groupId)
      } catch {
        /* try the next */
      }
    }
    return ''
  }
  /** Save the draft (situs.yaml) and, until the Situs is active, its address name. */
  save(actorId: string, groupId: string, b: { name?: unknown; config?: unknown; cover?: unknown; communities?: unknown }) {
    return this.s.tx(() => {
      this.requireSteward(actorId, groupId)
      const r = this.row(groupId)
      const config = b.config === undefined ? (r ? (JSON.parse(r.draft) as SitusConfig) : this.defaultConfig(groupId)) : validConfig(b.config)
      let name = r?.name
      if (b.name !== undefined && b.name !== r?.name) {
        if (r?.active) throw new Fault(409, 'Nama alamat tidak bisa diubah setelah situs diaktifkan. Minta pengelola etnos bila perlu diganti.')
        name = this.checkName(b.name, groupId)
      }
      if (!name) name = this.checkName(b.name ?? this.freeName(this.groups.group(groupId).title, groupId), groupId)
      // Images must be photos the lembaga shows in public now.
      const pictures = new Set(this.pictures(groupId, 2000).map((p) => p.id))
      for (const ref of config.blocks.flatMap((x) => (x.type === 'galeri' ? x.images : []))) if (!pictures.has(ref.slice(6))) throw new Fault(400, 'Foto ini tidak ada di posting publik lembaga.')
      const stored = { ...config, name }
      this.s.run(
        'INSERT INTO situs(group_id,name,draft,updated,updated_by) VALUES(?,?,?,?,?) ON CONFLICT(group_id) DO UPDATE SET name=excluded.name,draft=excluded.draft,updated=excluded.updated,updated_by=excluded.updated_by',
        groupId, name, JSON.stringify(stored), this.s.clock(), actorId,
      )
      // Two lembaga.yaml fields that only the Situs uses today: the cover photo and the communities shown.
      if (b.cover !== undefined || b.communities !== undefined) {
        const extra = this.profileExtra(groupId)
        let cover = extra?.cover ?? null,
          communities = extra?.communities ?? null
        if (b.cover !== undefined) {
          if (b.cover !== null && (typeof b.cover !== 'string' || !pictures.has(b.cover))) throw new Fault(400, 'Foto sampul harus foto dari posting publik lembaga.')
          cover = b.cover as string | null
        }
        if (b.communities !== undefined) {
          if (b.communities === null) communities = null
          else {
            const ids = new Set(this.publicCommunities(groupId).map((c) => c.id))
            if (!Array.isArray(b.communities) || b.communities.length > 100 || b.communities.some((x) => typeof x !== 'string' || !ids.has(x))) throw new Fault(400, 'Pilih komunitas publik milik lembaga ini.')
            communities = JSON.stringify([...new Set(b.communities as string[])])
          }
        }
        this.s.run(
          'INSERT INTO lembaga_profiles(group_id,cover,communities,updated,updated_by) VALUES(?,?,?,?,?) ON CONFLICT(group_id) DO UPDATE SET cover=excluded.cover,communities=excluded.communities,updated=excluded.updated,updated_by=excluded.updated_by',
          groupId, cover, communities, this.s.clock(), actorId,
        )
      }
      this.s.audit(actorId, 'situs.draft', groupId)
      return this.state(actorId, groupId)
    })
  }
  /** Only the node operator switches `situs_aktif`. Turning it off stops new publishing; the published page stays. */
  setActive(actorId: string, groupId: string, active: boolean) {
    return this.s.tx(() => {
      this.groups.nodeSteward(actorId)
      if (typeof active !== 'boolean') throw new Fault(400, 'Boolean required')
      const r = this.row(groupId) ?? missing()
      if (active && this.groups.group(groupId).visibility !== 'public') throw new Fault(400, 'Situs hanya untuk lembaga publik.')
      this.s.run('UPDATE situs SET active=?,activated_by=?,activated=? WHERE group_id=?', Number(active), actorId, this.s.clock(), r.group_id)
      this.s.audit(actorId, active ? 'situs.activate' : 'situs.deactivate', groupId)
      return this.state(actorId, groupId)
    })
  }
  /** Only the node operator may rename a Situs after activation (stewards can change the draft name before activation). */
  rename(actorId: string, groupId: string, name: unknown) {
    return this.s.tx(() => {
      this.groups.nodeSteward(actorId)
      const r = this.row(groupId) ?? missing()
      const next = this.checkName(name, groupId)
      if (next === r.name) return this.state(actorId, groupId)
      const draft = { ...(JSON.parse(r.draft) as SitusConfig), name: next }
      this.s.run('UPDATE situs SET name=?,draft=?,updated=?,updated_by=? WHERE group_id=?', next, JSON.stringify(draft), this.s.clock(), actorId, groupId)
      this.s.audit(actorId, 'situs.rename', `${groupId}:${r.name}->${next}`)
      return this.state(actorId, groupId)
    })
  }
  /** Publish the draft as a new version. Needs `situs_aktif`, a public lembaga and a valid draft. */
  publish(actorId: string, groupId: string, entryTitle: EntryTitle = () => null) {
    return this.s.tx(() => {
      this.requireSteward(actorId, groupId)
      const r = this.row(groupId)
      if (!r) throw new Fault(409, 'Simpan draf situs lebih dulu.')
      if (!r.active) throw new Fault(403, 'Situs ini belum diaktifkan oleh pengelola etnos. Draf dan pratinjau tetap bisa dipakai.')
      const config = validConfig(JSON.parse(r.draft))
      const snapshot = this.collect(groupId, config, entryTitle)
      const version = (this.s.get<{ v: number | null }>('SELECT MAX(version) v FROM situs_versions WHERE group_id=?', groupId)?.v ?? 0) + 1
      this.s.run(
        'INSERT INTO situs_versions(group_id,version,name,situs,lembaga,snapshot,created,created_by) VALUES(?,?,?,?,?,?,?,?)',
        groupId, version, r.name, JSON.stringify(config), JSON.stringify(this.lembagaFile(groupId)), JSON.stringify(snapshot), this.s.clock(), actorId,
      )
      this.s.run('UPDATE situs SET published=? WHERE group_id=?', version, groupId)
      this.s.audit(actorId, 'situs.publish', groupId)
      return this.state(actorId, groupId)
    })
  }
  /** Take the page down. A steward or the operator may; the versions stay, so it can be published again. */
  unpublish(actorId: string, groupId: string) {
    return this.s.tx(() => {
      if (!this.operator(actorId)) this.requireSteward(actorId, groupId)
      this.row(groupId) ?? missing()
      this.s.run('UPDATE situs SET published=NULL WHERE group_id=?', groupId)
      this.s.audit(actorId, 'situs.unpublish', groupId)
      return this.state(actorId, groupId)
    })
  }
  /** Copy an earlier version's situs.yaml back into the draft. */
  restore(actorId: string, groupId: string, version: number) {
    const v = this.s.get<VersionRow>('SELECT * FROM situs_versions WHERE group_id=? AND version=?', groupId, version)
    if (!v) missing()
    return this.save(actorId, groupId, { config: JSON.parse(v!.situs) })
  }

  // Custom domains (Cloudflare for SaaS Custom Hostnames, Wave B2)

  private requireDomainManager(actorId: string, groupId: string) {
    if (!this.operator(actorId)) this.requireSteward(actorId, groupId)
    else if (this.groups.group(groupId).visibility !== 'public') throw new Fault(400, 'Situs hanya untuk lembaga publik.')
  }
  /** Connect or replace a custom domain for an active public Situs. Registers with Cloudflare for SaaS when configured. */
  async connectCustomDomain(actorId: string, groupId: string, hostname: unknown) {
    this.requireDomainManager(actorId, groupId)
    const r = this.row(groupId)
    if (!r) throw new Fault(409, 'Simpan draf situs lebih dulu.')
    if (!r.active) throw new Fault(403, 'Situs harus diaktifkan oleh pengelola etnos sebelum menghubungkan domain sendiri.')
    const checked = checkCustomHostname(hostname, this.zone)
    if (!checked.ok) throw new Fault(400, checked.reason)
    const held = this.s.get<{ group_id: string }>('SELECT group_id FROM situs_domains WHERE hostname=?', checked.hostname)
    if (held && held.group_id !== groupId) throw new Fault(409, 'Domain ini sudah dipakai oleh lembaga lain.')
    const prev = this.domainRow(groupId)
    let remote: CfCustomHostname | null = null
    if (this.saas) {
      remote = prev && prev.hostname === checked.hostname && prev.cf_id
        ? (await this.saas.lookup(prev.cf_id, checked.hostname)) ?? (await this.saas.create(checked.hostname))
        : await this.saas.create(checked.hostname)
    }
    const now = this.s.clock()
    this.s.tx(() => {
      // Re-check visibility & active inside the write tx before committing.
      this.requireDomainManager(actorId, groupId)
      const latest = this.row(groupId)
      if (!latest?.active) throw new Fault(403, 'Situs harus diaktifkan oleh pengelola etnos sebelum menghubungkan domain sendiri.')
      const taken = this.s.get<{ group_id: string }>('SELECT group_id FROM situs_domains WHERE hostname=?', checked.hostname)
      if (taken && taken.group_id !== groupId) throw new Fault(409, 'Domain ini sudah dipakai oleh lembaga lain.')
      this.s.run(
        `INSERT INTO situs_domains(group_id,hostname,cf_id,status,ssl_status,txt_name,txt_value,error,created,updated,updated_by)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(group_id) DO UPDATE SET hostname=excluded.hostname,cf_id=excluded.cf_id,status=excluded.status,ssl_status=excluded.ssl_status,txt_name=excluded.txt_name,txt_value=excluded.txt_value,error=excluded.error,updated=excluded.updated,updated_by=excluded.updated_by`,
        groupId,
        checked.hostname,
        remote?.id ?? null,
        remote?.status ?? 'pending',
        remote?.sslStatus ?? 'pending',
        remote?.txtName ?? '',
        remote?.txtValue ?? '',
        remote?.error ?? '',
        now,
        now,
        actorId,
      )
      this.s.audit(actorId, 'situs.domain.set', `${groupId}:${checked.hostname}`)
    })
    if (this.saas && prev?.cf_id && prev.cf_id !== remote?.id) {
      await this.saas.remove(prev.cf_id).catch(() => {})
    }
    return this.state(actorId, groupId)
  }
  /** Refresh verification and TLS certificate state from Cloudflare for SaaS. */
  async checkCustomDomain(actorId: string, groupId: string) {
    this.requireDomainManager(actorId, groupId)
    const row = this.domainRow(groupId) ?? missing()
    if (!this.saas) return this.state(actorId, groupId)
    const remote = (await this.saas.lookup(row.cf_id, row.hostname)) ?? (await this.saas.create(row.hostname))
    const now = this.s.clock()
    this.s.tx(() => {
      this.s.run(
        'UPDATE situs_domains SET cf_id=?,status=?,ssl_status=?,txt_name=?,txt_value=?,error=?,updated=?,updated_by=? WHERE group_id=?',
        remote.id || row.cf_id,
        remote.status,
        remote.sslStatus,
        remote.txtName,
        remote.txtValue,
        remote.error,
        now,
        actorId,
        groupId,
      )
    })
    return this.state(actorId, groupId)
  }
  /** Disconnect a custom domain (removes it from Cloudflare for SaaS when configured). */
  async removeCustomDomain(actorId: string, groupId: string) {
    this.requireDomainManager(actorId, groupId)
    const row = this.domainRow(groupId)
    if (!row) return this.state(actorId, groupId)
    if (this.saas && row.cf_id) await this.saas.remove(row.cf_id)
    this.s.tx(() => {
      this.s.run('DELETE FROM situs_domains WHERE group_id=?', groupId)
      this.s.audit(actorId, 'situs.domain.remove', `${groupId}:${row.hostname}`)
    })
    return this.state(actorId, groupId)
  }

  // Reading

  /** The group id behind an address name, if any lembaga holds it. */
  byName(name: string) {
    return this.s.get<{ group_id: string; published: number | null }>('SELECT group_id,published FROM situs WHERE name=?', name) ?? null
  }
  /** The public lembaga behind a registered custom hostname (private lembaga return null). */
  byCustomHost(hostname: string) {
    const h = hostname.trim().toLowerCase().replace(/:\d+$/, '')
    const row = this.s.get<{ group_id: string; name: string; published: number | null; status: CustomDomainStatus }>(
      'SELECT d.group_id, s.name, s.published, d.status FROM situs_domains d JOIN situs s ON s.group_id=d.group_id WHERE d.hostname=?',
      h,
    )
    if (!row) return null
    if (this.groups.group(row.group_id).visibility !== 'public') return null
    return row
  }
  /** For the lembaga page: the address of a published Situs, and the state for stewards. */
  info(actorId: string | undefined, groupId: string) {
    const g = this.groups.group(groupId)
    if (g.visibility !== 'public' && !this.groups.role(actorId, groupId)) missing()
    const r = this.row(groupId)
    const d = this.domainRow(groupId)
    const manage = this.canManage(actorId, groupId) || this.operator(actorId)
    if (!r) return { name: null, published: false, active: false, saved: false, canManage: manage, customDomain: null }
    const pub = !!r.published && g.visibility === 'public'
    return {
      name: r.published || manage ? r.name : null,
      published: pub,
      active: manage ? !!r.active : undefined,
      saved: manage ? true : undefined,
      canManage: manage,
      customDomain: d && (manage || (pub && d.status === 'active')) ? d.hostname : null,
    }
  }
  /**
   * A page by address name. The published version for everyone; `draft` shows the saved draft, collected now, to
   * its stewards and the operator only. Anyone else asking for the draft gets 404, as for an unknown name.
   */
  page(name: string, opts: { draft?: boolean; actorId?: string; entryTitle?: EntryTitle } = {}): SitusPage {
    const r = this.s.get<Row>('SELECT * FROM situs WHERE name=?', name) ?? missing()
    if (this.groups.group(r.group_id).visibility !== 'public') missing()
    if (opts.draft) {
      if (!this.canManage(opts.actorId, r.group_id) && !this.operator(opts.actorId)) missing()
      const config = validConfig(JSON.parse(r.draft))
      return { name: r.name, config, snapshot: this.live(r.group_id, this.collect(r.group_id, config, opts.entryTitle)), version: null, published: null, draft: true }
    }
    if (!r.published) missing()
    const v = this.s.get<VersionRow>('SELECT * FROM situs_versions WHERE group_id=? AND version=?', r.group_id, r.published) ?? missing()
    return { name: r.name, config: JSON.parse(v.situs) as SitusConfig, snapshot: this.live(r.group_id, JSON.parse(v.snapshot) as Snapshot), version: v.version, published: v.created, draft: false }
  }
  /** Published Situs page served on a lembaga's own custom hostname (never drafts, never private lembaga). */
  pageByHost(hostname: string): SitusPage {
    const found = this.byCustomHost(hostname)
    if (!found || !found.published) missing()
    return this.page(found!.name)
  }

  // Export

  /** lembaga.yaml from the lembaga's current data. Media references carry a full address so the file travels. */
  lembagaFile(groupId: string, origin = this.s.base): LembagaFile {
    const g = this.groups.group(groupId),
      profile = this.lembaga.profile(groupId),
      extra = this.profileExtra(groupId),
      contexts = this.groups.contextLinks('group', groupId) as { slug: string; kind: string }[]
    const kios = this.kios.view({ kind: 'group', id: groupId })
    const email = profile.contacts.filter((c) => /^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(c.value)).map((c) => c.value)
    const phone = profile.contacts.filter((c) => /^\+?[0-9][0-9\s-]{6,}$/.test(c.value)).map((c) => c.value)
    const links = profile.contacts.filter((c) => /^https:\/\//.test(c.value)).map((c) => ({ label: c.label, url: c.value }))
    const other = profile.contacts.filter((c) => !email.includes(c.value) && !phone.includes(c.value) && !/^https:\/\//.test(c.value))
    if (profile.website) links.unshift({ label: 'Situs web', url: profile.website })
    const cover = extra?.cover ? this.s.get<{ alt: string }>('SELECT alt FROM media WHERE id=?', extra.cover) : null
    const file: LembagaFile = {
      version: 1,
      id: g.id,
      name: g.title,
      kind: g.kind,
      jenis: this.lembaga.jenis(groupId)?.slug ?? null,
      description: g.description,
      about: profile.about,
      logo: extra?.logo ? { ref: 'logo', url: origin + '/v1/groups/' + g.id + '/logo' } : null,
      cover: extra?.cover && cover ? { ref: 'media:' + extra.cover, url: origin + '/v1/media/' + extra.cover, alt: cover.alt } : null,
      places: contexts.filter((c) => c.kind === 'place' || c.kind === 'region').map((c) => c.slug),
      languages: contexts.filter((c) => c.kind === 'language').map((c) => c.slug),
      contacts: { email, ...(kios?.open && kios.whatsapp ? { whatsapp: kios.whatsapp } : {}), phone, links, other },
      recognition: profile.recognition,
      communities: extra?.communities ? (JSON.parse(extra.communities) as string[]) : null,
    }
    const problems = check(lembagaSchema, file)
    if (problems.length) throw new Fault(500, 'lembaga.yaml does not match its schema: ' + problems[0].message)
    return file
  }
  /** The two files a lembaga takes with it. */
  exportFiles(actorId: string, groupId: string) {
    this.requireSteward(actorId, groupId)
    const r = this.row(groupId),
      config = r ? (JSON.parse(r.draft) as SitusConfig) : this.defaultConfig(groupId)
    const stamp = new Date(this.s.clock()).toISOString().slice(0, 10)
    return {
      name: r?.name ?? suggestName(this.groups.group(groupId).title),
      situs: stringify(config, ['situs.yaml, draf situs ' + this.groups.group(groupId).title + ', diekspor ' + stamp + '.', 'Bentuknya: schemas/situs.schema.json di kode ETNOS (AGPL-3.0).']),
      lembaga: stringify(this.lembagaFile(groupId), ['lembaga.yaml, data publik ' + this.groups.group(groupId).title + ', diekspor ' + stamp + '.', 'Bentuknya: schemas/lembaga.schema.json di kode ETNOS (AGPL-3.0).']),
    }
  }
}

export const blockLabel = (t: BlockType) => BLOCK_LABELS[t]
