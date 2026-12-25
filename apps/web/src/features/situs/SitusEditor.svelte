<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  import { intlLocale } from '../../lib/i18n.ts'
  // The Situs editor (the internal note "one-page-system" §8) at /groups/:id/situs. Stewards choose a
  // template and colours, order the blocks and fill them from what the lembaga already shows in public, preview
  // the saved draft, publish versions and download situs.yaml and lembaga.yaml. The node operator switches
  // situs_aktif here; without it a steward can draft and preview, not publish. The page itself is rendered by the
  // server (src/situs/situs-render.ts); the preview frame shows exactly that page.
  import { untrack } from 'svelte'
  import { ArrowLeft, ArrowUp, ArrowDown, X, Plus, Download, ExternalLink, Check, Copy, RotateCcw, Eye, Globe } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import { Switch } from '$lib/components/ui/switch/index.js'
  import Choice from '../../components/Choice.svelte'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import { request, type Auth } from '../../lib/api'
  import { notify } from '../../lib/notifications.svelte'

  type LinkItem = { label: string; url: string; note?: string; primary?: boolean }
  type Block = { id: string; type: string; title?: string; text?: string; image?: 'cover' | 'logo' | 'none'; limit?: number; images?: string[]; items?: LinkItem[] }
  type SubpageKey = 'karya' | 'pustaka' | 'kontak'
  type Config = { version: 1; name?: string; shortName?: string; bilingual?: boolean; pages?: SubpageKey[]; template: string; theme: { primary: string; accent?: string; fonts?: string }; navigation?: { block: string; label: string }[]; blocks: Block[] }
  type Picture = { id: string; alt: string; width: number; height: number; url: string; post_id: string }
  type CustomDomain = { hostname: string; status: 'pending' | 'active' | 'error'; sslStatus: string; txtName: string; txtValue: string; error: string; cnameTarget: string; updated: number }
  type ReadinessItem = { key: 'logo' | 'about' | 'contacts' | 'photos' | 'event' | 'place' | 'shortName'; done: boolean; have?: number; need?: number }
  type Readiness = { done: number; total: number; ready: boolean; items: ReadinessItem[] }
  type TemplateChoice = { id: string; family?: string; displayFont?: string; label: string; note: string }
  type FamilyChoice = { id: string; label: string; note: string }
  type State = {
    group: { id: string; title: string }
    name: string | null
    suggestedName: string
    suggestedNames?: string[]
    draft: Config
    saved: boolean
    active: boolean
    published: number | null
    customDomain?: CustomDomain | null
    customDomainConfigured?: boolean
    cnameTarget?: string
    readiness?: Readiness
    family?: string
    recommendedTemplate?: string
    kamusWordCount?: number
    versions: { version: number; name: string; created: number; by: string }[]
    canManage: boolean
    canActivate: boolean
    sources: { pictures: Picture[]; communities: { id: string; title: string; description: string }[]; shownCommunities: string[] | null; cover: string | null; logo: boolean; posts: number; kios: boolean }
    choices: {
      families?: FamilyChoice[]
      templates: TemplateChoice[]
      defaultBlocksByTemplate?: Record<string, string[]>
      palette: { id: string; label: string; light: string; dark: string }[]
      fonts: { id: string; label: string }[]
      blocks: { type: string; label: string }[]
    }
  }
  let { groupId, auth }: { groupId: string; auth: Auth } = $props()
  const uid = $props.id()

  let st = $state<State | null>(null),
    error = $state(''),
    problem = $state(''),
    busy = $state(false),
    dirty = $state(false),
    customOrder = $state(false),
    keptOrderNote = $state(false),
    open = $state<string | null>(null),
    view = $state<'draft' | 'published'>('draft'),
    previewSubpage = $state<'' | SubpageKey>(''),
    previewLang = $state<'id' | 'en'>('id'),
    copiedDns = $state(''),
    pane = $state<'edit' | 'preview'>('edit'),
    frameKey = $state(0)
  // The form, a copy of the server state until Simpan draf.
  let name = $state(''),
    shortName = $state(''),
    bilingual = $state(false),
    renameValue = $state(''),
    domainInput = $state(''),
    nameCheck = $state<{ state: 'idle' | 'checking' | 'available' | 'taken' | 'error'; reason?: string }>({ state: 'idle' }),
    template = $state('sampul'),
    primary = $state('hutan'),
    accent = $state<string | undefined>(undefined),
    fonts = $state<string | undefined>('geist'),
    blocks = $state<(Block & { nav: boolean; navLabel: string })[]>([]),
    cover = $state<string | null>(null),
    shown = $state<string[] | null>(null)

  const host = typeof location === 'undefined' ? 'etnos.space' : location.host
  const rootHost = host.replace(/^www\./, '')
  const label = (type: string) => st?.choices.blocks.find((b) => b.type === type)?.label ?? type
  const missingTypes = $derived(st ? st.choices.blocks.filter((b) => !blocks.some((x) => x.type === b.type)) : [])
  const address = $derived(st?.name ? '/situs/' + st.name : '')
  const previewParams = $derived.by(() => {
    const qs = new URLSearchParams()
    if (view === 'draft') qs.set('versi', 'draf')
    if (bilingual && previewLang === 'en') qs.set('lang', 'en')
    const s = qs.toString()
    return s ? '?' + s : ''
  })
  const previewUrl = $derived(address ? address + (previewSubpage ? '/' + previewSubpage : '') + previewParams : '')
  const previewSrc = $derived(previewUrl ? previewUrl + '#' + (open && !previewSubpage ? open : 'k' + frameKey) : '')
  const status = $derived(!st ? '' : st.published ? m.se_published({ n: st.published }) : st.active ? m.se_active() : st.saved ? m.se_draft() : m.se_none())
  const cleanName = $derived(name.trim().toLowerCase())
  const saveBlocked = $derived(busy || (!st?.active && (nameCheck.state === 'taken' || nameCheck.state === 'checking')))
  const activeSwatch = $derived(st?.choices.palette.find((p) => p.id === primary) ?? st?.choices.palette[0])
  const coverUrl = $derived(cover ? st?.sources.pictures.find((p) => p.id === cover)?.url ?? null : null)
  const previewShort = $derived((shortName.trim() || st?.group.title.split(/\s+/)[0] || 'etnos').slice(0, 10))
  const recommendedTemplates = $derived(
    st ? st.choices.templates.filter((t) => (st!.family ? t.family === st!.family : t.id === st!.recommendedTemplate)) : [],
  )
  const otherTemplates = $derived(
    st ? st.choices.templates.filter((t) => !recommendedTemplates.some((r) => r.id === t.id)) : [],
  )

  function patchMeta(s: State) {
    if (!dirty) {
      fill(s)
      return
    }
    st = s
    renameValue = s.name ?? renameValue
    domainInput = s.customDomain?.hostname ?? ''
    if (!s.active) name = s.name ?? name
  }
  function fill(s: State) {
    st = s
    const d = s.draft
    name = s.name ?? s.suggestedName
    shortName = d.shortName ?? ''
    bilingual = !!d.bilingual
    renameValue = s.name ?? s.suggestedName
    domainInput = s.customDomain?.hostname ?? ''
    nameCheck = { state: 'idle' }
    template = d.template === 'editorial' ? 'sampul' : d.template === 'lembaga' ? (s.family === 'adat' ? 'tanah' : 'kampus') : d.template
    primary = d.theme.primary
    accent = d.theme.accent
    fonts = d.theme.fonts
    blocks = d.blocks.map((b) => {
      const n = d.navigation?.find((x) => x.block === b.id)
      return {
        ...b,
        images: b.images ? [...b.images] : undefined,
        items: b.items ? b.items.map((item) => ({ ...item })) : undefined,
        nav: !!n,
        navLabel: n?.label ?? b.title ?? label(b.type),
      }
    })
    const expected = s.choices.defaultBlocksByTemplate?.[template]
    customOrder = expected ? blocks.map((b) => b.type).join(',') !== expected.join(',') : false
    keptOrderNote = false
    cover = s.sources.cover
    shown = s.sources.shownCommunities ? [...s.sources.shownCommunities] : null
    dirty = false
  }
  function selectTemplate(nextId: string) {
    template = nextId
    const nextOrder = st?.choices.defaultBlocksByTemplate?.[nextId]
    if (nextOrder && !customOrder) {
      const byType = new Map(blocks.map((b) => [b.type, b]))
      const rebuilt: (Block & { nav: boolean; navLabel: string })[] = []
      for (const type of nextOrder) {
        const existing = byType.get(type)
        if (existing) {
          rebuilt.push(existing)
          byType.delete(type)
        } else {
          rebuilt.push({
            id: type === 'hero' ? 'pembuka' : type,
            type,
            nav: ['wilayah', 'tentang', 'acara', 'kegiatan', 'kontak'].includes(type),
            navLabel: label(type),
            ...(type === 'galeri' ? { images: [] } : {}),
            ...(type === 'kegiatan' || type === 'acara' ? { limit: 6 } : {}),
            ...(type === 'hero' ? { image: 'cover' as const } : {}),
          })
        }
      }
      for (const leftover of byType.values()) rebuilt.push(leftover)
      blocks = rebuilt
      keptOrderNote = false
    } else if (customOrder) {
      keptOrderNote = true
    }
    touch()
  }
  async function load() {
    error = ''
    try {
      fill(await request<State>('/v1/groups/' + groupId + '/situs/state'))
    } catch (e) {
      error = e instanceof Error ? e.message : m.se_load_failed()
    }
  }
  $effect(() => {
    void groupId
    void auth.actor?.id
    untrack(() => void load())
  })
  // Live unified namespace check (Situs + ETNOS accounts) while choosing a short name.
  $effect(() => {
    const current = cleanName
    const locked = !st || st.active || !st.canManage
    const savedName = st?.name ?? null
    if (locked || !current || current === savedName) {
      nameCheck = { state: 'idle' }
      return
    }
    nameCheck = { state: 'checking' }
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const res = await request<{ ok: boolean; available: boolean; reason?: string }>(
          '/v1/situs/available?name=' + encodeURIComponent(current) + '&groupId=' + encodeURIComponent(groupId),
        )
        if (cancelled) return
        nameCheck = res.available ? { state: 'available' } : { state: 'taken', reason: res.reason }
      } catch (e) {
        if (cancelled) return
        nameCheck = { state: 'error', reason: e instanceof Error ? e.message : m.se_name_check_failed() }
      }
    }, 280)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  })
  const touch = () => (dirty = true)
  function pickSuggested(candidate: string) {
    name = candidate
    touch()
  }
  function config(): Config {
    const clean = blocks.map(({ nav: _n, navLabel: _l, ...b }) => {
      const out: Block = { id: b.id, type: b.type }
      if (b.title?.trim()) out.title = b.title.trim()
      if (b.type === 'hero') {
        if (b.text?.trim()) out.text = b.text.trim()
        out.image = b.image ?? 'cover'
      }
      if (b.type === 'kegiatan' || b.type === 'acara') out.limit = b.limit ?? 6
      if (b.type === 'galeri') out.images = b.images ?? []
      if (b.type === 'tautan') {
        out.items = (b.items ?? [])
          .filter((item) => item.label.trim() && item.url.trim())
          .slice(0, 12)
          .map((item) => ({
            label: item.label.trim().slice(0, 80),
            url: item.url.trim().slice(0, 2048),
            ...(item.note?.trim() ? { note: item.note.trim().slice(0, 140) } : {}),
            ...(item.primary ? { primary: true } : {}),
          }))
      }
      return out
    })
    return {
      version: 1,
      ...(shortName.trim() ? { shortName: shortName.trim().slice(0, 16) } : {}),
      ...(bilingual ? { bilingual: true } : {}),
      pages: ['karya', 'pustaka', 'kontak'],
      template,
      theme: {
        primary,
        ...(accent ? { accent } : {}),
        ...(fonts ? { fonts } : {}),
      },
      navigation: blocks.filter((b) => b.nav && b.type !== 'hero').map((b) => ({ block: b.id, label: (b.navLabel || label(b.type)).trim().slice(0, 30) })),
      blocks: clean,
    }
  }
  async function copyDns(key: string, value: string) {
    if (!value) return
    try {
      await navigator.clipboard.writeText(value)
      copiedDns = key
      setTimeout(() => {
        if (copiedDns === key) copiedDns = ''
      }, 1800)
    } catch {
      notify(value)
    }
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return
    busy = true
    problem = ''
    try {
      await fn()
    } catch (e) {
      problem = e instanceof Error ? e.message : m.se_failed()
    } finally {
      busy = false
    }
  }
  const saveNow = async () => {
    const body: Record<string, unknown> = { config: config(), cover, communities: shown }
    if (!st?.active) body.name = cleanName
    fill(await request<State>('/v1/groups/' + groupId + '/situs', body))
    frameKey++
  }
  const save = () => run(async () => { await saveNow(); notify(m.se_saved()) })
  const publish = () =>
    run(async () => {
      if (dirty || !st?.saved) await saveNow()
      fill(await request<State>('/v1/groups/' + groupId + '/situs/publish', {}))
      view = 'published'
      frameKey++
      notify(m.se_published_toast())
    })
  const unpublish = () => {
    if (!confirm(m.se_unpublish() + '?')) return
    void run(async () => {
      fill(await request<State>('/v1/groups/' + groupId + '/situs/unpublish', {}))
      view = 'draft'
      frameKey++
      notify(m.se_unpublished())
    })
  }
  const setActive = (active: boolean) =>
    run(async () => {
      patchMeta(await request<State>('/v1/groups/' + groupId + '/situs/active', { active }))
      notify(active ? m.se_activated() : m.se_deactivated())
    })
  const renameAddress = () =>
    run(async () => {
      patchMeta(await request<State>('/v1/groups/' + groupId + '/situs/rename', { name: renameValue.trim().toLowerCase() }))
      frameKey++
      notify(m.se_renamed())
    })
  const connectDomain = () =>
    run(async () => {
      patchMeta(await request<State>('/v1/groups/' + groupId + '/situs/domain', { hostname: domainInput.trim().toLowerCase() }))
      notify(m.se_domain_connected())
    })
  const checkDomain = () =>
    run(async () => {
      patchMeta(await request<State>('/v1/groups/' + groupId + '/situs/domain/check', {}))
      notify(m.se_domain_checked())
    })
  const removeDomain = () => {
    if (!confirm(m.se_domain_remove() + '?')) return
    void run(async () => {
      patchMeta(await request<State>('/v1/groups/' + groupId + '/situs/domain/remove', {}))
      notify(m.se_domain_removed())
    })
  }
  const restore = (version: number) => {
    if (dirty && !confirm(m.se_dirty() + '?')) return
    void run(async () => {
      fill(await request<State>('/v1/groups/' + groupId + '/situs/restore', { version }))
      view = 'draft'
      frameKey++
      notify(m.se_restored({ n: version }))
    })
  }
  const download = (file: string, text: string) => {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/yaml' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: file })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const exportFiles = () =>
    run(async () => {
      const f = await request<{ name: string; situs: string; lembaga: string }>('/v1/groups/' + groupId + '/situs/export')
      download('situs.yaml', f.situs)
      download('lembaga.yaml', f.lembaga)
    })
  function move(i: number, by: number) {
    const j = i + by
    if (j < 0 || j >= blocks.length) return
    const next = [...blocks]
    ;[next[i], next[j]] = [next[j], next[i]]
    blocks = next
    customOrder = true
    touch()
  }
  function add(type: string) {
    blocks = [
      ...blocks,
      {
        id: type,
        type,
        nav: false,
        navLabel: label(type),
        ...(type === 'galeri' ? { images: [] } : {}),
        ...(type === 'kegiatan' || type === 'acara' ? { limit: 6 } : {}),
        ...(type === 'hero' ? { image: 'cover' as const } : {}),
        ...(type === 'tautan' ? { items: [{ label: '', url: 'https://', note: '', primary: true }] } : {}),
      },
    ]
    open = type
    customOrder = true
    touch()
  }
  function addLinkItem(b: Block) {
    const items = b.items ? [...b.items] : []
    if (items.length >= 12) return
    items.push({ label: '', url: 'https://', note: '', primary: items.length === 0 })
    b.items = items
    touch()
  }
  function removeLinkItem(b: Block, idx: number) {
    b.items = (b.items ?? []).filter((_, j) => j !== idx)
    touch()
  }
  function toggleImage(b: Block, id: string) {
    const ref = 'media:' + id
    b.images = b.images?.includes(ref) ? b.images.filter((x) => x !== ref) : [...(b.images ?? []), ref].slice(0, 24)
    touch()
  }
  function toggleCommunity(id: string) {
    const all = st?.sources.communities.map((c) => c.id) ?? []
    const now = shown ?? all
    shown = now.includes(id) ? now.filter((x) => x !== id) : [...now, id]
    if (shown.length === all.length && all.every((x) => shown!.includes(x))) shown = null
    touch()
  }
  const hint: Record<string, string> = {
    hero: m.se_hint_hero(),
    wilayah: m.se_hint_wilayah(),
    tentang: m.se_hint_about(),
    acara: m.se_hint_acara(),
    kegiatan: m.se_hint_activity(),
    galeri: m.se_hint_gallery(),
    publikasi: m.se_hint_publications(),
    komunitas: m.se_hint_communities(),
    kios: m.se_hint_kios(),
    tautan: m.se_tautan_hint(),
    kontak: m.se_hint_contact(),
  }
  function readyLabel(item: ReadinessItem): string {
    if (item.key === 'logo') return m.se_ready_logo()
    if (item.key === 'about') return m.se_ready_about()
    if (item.key === 'contacts') return m.se_ready_contacts()
    if (item.key === 'place') return m.se_ready_place()
    if (item.key === 'shortName') return m.se_ready_short_name()
    if (item.key === 'photos') return m.se_ready_photos({ have: Math.min(item.have ?? 0, item.need ?? 3), need: item.need ?? 3 })
    return m.se_ready_event({ have: Math.min(item.have ?? 0, item.need ?? 1), need: item.need ?? 1 })
  }
  function readyAction(item: ReadinessItem): { href: string; label: string } {
    const firstCommunity = st?.sources.communities[0]?.id
    if ((item.key === 'photos' || item.key === 'event') && firstCommunity) {
      return { href: '/communities/' + firstCommunity, label: m.se_ready_open_community() }
    }
    return { href: '/groups/' + (st?.group.id ?? groupId), label: m.se_ready_edit_profile() }
  }
</script>

{#if error}<div class="etnos-card"><h1>{m.se_unavailable()}</h1><p role="alert" class="cx-hint">{error}</p><Button variant="outline" href={'/groups/' + groupId}>{m.se_back()}</Button></div>
{:else if !st}<ContentSkeleton />
{:else}
  <div class="se">
    <header class="se-head">
      <a class="se-back" href={'/groups/' + st.group.id}><ArrowLeft size={16} aria-hidden="true" />{st.group.title}</a>
      <div class="se-title">
        <h1>{m.se_title()}</h1>
        <span class="se-status" class:live={!!st.published}>{status}</span>
      </div>
      <p class="se-lede">{m.se_lede()}</p>
      {#if st.published && st.name}
        <div class="se-links">
          <a class="se-address" href={'/situs/' + st.name} target="_blank" rel="noreferrer"><Globe size={15} aria-hidden="true" />{st.name}.{rootHost}<ExternalLink size={13} aria-hidden="true" /></a>
          {#if st.customDomain?.status === 'active'}
            <a class="se-address" href={'https://' + st.customDomain.hostname + '/'} target="_blank" rel="noreferrer"><Globe size={15} aria-hidden="true" />{st.customDomain.hostname}<ExternalLink size={13} aria-hidden="true" /></a>
          {/if}
        </div>
      {/if}
    </header>

    {#if st.canActivate}
      <section class="se-operator" aria-labelledby={uid + '-op'}>
        <div class="se-op-row">
          <label class="se-switch">
            <Switch checked={st.active} disabled={busy || !st.saved} onCheckedChange={(v) => setActive(v)} aria-labelledby={uid + '-op'} />
            <span><strong id={uid + '-op'}>{m.se_switch()}</strong><small>{st.saved ? m.se_switch_hint() : m.se_no_draft()}</small></span>
          </label>
          {#if st.published}<Button variant="ghost" size="sm" disabled={busy} onclick={unpublish}>{m.se_unpublish()}</Button>{/if}
        </div>
        {#if st.active && st.saved}
          <div class="se-op-rename">
            <Label for={uid + '-op-rename'}>{m.se_rename_label()}</Label>
            <div class="se-op-rename-row">
              <div class="se-name">
                <Input id={uid + '-op-rename'} bind:value={renameValue} maxlength={20} autocomplete="off" spellcheck="false" />
                <span class="se-suffix" aria-hidden="true">.{rootHost}</span>
              </div>
              <Button variant="outline" size="sm" disabled={busy || !renameValue.trim() || renameValue.trim().toLowerCase() === st.name} onclick={renameAddress}>{m.se_rename_btn()}</Button>
            </div>
          </div>
        {/if}
      </section>
    {/if}
    {#if !st.active && st.canManage}<p class="se-note" role="status">{m.se_not_active({ host })}</p>{/if}

    <div class="se-panes" role="tablist" aria-label={m.se_title()}>
      <button role="tab" aria-selected={pane === 'edit'} onclick={() => (pane = 'edit')}>{m.se_edit()}</button>
      <button role="tab" aria-selected={pane === 'preview'} onclick={() => (pane = 'preview')}>{m.se_preview()}</button>
    </div>

    <div class="se-grid">
      <div class="se-form" class:hide={pane !== 'edit'}>
        {#if st.canManage}
          {#if st.readiness}
            {@const rd = st.readiness}
            <section class="se-ready" class:complete={rd.ready} aria-labelledby={uid + '-ready'}>
              <div class="se-op-row">
                <h2 id={uid + '-ready'}>{m.se_ready_title()}</h2>
                <span class="se-status" class:live={rd.ready}>{m.se_ready_count({ done: rd.done, total: rd.total })}</span>
              </div>
              <p class="se-hint">{rd.ready ? m.se_ready_all() : m.se_ready_hint()}</p>
              {#if !rd.ready}
                <ul class="se-ready-list">
                  {#each rd.items as item (item.key)}
                    {@const act = readyAction(item)}
                    <li class:done={item.done}>
                      <span class="se-ready-dot" aria-hidden="true">{#if item.done}<Check size={12} />{/if}</span>
                      <span class="se-ready-text">{readyLabel(item)}</span>
                      {#if !item.done}<a class="se-ready-link" href={act.href}>{act.label}</a>{/if}
                    </li>
                  {/each}
                </ul>
              {/if}
            </section>
          {/if}

          <section class="se-sec" aria-labelledby={uid + '-addr'}>
            <h2 id={uid + '-addr'}>{m.se_address()}</h2>
            <div class="se-name">
              <Input id={uid + '-name'} aria-label={m.se_name()} bind:value={name} oninput={touch} maxlength={20} disabled={st.active} autocomplete="off" spellcheck="false" />
              <span class="se-suffix" aria-hidden="true">.{rootHost}</span>
            </div>
            {#if !st.active && nameCheck.state !== 'idle'}
              <p class="se-avail" class:ok={nameCheck.state === 'available'} class:bad={nameCheck.state === 'taken' || nameCheck.state === 'error'} role="status">
                {#if nameCheck.state === 'checking'}{m.se_name_checking()}
                {:else if nameCheck.state === 'available'}{m.se_name_available({ address: cleanName + '.' + rootHost })}
                {:else}{nameCheck.reason ?? m.se_name_check_failed()}{/if}
              </p>
            {/if}
            {#if !st.active && st.suggestedNames?.length}
              <div class="se-suggest">
                <span class="se-hint">{m.se_name_suggestions()}</span>
                <div class="se-add-row">
                  {#each st.suggestedNames as s (s)}
                    <button type="button" class="se-chip" class:active={cleanName === s} onclick={() => pickSuggested(s)}>{s}</button>
                  {/each}
                </div>
              </div>
            {/if}
            <p class="se-hint">{st.active ? m.se_name_locked() : m.se_name_hint({ address: (cleanName || 'nama') + '.' + rootHost })}</p>
          </section>

          {#if st.saved}
            <section class="se-sec" aria-labelledby={uid + '-dom'}>
              <h2 id={uid + '-dom'}>{m.se_domain_title()}</h2>
              <p class="se-hint">{m.se_domain_hint()}</p>
              <div class="se-op-rename-row">
                <Input id={uid + '-domain'} aria-label={m.se_domain_title()} bind:value={domainInput} placeholder={m.se_domain_placeholder()} disabled={!st.active || busy} autocomplete="off" spellcheck="false" />
                <Button variant="outline" size="sm" disabled={!st.active || busy || !domainInput.trim()} onclick={connectDomain}>{m.se_domain_connect()}</Button>
              </div>
              {#if st.customDomain}
                {@const cd = st.customDomain}
                <div class="se-domain-card">
                  <div class="se-op-row">
                    <strong>{cd.hostname}</strong>
                    <span class="se-status" class:live={cd.status === 'active'}>
                      {cd.status === 'active' ? m.se_domain_status_active() : cd.status === 'error' ? m.se_domain_status_error() : m.se_domain_status_pending()}
                    </span>
                  </div>
                  {#if cd.error}<p class="se-problem" role="alert">{cd.error}</p>{/if}
                  {#if !st.customDomainConfigured}<p class="se-hint">{m.se_domain_unconfigured()}</p>{/if}
                  <div class="se-dns">
                    <span class="se-label">{m.se_domain_dns_title()}</span>
                    <div class="se-dns-step">
                      <p class="se-hint">{m.se_dns_step1()}</p>
                      <div class="se-dns-row">
                        <span><small>CNAME · {m.se_dns_name()}</small><code>{cd.hostname}</code></span>
                        <Button type="button" variant="outline" size="sm" onclick={() => copyDns('cname-name', cd.hostname)}>
                          {#if copiedDns === 'cname-name'}<Check size={13} />{m.se_copied()}{:else}<Copy size={13} />{m.se_copy()}{/if}
                        </Button>
                      </div>
                      <div class="se-dns-row">
                        <span><small>CNAME · {m.se_dns_value()}</small><code>{cd.cnameTarget}</code></span>
                        <Button type="button" variant="outline" size="sm" onclick={() => copyDns('cname-val', cd.cnameTarget)}>
                          {#if copiedDns === 'cname-val'}<Check size={13} />{m.se_copied()}{:else}<Copy size={13} />{m.se_copy()}{/if}
                        </Button>
                      </div>
                    </div>
                    {#if cd.txtName && cd.txtValue}
                      <div class="se-dns-step">
                        <p class="se-hint">{m.se_dns_step2()}</p>
                        <div class="se-dns-row">
                          <span><small>TXT · {m.se_dns_name()}</small><code>{cd.txtName}</code></span>
                          <Button type="button" variant="outline" size="sm" onclick={() => copyDns('txt-name', cd.txtName)}>
                            {#if copiedDns === 'txt-name'}<Check size={13} />{m.se_copied()}{:else}<Copy size={13} />{m.se_copy()}{/if}
                          </Button>
                        </div>
                        <div class="se-dns-row">
                          <span><small>TXT · {m.se_dns_value()}</small><code>{cd.txtValue}</code></span>
                          <Button type="button" variant="outline" size="sm" onclick={() => copyDns('txt-val', cd.txtValue)}>
                            {#if copiedDns === 'txt-val'}<Check size={13} />{m.se_copied()}{:else}<Copy size={13} />{m.se_copy()}{/if}
                          </Button>
                        </div>
                      </div>
                    {/if}
                    <p class="se-hint">{m.se_domain_apex_note()}</p>
                  </div>
                  <div class="se-add-row">
                    {#if st.customDomainConfigured}<Button variant="outline" size="sm" disabled={busy} onclick={checkDomain}>{m.se_domain_check()}</Button>{/if}
                    <Button variant="ghost" size="sm" disabled={busy} onclick={removeDomain}>{m.se_domain_remove()}</Button>
                  </div>
                </div>
              {/if}
            </section>
          {/if}

          <section class="se-sec" aria-labelledby={uid + '-look'}>
            <h2 id={uid + '-look'}>{m.se_look()}</h2>
            {#snippet templateCard(t: TemplateChoice)}
              <button type="button" role="radio" aria-checked={template === t.id} class="se-template" onclick={() => selectTemplate(t.id)}>
                <span class="se-mini" data-t={t.id} style:--pv-bg={activeSwatch?.light ?? '#1f4e8c'} aria-hidden="true">
                  {#if t.id === 'sampul'}
                    <b>{st?.group.title.split(/\s+/)[0] ?? 'etnos'}</b>
                    {#if coverUrl}<img src={coverUrl} alt="" />{:else}<i class="pv-strip"></i>{/if}
                  {:else if t.id === 'poster'}
                    <b class="pv-upper">{previewShort}</b>
                  {:else if t.id === 'tanah'}
                    <b>{previewShort}</b>
                    <i class="pv-map"></i>
                  {:else if t.id === 'pesisir'}
                    <i class="pv-ring"></i>
                    <b>{previewShort}</b>
                  {:else if t.id === 'kampus'}
                    <b class="pv-big">{previewShort}</b>
                  {:else if t.id === 'gereja'}
                    <i class="pv-arch"></i>
                  {:else}
                    <b class="pv-word">{m.se_pv_word()}</b>
                  {/if}
                </span>
                <span><strong>{t.label}</strong><small>{t.note}</small></span>
                {#if template === t.id}<Check size={16} aria-hidden="true" />{/if}
              </button>
            {/snippet}

            {#if recommendedTemplates.length}
              <div class="se-field">
                <span class="se-label">{m.se_recommended_family()}</span>
                <div class="se-templates" role="radiogroup" aria-label={m.se_recommended_family()}>
                  {#each recommendedTemplates as t (t.id)}{@render templateCard(t)}{/each}
                </div>
              </div>
            {/if}

            {#if otherTemplates.length}
              <div class="se-field">
                <span class="se-label">{m.se_other_templates()}</span>
                <div class="se-templates" role="radiogroup" aria-label={m.se_other_templates()}>
                  {#each otherTemplates as t (t.id)}{@render templateCard(t)}{/each}
                </div>
              </div>
            {/if}

            {#if keptOrderNote}<p class="se-hint">{m.se_custom_order_kept()}</p>{/if}
            {#if template === 'bahasa'}
              <p class="se-hint">{st.kamusWordCount ? m.se_bahasa_count({ count: st.kamusWordCount }) : m.se_bahasa_empty()}</p>
            {/if}

            <div class="se-field">
              <Label for={uid + '-short'}>{m.se_short_name()}</Label>
              <Input id={uid + '-short'} bind:value={shortName} oninput={touch} maxlength={16} placeholder={m.se_short_name_placeholder()} autocomplete="off" />
              <p class="se-hint">{m.se_short_name_hint()}</p>
            </div>

            <label class="se-switch se-bilingual">
              <Switch checked={bilingual} onCheckedChange={(v) => { bilingual = v; if (!v) previewLang = 'id'; touch() }} />
              <span><strong>{m.se_bilingual_label()}</strong></span>
            </label>

            <div class="se-field">
              <span class="se-label" id={uid + '-primary'}>{m.se_primary()}</span>
              <div class="se-swatches" role="radiogroup" aria-labelledby={uid + '-primary'}>
                {#each st.choices.palette as p (p.id)}
                  {@const on = primary === p.id}
                  <button type="button" role="radio" aria-checked={on} aria-label={p.label} title={p.label} class="se-swatch" style:--sw-l={p.light} style:--sw-d={p.dark} onclick={() => { primary = p.id; touch() }}>{#if on}<Check size={14} aria-hidden="true" />{/if}</button>
                {/each}
              </div>
              <p class="se-hint">{m.se_color_hint()}</p>
            </div>
          </section>

          <section class="se-sec" aria-labelledby={uid + '-blocks'}>
            <h2 id={uid + '-blocks'}>{m.se_blocks()}</h2>
            <p class="se-hint">{m.se_blocks_hint()}</p>
            <ol class="se-blocks">
              {#each blocks as b, i (b.id)}
                <li class="se-block" class:open={open === b.id}>
                  <div class="se-block-row">
                    <button type="button" class="se-block-name" aria-expanded={open === b.id} onclick={() => { open = open === b.id ? null : b.id; previewSubpage = '' }}>
                      <strong>{b.title?.trim() || label(b.type)}</strong><small>{hint[b.type]}</small>
                    </button>
                    <div class="se-block-tools">
                      <Button variant="ghost" size="icon" aria-label={m.se_up({ name: label(b.type) })} disabled={i === 0} onclick={() => move(i, -1)}><ArrowUp size={16} /></Button>
                      <Button variant="ghost" size="icon" aria-label={m.se_down({ name: label(b.type) })} disabled={i === blocks.length - 1} onclick={() => move(i, 1)}><ArrowDown size={16} /></Button>
                      <Button variant="ghost" size="icon" aria-label={m.se_remove({ name: label(b.type) })} disabled={blocks.length === 1} onclick={() => { blocks = blocks.filter((x) => x.id !== b.id); customOrder = true; touch() }}><X size={16} /></Button>
                    </div>
                  </div>
                  {#if open === b.id}
                    <div class="se-block-body">
                      <Label for={uid + b.id + '-t'}>{m.se_block_title()}</Label>
                      <Input id={uid + b.id + '-t'} bind:value={b.title} oninput={touch} maxlength={80} placeholder={b.type === 'hero' ? st.group.title : label(b.type)} />
                      {#if b.type === 'hero'}
                        <Label for={uid + b.id + '-x'}>{m.se_line()}</Label>
                        <Textarea id={uid + b.id + '-x'} bind:value={b.text} oninput={touch} rows={2} maxlength={300} placeholder={m.se_line_placeholder()} />
                        <Label for={uid + b.id + '-i'}>{m.se_image()}</Label>
                        <Choice id={uid + b.id + '-i'} value={b.image ?? 'cover'} onchange={(v) => { b.image = v as Block['image']; touch() }} items={[{ value: 'cover', label: m.se_cover() }, { value: 'logo', label: 'Logo' }, { value: 'none', label: m.se_no_image() }]} />
                        {#if (b.image ?? 'cover') === 'cover'}
                          <span class="se-label">{m.se_cover()}</span>
                          {#if st.sources.pictures.length}<div class="se-pics" role="radiogroup" aria-label={m.se_cover()}>
                              {#each st.sources.pictures as p (p.id)}<button type="button" role="radio" aria-checked={cover === p.id} class="se-pic" onclick={() => { cover = cover === p.id ? null : p.id; touch() }}><img src={p.url} alt={p.alt} loading="lazy" />{#if cover === p.id}<span class="se-tick"><Check size={14} /></span>{/if}</button>{/each}
                            </div>{:else}<p class="se-hint">{m.se_no_photos_cover()}</p>{/if}
                        {/if}
                      {:else if b.type === 'wilayah'}
                        <p class="se-hint">{m.se_wilayah_hint()}</p>
                      {:else if b.type === 'acara'}
                        <Label for={uid + b.id + '-n'}>{m.se_event_count()}</Label>
                        <Choice id={uid + b.id + '-n'} value={String(b.limit ?? 6)} onchange={(v) => { b.limit = Number(v); touch() }} items={[3, 6, 9, 12].map((n) => ({ value: String(n), label: m.se_latest({ n }) }))} />
                        <p class="se-hint">{m.se_events_hint()}</p>
                      {:else if b.type === 'kegiatan'}
                        <Label for={uid + b.id + '-n'}>{m.se_post_count()}</Label>
                        <Choice id={uid + b.id + '-n'} value={String(b.limit ?? 6)} onchange={(v) => { b.limit = Number(v); touch() }} items={[3, 6, 9, 12].map((n) => ({ value: String(n), label: m.se_latest({ n }) }))} />
                        <p class="se-hint">{st.sources.posts ? m.se_posts_hint() : m.se_no_posts()}</p>
                      {:else if b.type === 'galeri'}
                        <span class="se-label">{m.se_pick_photos({ count: b.images?.length ?? 0 })}</span>
                        {#if st.sources.pictures.length}<div class="se-pics" role="group" aria-label={m.se_gallery()}>
                            {#each st.sources.pictures as p (p.id)}{@const on = b.images?.includes('media:' + p.id)}<button type="button" aria-pressed={on} class="se-pic" onclick={() => toggleImage(b, p.id)}><img src={p.url} alt={p.alt} loading="lazy" />{#if on}<span class="se-tick"><Check size={14} /></span>{/if}</button>{/each}
                          </div>{:else}<p class="se-hint">{m.se_no_photos()}</p>{/if}
                      {:else if b.type === 'komunitas'}
                        <span class="se-label">{m.se_communities()}</span>
                        {#if st.sources.communities.length}<div class="se-checks">
                            {#each st.sources.communities as c (c.id)}<label class="se-check"><input type="checkbox" checked={(shown ?? st.sources.communities.map((x) => x.id)).includes(c.id)} onchange={() => toggleCommunity(c.id)} /><span>{c.title}</span></label>{/each}
                          </div>
                          <p class="se-hint">{m.se_communities_hint()}</p>
                        {:else}<p class="se-hint">{m.se_no_communities()}</p>{/if}
                      {:else if b.type === 'kios'}
                        <p class="se-hint">{st.sources.kios ? m.se_kios_open() : m.se_kios_closed()}</p>
                      {:else if b.type === 'tautan'}
                        <div class="se-tautan-list">
                          {#each b.items ?? [] as item, idx (idx)}
                            <div class="se-tautan-item">
                              <div class="se-tautan-head">
                                <Input aria-label={m.se_tautan_label()} bind:value={item.label} oninput={touch} maxlength={80} placeholder={m.se_tautan_label()} />
                                <Button type="button" variant="ghost" size="icon" aria-label={m.se_remove({ name: item.label || m.se_tautan_label() })} onclick={() => removeLinkItem(b, idx)}><X size={15} /></Button>
                              </div>
                              <Input aria-label={m.se_tautan_url()} type="url" bind:value={item.url} oninput={touch} maxlength={2048} placeholder="https://" />
                              <Input aria-label={m.se_tautan_note()} bind:value={item.note} oninput={touch} maxlength={140} placeholder={m.se_tautan_note()} />
                              <label class="se-check">
                                <Switch checked={!!item.primary} onCheckedChange={(v) => { item.primary = v; touch() }} />
                                <span>{m.se_tautan_primary()}</span>
                              </label>
                            </div>
                          {/each}
                          {#if (b.items?.length ?? 0) < 12}
                            <Button type="button" variant="outline" size="sm" onclick={() => addLinkItem(b)}><Plus size={14} />{m.se_tautan_add()}</Button>
                          {/if}
                        </div>
                      {/if}
                      {#if b.type !== 'hero'}<label class="se-check"><input type="checkbox" bind:checked={b.nav} onchange={touch} /><span>{m.se_nav()}</span></label>
                        {#if b.nav}<Input aria-label={m.se_nav_label()} bind:value={b.navLabel} oninput={touch} maxlength={30} />{/if}{/if}
                    </div>
                  {/if}
                </li>
              {/each}
            </ol>
            {#if missingTypes.length}<div class="se-add">
                <span class="se-label">{m.se_add_block()}</span>
                <div class="se-add-row">{#each missingTypes as t (t.type)}<button type="button" class="se-chip" onclick={() => add(t.type)}><Plus size={14} aria-hidden="true" />{t.label}</button>{/each}</div>
              </div>{/if}
          </section>

          {#if problem}<p class="se-problem" role="alert">{problem}</p>{/if}
          <div class="se-actions">
            <span class="se-dirty" aria-live="polite">{dirty ? m.se_dirty() : st.saved ? m.se_draft_saved() : ''}</span>
            <Button variant="outline" disabled={saveBlocked} onclick={save}>{m.se_save()}</Button>
            <Button disabled={saveBlocked || !st.active} onclick={publish}>{st.published ? m.se_publish_new() : m.se_publish()}</Button>
          </div>

          <section class="se-sec" aria-labelledby={uid + '-ver'}>
            <h2 id={uid + '-ver'}>{m.se_versions()}</h2>
            {#if st.versions.length}<ul class="se-versions">
                {#each st.versions as v (v.version)}<li>
                    <span><strong>{m.se_version({ n: v.version })}</strong>{#if st.published === v.version}<span class="se-tag">{m.se_live()}</span>{/if}<small>{new Date(v.created).toLocaleDateString(intlLocale(), { day: 'numeric', month: 'long', year: 'numeric' })}{v.by ? ' ' + m.se_by({ name: v.by }) : ''}</small></span>
                    <Button variant="ghost" size="sm" disabled={busy} onclick={() => restore(v.version)}><RotateCcw size={14} />{m.se_restore()}</Button>
                  </li>{/each}
              </ul>
              {#if st.published}<div class="se-row-end"><Button variant="ghost" size="sm" disabled={busy} onclick={unpublish}>{m.se_unpublish()}</Button></div>{/if}
            {:else}<p class="se-hint">{m.se_versions_hint()}</p>{/if}
          </section>

          <section class="se-sec" aria-labelledby={uid + '-exp'}>
            <h2 id={uid + '-exp'}>{m.se_download_title()}</h2>
            <p class="se-hint">{m.se_download_hint()}</p>
            <Button variant="outline" disabled={busy} onclick={exportFiles}><Download size={15} />{m.se_download()}</Button>
          </section>
        {:else}<p class="se-hint">{m.se_stewards_only()}</p>{/if}
      </div>

      <div class="se-preview" class:hide={pane !== 'preview'}>
        <div class="se-preview-bar">
          <div class="se-seg" role="radiogroup" aria-label={m.se_showing()}>
            <button type="button" role="radio" aria-checked={view === 'draft'} onclick={() => (view = 'draft')}>{m.se_draft_tab()}</button>
            <button type="button" role="radio" aria-checked={view === 'published'} disabled={!st.published} onclick={() => (view = 'published')}>{m.se_live_tab()}</button>
          </div>
          <span class="se-hint">{view === 'draft' ? (dirty ? m.se_save_to_see() : m.se_last_saved()) : m.se_visitors()}</span>
          {#if bilingual}
            <div class="se-seg" role="radiogroup" aria-label={m.se_preview_lang()}>
              <button type="button" role="radio" aria-checked={previewLang === 'id'} onclick={() => (previewLang = 'id')}>ID</button>
              <button type="button" role="radio" aria-checked={previewLang === 'en'} onclick={() => (previewLang = 'en')}>EN</button>
            </div>
          {/if}
          {#if previewUrl}<a class="se-open" href={previewUrl} target="_blank" rel="noreferrer" aria-label={m.se_new_tab()}><Eye size={16} /></a>{/if}
        </div>
        <div class="se-preview-nav" role="tablist" aria-label={m.se_showing()}>
          <button type="button" role="tab" aria-selected={previewSubpage === ''} onclick={() => (previewSubpage = '')}>{m.se_subpage_home()}</button>
          <button type="button" role="tab" aria-selected={previewSubpage === 'karya'} onclick={() => (previewSubpage = 'karya')}>{m.se_subpage_karya()}</button>
          <button type="button" role="tab" aria-selected={previewSubpage === 'pustaka'} onclick={() => (previewSubpage = 'pustaka')}>{m.se_subpage_pustaka()}</button>
          <button type="button" role="tab" aria-selected={previewSubpage === 'kontak'} onclick={() => (previewSubpage = 'kontak')}>{m.se_subpage_kontak()}</button>
        </div>
        {#if previewSrc && (st.saved || view === 'published')}
          {#key previewSrc}<iframe title={view === 'draft' ? m.se_preview_draft() : m.se_preview_live()} src={previewSrc} loading="lazy"></iframe>{/key}
        {:else}<div class="se-empty"><p>{m.se_save_first()}</p></div>{/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .se { --gutter: 24px; padding: 20px var(--gutter) 40px; container: se / inline-size; }
  .se-head { display: grid; gap: 10px; padding-bottom: 20px; }
  .se-back { display: inline-flex; align-items: center; gap: 6px; width: fit-content; min-height: 32px; font-size: 14px; color: var(--muted-foreground); text-decoration: none; }
  .se-back:hover { color: var(--foreground); }
  .se-title { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; }
  h1 { margin: 0; font-size: 26px; font-weight: 800; letter-spacing: -0.02em; }
  .se-status { display: inline-flex; align-items: center; min-height: 28px; padding: 0 12px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--foreground) 6%, transparent); font-size: 13px; font-weight: 600; color: var(--muted-foreground); }
  .se-status.live { background: color-mix(in oklab, var(--brand) 14%, transparent); color: var(--foreground); }
  .se-lede { margin: 0; font-size: 15px; line-height: 1.55; max-width: 64ch; color: color-mix(in oklab, var(--foreground) 82%, transparent); }
  .se-links { display: flex; flex-wrap: wrap; gap: 8px 16px; }
  .se-address { display: inline-flex; align-items: center; gap: 6px; width: fit-content; font-size: 14.5px; font-weight: 600; color: var(--foreground); text-underline-offset: 3px; }
  .se-domain-card { display: grid; gap: 10px; padding: 14px 16px; border-radius: var(--r-card); background: color-mix(in oklab, var(--foreground) 3%, transparent); box-shadow: inset 0 0 0 1px var(--border); }
  .se-ready { display: grid; gap: 10px; padding: 14px 16px; margin-bottom: 16px; border-radius: var(--r-card); background: color-mix(in oklab, var(--foreground) 3%, transparent); box-shadow: inset 0 0 0 1px var(--border); }
  .se-ready.complete { background: color-mix(in oklab, var(--brand) 7%, transparent); }
  .se-ready h2 { margin: 0; font-size: 16px; font-weight: 750; letter-spacing: -0.01em; }
  .se-ready-list { display: grid; gap: 8px; margin: 2px 0 0; padding: 0; list-style: none; }
  .se-ready-list li { display: flex; align-items: center; gap: 10px; font-size: 14px; line-height: 1.4; }
  .se-ready-list li.done .se-ready-text { color: var(--muted-foreground); }
  .se-ready-dot { display: grid; place-items: center; flex: none; width: 20px; height: 20px; border-radius: var(--r-pill); border: 1.5px solid var(--border); color: var(--background); }
  .se-ready-list li.done .se-ready-dot { border-color: var(--brand); background: var(--brand); }
  .se-ready-text { flex: 1; min-width: 0; }
  .se-ready-link { flex: none; font-size: 13px; font-weight: 600; color: var(--foreground); text-underline-offset: 3px; }
  .se-dns { display: grid; gap: 10px; }
  .se-dns-step { display: grid; gap: 6px; padding-top: 8px; border-top: 1px solid var(--border); }
  .se-dns-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .se-dns-row > span { display: grid; gap: 2px; min-width: 0; }
  .se-dns-row small { font-size: 12px; color: var(--muted-foreground); }
  .se-dns-row code { font-size: 12.5px; word-break: break-all; color: var(--foreground); }
  .se-bilingual { padding: 8px 0 4px; align-items: center; }
  .se-tautan-list { display: grid; gap: 10px; }
  .se-tautan-item { display: grid; gap: 8px; padding-top: 10px; border-top: 1px solid var(--border); }
  .se-tautan-item:first-child { padding-top: 0; border-top: 0; }
  .se-tautan-head { display: flex; align-items: center; gap: 6px; }
  .se-tautan-head :global(input) { flex: 1; min-width: 0; }
  .se-operator { display: grid; gap: 12px; padding: 14px 16px; margin-bottom: 16px; border-radius: var(--r-card); background: color-mix(in oklab, var(--foreground) 3%, transparent); box-shadow: inset 0 0 0 1px var(--border); }
  .se-op-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
  .se-op-rename { display: grid; gap: 8px; padding-top: 12px; border-top: 1px solid var(--border); }
  .se-op-rename-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .se-op-rename-row .se-name { flex: 1 1 220px; }
  .se-switch { display: flex; gap: 12px; align-items: flex-start; cursor: pointer; max-width: 62ch; }
  .se-switch span { display: grid; gap: 2px; }
  .se-switch strong { font-size: 15px; font-weight: 650; }
  .se-switch small { font-size: 13.5px; line-height: 1.45; color: var(--muted-foreground); }
  .se-note { margin: 0 0 16px; padding: 12px 16px; border-radius: var(--r-card); background: color-mix(in oklab, var(--brand) 9%, transparent); font-size: 14.5px; line-height: 1.5; max-width: 72ch; }
  .se-panes { display: none; }
  .se-grid { display: grid; gap: 28px; }
  @container se (min-width: 980px) { .se-grid { grid-template-columns: minmax(360px, 440px) minmax(0, 1fr); align-items: start; } }
  .se-sec { display: grid; gap: 10px; justify-items: stretch; padding: 22px 0; border-top: 1px solid var(--border); }
  .se-sec h2 { margin: 0 0 2px; font-size: 17px; font-weight: 750; letter-spacing: -0.01em; }
  .se-hint { margin: 0; font-size: 13.5px; line-height: 1.45; color: var(--muted-foreground); }
  .se-label { font-size: 14px; font-weight: 500; }
  .se-field { display: grid; gap: 8px; margin-top: 6px; }
  .se-name { display: flex; align-items: center; border: 1px solid var(--input, var(--border)); border-radius: var(--r-field); padding-right: 12px; background: var(--background); }
  .se-name:focus-within { outline: 2px solid var(--ring, var(--brand)); outline-offset: 1px; }
  .se-suffix { font-size: 14px; color: var(--muted-foreground); white-space: nowrap; }
  .se-name :global(input) { border: 0; box-shadow: none; background: transparent; padding-right: 2px; outline: none; min-width: 0; }
  .se-name :global(input:focus-visible) { box-shadow: none; outline: none; }
  .se-avail { margin: 0; font-size: 13.5px; font-weight: 550; color: var(--muted-foreground); }
  .se-avail.ok { color: var(--brand); }
  .se-avail.bad { color: var(--destructive); }
  .se-suggest { display: grid; gap: 6px; }
  .se-templates { display: grid; gap: 8px; }
  .se-template { display: grid; grid-template-columns: 64px minmax(0, 1fr) 16px; gap: 12px; align-items: center; padding: 12px; border: 1px solid var(--border); border-radius: var(--r-card); background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .se-template:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .se-template[aria-checked='true'] { border-color: var(--foreground); box-shadow: inset 0 0 0 1px var(--foreground); }
  .se-template span:nth-child(2) { display: grid; gap: 2px; }
  .se-template strong { font-size: 15px; font-weight: 700; }
  .se-template small { font-size: 13px; line-height: 1.4; color: var(--muted-foreground); }
  .se-mini { position: relative; display: grid; place-items: center; gap: 2px; width: 64px; height: 48px; padding: 5px; border-radius: var(--r-field); overflow: hidden; background: color-mix(in oklab, var(--foreground) 6%, transparent); color: var(--foreground); }
  .se-mini b { font-size: 9px; font-weight: 800; line-height: 1; letter-spacing: -0.02em; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; z-index: 1; }
  .se-mini img { width: 100%; height: 14px; object-fit: cover; border-radius: 2px; }
  .se-mini .pv-strip { display: block; width: 100%; height: 12px; border-radius: 2px; background: color-mix(in oklab, var(--pv-bg, var(--brand)) 50%, transparent); }
  .se-mini .pv-upper { text-transform: uppercase; font-size: 10px; letter-spacing: 0.01em; }
  .se-mini .pv-big { font-size: 12px; letter-spacing: -0.04em; }
  .se-mini .pv-word { font-size: 14px; font-weight: 700; color: var(--pv-bg, var(--foreground)); }
  .se-mini .pv-map { position: absolute; right: -4px; bottom: -4px; width: 28px; height: 24px; border-radius: 8px 0 0 0; background: color-mix(in oklab, #fff 36%, transparent); }
  .se-mini .pv-ring { width: 20px; height: 20px; border-radius: 999px; border: 2px solid color-mix(in oklab, var(--pv-bg, var(--foreground)) 48%, transparent); box-shadow: inset 0 0 0 3px var(--pv-bg, var(--foreground)); }
  .se-mini .pv-arch { width: 22px; height: 30px; border-radius: 999px 999px 0 0; background: var(--pv-bg, var(--brand)); position: relative; }
  .se-mini .pv-arch::before, .se-mini .pv-arch::after { content: ''; position: absolute; background: var(--background); }
  .se-mini .pv-arch::before { left: 50%; top: 0; bottom: 0; width: 2px; transform: translateX(-50%); }
  .se-mini .pv-arch::after { left: 0; right: 0; top: 48%; height: 2px; }
  .se-mini[data-t='sampul'] { grid-template-rows: auto auto; align-content: center; }
  .se-mini[data-t='poster'], .se-mini[data-t='tanah'], .se-mini[data-t='kampus'] { background: var(--pv-bg, var(--brand)); color: #fff; }
  .se-mini[data-t='tanah'] { align-content: start; justify-items: start; }
  .se-mini[data-t='pesisir'] { grid-template-rows: auto auto; background: color-mix(in oklab, var(--pv-bg, var(--brand)) 12%, var(--background)); }
  .se-swatches { display: flex; flex-wrap: wrap; gap: 8px; }
  .se-swatch { display: grid; place-items: center; width: 40px; height: 40px; border-radius: var(--r-pill); border: 0; background: var(--sw-l); color: #fff; cursor: pointer; box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.12); }
  :global(.dark) .se-swatch { background: var(--sw-d); color: #111; }
  .se-swatch[aria-checked='true'] { outline: 2px solid var(--foreground); outline-offset: 2px; }
  .se-blocks { display: grid; margin: 0; padding: 0; list-style: none; border: 1px solid var(--border); border-radius: var(--r-card); overflow: hidden; }
  .se-block + .se-block { border-top: 1px solid var(--border); }
  .se-block.open { background: color-mix(in oklab, var(--foreground) 2.5%, transparent); }
  .se-block-row { display: flex; align-items: center; gap: 4px; padding-right: 6px; }
  .se-block-name { display: grid; gap: 1px; flex: 1; min-width: 0; padding: 12px 14px; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
  .se-block-name strong { font-size: 15px; font-weight: 650; }
  .se-block-name small { font-size: 12.5px; line-height: 1.35; color: var(--muted-foreground); }
  .se-block-name:focus-visible { outline: 2px solid var(--ring, var(--brand)); outline-offset: -2px; }
  .se-block-tools { display: flex; flex: none; }
  .se-block-body { display: grid; gap: 8px; padding: 4px 14px 16px; }
  .se-pics { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 6px; }
  .se-pic { position: relative; aspect-ratio: 1; padding: 0; border: 0; border-radius: var(--r-field); overflow: hidden; background: var(--muted); cursor: pointer; }
  .se-pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .se-pic[aria-checked='true'], .se-pic[aria-pressed='true'] { outline: 3px solid var(--foreground); outline-offset: -3px; }
  .se-tick { position: absolute; top: 6px; right: 6px; display: grid; place-items: center; width: 22px; height: 22px; border-radius: var(--r-pill); background: var(--foreground); color: var(--background); }
  .se-checks { display: grid; gap: 4px; }
  .se-check { display: flex; align-items: center; gap: 10px; min-height: 40px; font-size: 14.5px; cursor: pointer; }
  .se-check input { width: 18px; height: 18px; accent-color: var(--foreground); }
  .se-add { display: grid; gap: 8px; margin-top: 8px; }
  .se-add-row { display: flex; flex-wrap: wrap; gap: 6px; }
  .se-chip { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 14px; border: 1px dashed var(--border); border-radius: var(--r-pill); background: none; color: inherit; font: inherit; font-size: 13.5px; font-weight: 550; cursor: pointer; }
  .se-chip:hover { border-style: solid; background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .se-chip.active { border-style: solid; border-color: var(--foreground); background: var(--foreground); color: var(--background); }
  .se-actions { position: sticky; bottom: 0; z-index: 2; display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; margin: 0 calc(var(--gutter) * -1); padding: 12px var(--gutter); background: color-mix(in oklab, var(--background) 92%, transparent); backdrop-filter: blur(12px); border-top: 1px solid var(--border); }
  .se-dirty { margin-right: auto; font-size: 13.5px; color: var(--muted-foreground); }
  .se-problem { margin: 0; font-size: 14px; color: var(--destructive); }
  .se-versions { display: grid; margin: 0; padding: 0; list-style: none; }
  .se-versions li { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 0; border-top: 1px solid var(--border); }
  .se-versions li:last-child { border-bottom: 1px solid var(--border); }
  .se-versions li > span { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; }
  .se-versions strong { font-size: 15px; font-weight: 650; }
  .se-versions small { flex-basis: 100%; font-size: 13px; color: var(--muted-foreground); }
  .se-tag { font-size: 12px; font-weight: 600; padding: 2px 8px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--brand) 14%, transparent); }
  .se-row-end { display: flex; justify-content: flex-start; }
  .se-sec > :global(a), .se-sec > :global(button) { justify-self: start; }
  .se-preview { display: grid; gap: 10px; }
  @container se (min-width: 980px) { .se-preview { position: sticky; top: 16px; } }
  .se-preview-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .se-preview-bar .se-hint { flex: 1; }
  .se-preview-nav { display: flex; flex-wrap: wrap; gap: 6px; }
  .se-preview-nav button { min-height: 30px; padding: 0 12px; border: 1px solid var(--border); border-radius: var(--r-pill); background: none; color: var(--muted-foreground); font: inherit; font-size: 13px; font-weight: 550; cursor: pointer; }
  .se-preview-nav button[aria-selected='true'] { border-color: var(--foreground); background: var(--foreground); color: var(--background); }
  .se-seg { display: inline-flex; padding: 3px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--foreground) 6%, transparent); }
  .se-seg button { min-height: 32px; padding: 0 14px; border: 0; border-radius: var(--r-pill); background: none; color: var(--muted-foreground); font: inherit; font-size: 13.5px; font-weight: 600; cursor: pointer; }
  .se-seg button[aria-checked='true'] { background: var(--background); color: var(--foreground); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12); }
  .se-seg button:disabled { opacity: 0.45; cursor: default; }
  .se-open { display: grid; place-items: center; width: 36px; height: 36px; border-radius: var(--r-pill); color: var(--foreground); }
  .se-open:hover { background: color-mix(in oklab, var(--foreground) 6%, transparent); }
  iframe { width: 100%; height: min(78vh, 900px); border: 0; border-radius: var(--r-card); background: var(--muted); box-shadow: inset 0 0 0 1px var(--border), 0 1px 0 var(--border); }
  .se-empty { display: grid; place-items: center; min-height: 240px; border-radius: var(--r-card); border: 1px dashed var(--border); color: var(--muted-foreground); font-size: 14.5px; padding: 24px; text-align: center; }
  @container se (max-width: 979px) {
    .se-panes { position: sticky; top: 0; z-index: 3; display: flex; gap: 22px; margin: 0 calc(var(--gutter) * -1) 8px; padding: 0 var(--gutter); background: var(--background); border-bottom: 1px solid var(--border); }
    .se-panes button { position: relative; min-height: 44px; border: 0; background: none; color: var(--muted-foreground); font: inherit; font-size: 15px; font-weight: 550; cursor: pointer; }
    .se-panes button[aria-selected='true'] { color: var(--foreground); font-weight: 650; }
    .se-panes button[aria-selected='true']::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 3px; border-radius: var(--r-pill); background: var(--brand); }
    .hide { display: none; }
    iframe { height: 72vh; }
  }
  @media (max-width: 767px) {
    .se { padding-bottom: 112px; }
    .se-actions { position: static; margin: 12px 0 0; padding: 14px 0 0; background: none; backdrop-filter: none; }
  }
  @media (max-width: 639px) { .se { --gutter: 16px; padding-top: 12px; } h1 { font-size: 22px; } }
</style>
