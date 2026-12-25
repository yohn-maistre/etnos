<script lang="ts" module>
  import { m } from '../../paraglide/messages.js'
  export type LembagaGroup = {
    id: string
    title: string
    description: string
    kind: 'collective' | 'institution'
    visibility: 'public' | 'hidden-private'
    sponsorship: string
    spaces: import('../../lib/api').Community[]
    hiddenSpaces?: number
    contexts: { id: string; slug: string; title: string; kind: string; facet?: string }[]
    profile?: {
      about: string
      contacts: { label: string; value: string }[]
      website: string
      recognition: { by: string; source: string }[]
      hideCount: boolean
      logo: string | null
    }
    jenis?: { id: string; slug: string; title: string } | null
    entry?: string | null
    canManage?: boolean
    authority?: {
      slug: string
      handle: string
      authorityDid: string
      custodyRing: '1A' | '1B' | '0'
      provisioned: boolean
    }
  }
</script>

<script lang="ts">
  // A lembaga page with two voices (the internal note "one-page-system" §5). m.lb_from() is what the
  // lembaga says about itself, edited by its stewards. m.lb_in_ens() is the entry it claimed, with the reviewed
  // Tentang and facts from the entry API; the lembaga cannot edit it here, only through the normal review. A claim
  // links the two once the node operator approves it. The Kios sits in the rail on wide screens.
  import type { Snippet } from 'svelte'
  import { Globe, LockKeyhole, ArrowUpRight, BookOpen, Pencil, Link2, Check, X, Columns2 } from '@lucide/svelte'
  import * as Dialog from '$lib/components/ui/dialog/index.js'
  import * as Tabs from '$lib/components/ui/tabs/index.js'
  import { Badge } from '$lib/components/ui/badge/index.js'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import { Switch } from '$lib/components/ui/switch/index.js'
  import Choice from '../../components/Choice.svelte'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import KiosBlock from './KiosBlock.svelte'
  import { request, initials, relativeDate, type Auth } from '../../lib/api'
  import { avatarTone } from '../../lib/avatar-tone'
  import { screens } from '../../lib/lazy-screens'
  import { loadEntry, loadIndex, type Entry, type IndexEntry } from '../knowledge/entri'
  import { JENIS } from './lembaga-jenis.ts'
  import { prepareImage } from '../posts/media'

  type Claim = { id: string; group: { id: string; title: string }; entry: string | null; proposal: { title: string; description: string; placeId: string | null } | null; state: string; created: number }
  type Ctx = { id: string; slug: string; title: string; kind: string; facet?: string }
  let { group, auth, onChanged, actions, onCreateOffer }: { group: LembagaGroup; auth: Auth; onChanged: () => void; actions?: Snippet; onCreateOffer?: () => void } = $props()
  const uid = $props.id()

  let lbTab = $state<'profil' | 'pustaka'>('profil'),
    entry = $state<Entry | null>(null),
    claims = $state<Claim[]>([]),
    queue = $state<Claim[]>([]),
    editing = $state(false),
    claiming = $state(false),
    busy = $state(false),
    problem = $state(''),
    contexts = $state<Ctx[]>([]),
    lembagaEntries = $state<IndexEntry[]>([])
  // Edit form
  let about = $state(''),
    jenis = $state(''),
    website = $state(''),
    hideCount = $state(false),
    contactRows = $state<{ label: string; value: string }[]>([]),
    recognitionRows = $state<{ by: string; source: string }[]>([]),
    placeId = $state('')
  // Claim form
  let claimMode = $state<'existing' | 'new'>('new'),
    claimEntry = $state(''),
    claimTitle = $state(''),
    claimDescription = $state(''),
    claimPlace = $state('')

  const profile = $derived(group.profile ?? { about: '', contacts: [], website: '', recognition: [], hideCount: false, logo: null })
  const steward = $derived(!!group.canManage)
  const operator = $derived(!!auth.steward)
  const pending = $derived(claims.find((c) => c.state === 'pending') ?? queue.find((c) => c.group.id === group.id) ?? null)
  const places = $derived(group.contexts.filter((c) => c.kind === 'place' || c.kind === 'region'))
  const placeChoices = $derived(contexts.filter((c) => c.kind === 'place' || c.kind === 'region'))
  const jenisChoices = $derived(JENIS.map((j) => ({ ...j, id: contexts.find((c) => c.slug === j.slug && c.facet === 'institution-kind')?.id ?? '' })).filter((j) => j.id))
  const kindLine = $derived([group.jenis?.title ?? (group.kind === 'institution' ? m.dir_org_fallback() : m.lb_group()), group.visibility === 'public' ? m.er_public() : m.lb_closed()].join(' · '))

  // Situs (§8): the published address for everyone, the state for stewards and the operator.
  let situs = $state<{ name: string | null; published: boolean; active?: boolean; saved?: boolean; canManage: boolean } | null>(null)
  const host = typeof location === 'undefined' ? 'etnos.space' : location.host
  $effect(() => {
    const id = group.id,
      abort = new AbortController()
    void auth.actor?.id
    situs = null
    request<typeof situs>('/v1/groups/' + id + '/situs', undefined, abort.signal, true).then((r) => { if (!abort.signal.aborted) situs = r }).catch(() => {})
    return () => abort.abort()
  })
  $effect(() => {
    const slug = group.entry,
      abort = new AbortController()
    entry = null
    if (slug) loadEntry(slug, abort.signal).then((e) => { if (!abort.signal.aborted) entry = e }).catch(() => {})
    return () => abort.abort()
  })
  $effect(() => {
    const id = group.id,
      mine = steward,
      op = operator
    claims = []
    queue = []
    if (mine) request<Claim[]>('/v1/groups/' + id + '/claims', undefined, undefined, true).then((c) => (claims = c)).catch(() => {})
    if (op) request<Claim[]>('/v1/entry-claims', undefined, undefined, true).then((c) => (queue = c)).catch(() => {})
  })
  async function loadContexts() {
    if (!contexts.length) contexts = await request<Ctx[]>('/v1/contexts', undefined, undefined, true).catch(() => [])
  }
  async function openEdit() {
    problem = ''
    about = profile.about
    website = profile.website
    hideCount = profile.hideCount
    contactRows = profile.contacts.length ? profile.contacts.map((c) => ({ ...c })) : [{ label: '', value: '' }]
    recognitionRows = profile.recognition.map((r) => ({ ...r }))
    jenis = group.jenis?.id ?? ''
    placeId = ''
    editing = true
    await loadContexts()
  }
  async function openClaim() {
    problem = ''
    claimTitle = group.title
    claimDescription = group.description
    claimPlace = places[0]?.id ?? ''
    claimEntry = ''
    claiming = true
    await loadContexts()
    lembagaEntries = (await loadIndex().catch(() => null))?.entries.filter((e) => e.kind === 'lembaga') ?? []
    claimMode = lembagaEntries.length ? 'existing' : 'new'
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return
    busy = true
    problem = ''
    try {
      await fn()
    } catch (e) {
      problem = e instanceof Error ? e.message : m.common_not_saved()
    } finally {
      busy = false
    }
  }
  const saveProfile = () =>
    run(async () => {
      await request('/v1/groups/' + group.id + '/profile', {
        about,
        website: website.trim(),
        hideCount,
        contacts: contactRows.filter((c) => c.label.trim() && c.value.trim()),
        recognition: recognitionRows.filter((r) => r.by.trim() || r.source.trim()),
      })
      if (group.visibility === 'public' && jenis !== (group.jenis?.id ?? '')) await request('/v1/groups/' + group.id + '/jenis', { contextId: jenis || null })
      if (placeId) await request('/v1/groups/' + group.id + '/contexts', { contextId: placeId })
      editing = false
      onChanged()
    })
  const removePlace = (id: string) => run(async () => { await request('/v1/groups/' + group.id + '/contexts', { contextId: id, remove: true }); onChanged() })
  async function pickLogo(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0]
    if (!file) return
    await run(async () => {
      const image = await prepareImage(file, { side: 512, bytes: 120 * 1024 })
      await request('/v1/groups/' + group.id + '/logo', { bytes: image.encoded })
      onChanged()
    })
  }
  const sendClaim = () =>
    run(async () => {
      const body = claimMode === 'existing' ? { entry: claimEntry } : { listing: { title: claimTitle, description: claimDescription, placeId: claimPlace || null } }
      await request('/v1/groups/' + group.id + '/claims', body)
      claiming = false
      claims = await request<Claim[]>('/v1/groups/' + group.id + '/claims', undefined, undefined, true)
    })
  const decide = (id: string, approve: boolean) =>
    run(async () => {
      await request('/v1/entry-claims/' + id + '/decide', { approve })
      queue = queue.filter((c) => c.id !== id)
      onChanged()
    })
  const release = () =>
    run(async () => {
      await request('/v1/groups/' + group.id + '/claims/release', {})
      onChanged()
    })
  const link = (v: string) => (/^https:\/\//.test(v) ? v : /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v) ? 'mailto:' + v : /^\+?[0-9][0-9\s-]{6,}$/.test(v) ? 'tel:' + v.replace(/[\s-]/g, '') : '')
  const plain = (md: string) => md.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[#*_>`]/g, '').replace(/\s+/g, ' ').trim()
  const excerpt = (md: string) => { const t = plain(md); return t.length > 420 ? t.slice(0, 400).replace(/\s+\S*$/, '') + '…' : t }
</script>

<header class="lb-head">
  <div class="lb-id">
    {#if profile.logo}<img class="lb-logo" src={profile.logo} alt={m.lb_logo({ title: group.title })} width="64" height="64" />{:else}<span class="lb-logo avatar-tinted" style={avatarTone(group.id)} aria-hidden="true">{initials(group.title)}</span>{/if}
    <div>
      <h1>{group.title}</h1>
      <p class="lb-kind">
        {kindLine}
        {#if group.authority?.handle} · {group.authority.handle}{/if}
      </p>
    </div>
  </div>
  {#if group.description}<p class="lb-lede">{group.description}</p>{/if}
  {#if places.length}<div class="lb-places">{#each places as p (p.id)}<a href={'/wiki/' + p.slug}>{p.title}</a>{/each}</div>{/if}
  <div class="lb-actions">
    {#if steward}<Button variant="outline" onclick={openEdit}><Pencil size={14} />{m.lb_edit()}</Button>{/if}
    {#if auth.actor}<Button variant="outline" href={'/groups/' + group.id + '/kerja'}><Columns2 size={14} />{m.workspace_open()}</Button>{/if}
    {@render actions?.()}
  </div>
</header>

<Tabs.Root bind:value={lbTab}>
  <Tabs.List variant="line" class="page-tabs" aria-label={group.title}>
    <Tabs.Trigger value="profil">{m.lb_from()}</Tabs.Trigger>
    <Tabs.Trigger value="pustaka">{m.pustaka_tab()}</Tabs.Trigger>
  </Tabs.List>
</Tabs.Root>

{#if lbTab === 'pustaka'}
  {#await screens.pustaka()}<ContentSkeleton rows={3} />{:then panel}
    <panel.default scope="group" id={group.id} communities={group.spaces} />
  {/await}
{:else}
{#await import('../knowledge/CatatanStrip.svelte') then strip}<strip.default groupId={group.id} />{/await}

<KiosBlock owner={{ kind: 'group', id: group.id }} inline onCreate={onCreateOffer} />

<section class="lb-voice" aria-labelledby={uid + '-own'}>
  <h2 id={uid + '-own'}>{m.lb_from()}</h2>
  <p class="lb-who">{m.lb_by_stewards()} {group.title}.</p>
  {#if profile.about}<div class="lb-about">{#each profile.about.split(/\n{2,}/) as para, i (i)}<p>{para}</p>{/each}</div>
  {:else if steward}<p class="lb-empty">{m.lb_no_text()}</p>{/if}

  {#if profile.contacts.length || profile.website}<dl class="lb-facts" aria-label={m.lb_contact()}>
      {#each profile.contacts as c, i (i)}<div><dt>{c.label}</dt><dd>{#if link(c.value)}<a href={link(c.value)} rel="noreferrer">{c.value}</a>{:else}{c.value}{/if}</dd></div>{/each}
      {#if profile.website}<div><dt>{m.profile_edit_website()}</dt><dd><a href={profile.website} target="_blank" rel="noreferrer">{profile.website.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')}<ArrowUpRight size={13} aria-hidden="true" /></a></dd></div>{/if}
    </dl>{/if}

  {#if profile.recognition.length}<div class="lb-claims">
      <h3>{m.lb_recognition()}</h3>
      <ul>{#each profile.recognition as r, i (i)}<li>{m.lb_recognised_by({ by: r.by })} <a href={r.source} target="_blank" rel="noreferrer">{m.lb_see_source()}<ArrowUpRight size={12} aria-hidden="true" /></a></li>{/each}</ul>
      <p>{m.lb_no_check()}</p>
    </div>{/if}

  <div class="lb-rooms">
    <h3>{m.lb_communities()}</h3>
    {#each group.spaces as s (s.id)}<a class="lb-room" href={'/communities/' + s.id}>
        <span class="cx-avatar sage small avatar-tinted" style={avatarTone(s.id)} aria-hidden="true">{initials(s.title)}</span>
        <span><strong>{s.title}</strong><small>{#if s.visibility === 'public'}<Globe size={12} aria-hidden="true" />{m.er_public()}{:else}<LockKeyhole size={12} aria-hidden="true" />{m.er_members_only()} · <Badge variant="secondary" title={s.custodyRing === '1B' ? m.ring_1b_title() : s.custodyRing === '0' ? m.ring_0_title() : m.ring_1a_title()}>{s.custodyRing === '1B' ? m.ring_1b_short() : s.custodyRing === '0' ? m.ring_0_short() : m.ring_1a_short()}</Badge>{/if}</small></span>
      </a>{/each}
    {#if group.hiddenSpaces}<p class="lb-hidden"><LockKeyhole size={14} aria-hidden="true" />{group.spaces.length ? m.lb_hidden_also({ count: group.hiddenSpaces }) : m.lb_hidden({ count: group.hiddenSpaces })}</p>{/if}
    {#if !group.spaces.length && !group.hiddenSpaces}<p class="lb-empty">{m.lb_no_public()}</p>{/if}
  </div>
  {#if situs?.published && situs.name}<a class="lb-situs" href={'/situs/' + situs.name} target="_blank" rel="noreferrer">
      <Globe size={18} aria-hidden="true" /><span><strong>{m.lb_situs_title({ title: group.title })}</strong><small>{host}/situs/{situs.name}</small></span><ArrowUpRight size={16} aria-hidden="true" />
    </a>{/if}
  {#if situs?.canManage}<div class="lb-situs-manage">
      <p class="lb-empty">{situs.published ? m.lb_situs_live() : situs.saved ? (situs.active ? m.lb_situs_ready() : m.lb_situs_saved({ host })) : m.lb_situs_can({ host })}</p>
      <Button variant="outline" size="sm" href={'/groups/' + group.id + '/situs'}><Globe size={15} />{situs.saved ? m.lb_situs_manage() : m.lb_situs_make()}</Button>
    </div>{/if}
</section>

<section class="lb-voice lb-encyclopedia" aria-labelledby={uid + '-ens'}>
  <h2 id={uid + '-ens'}>{m.lb_in_ens()}</h2>
  {#if group.entry}
    <p class="lb-who">{m.lb_review_note()}</p>
    {#if entry}
      <a class="lb-entry" href={'/wiki/' + encodeURIComponent(entry.slug)}>
        <span><strong>{entry.title}</strong><small>{entry.kindLabel}{entry.sub ? ' · ' + entry.sub.label : ''}{entry.place ? ' · ' + entry.place.title : ''}</small></span>
        <ArrowUpRight size={17} aria-hidden="true" />
      </a>
      {#if entry.article}<div class="lb-article">
          <p>{excerpt(entry.article.text)}</p>
          <p class="lb-by">{entry.article.review === 'unreviewed' ? m.ep_rev_unreviewed_cap() : entry.article.reviewer ? m.lb_reviewed_by({ name: entry.article.reviewer.name }) : m.we_accepted()} · {relativeDate(entry.article.created)} · {m.news_sources({ count: entry.article.citations.length })}</p>
        </div>
      {:else}<p class="lb-empty">{entry.description || m.lb_no_checked({ title: entry.title })}</p>{/if}
      {#if entry.facts.length}<dl class="lb-facts">{#each entry.facts as f (f.label)}<div><dt>{f.label}</dt><dd>{f.value}</dd></div>{/each}</dl>{/if}
      <div class="lb-row-actions">
        <Button variant="outline" size="sm" href={'/wiki/' + encodeURIComponent(entry.slug)}><BookOpen size={15} />{m.lb_open_entry()}</Button>
        {#if steward || operator}<Button variant="ghost" size="sm" disabled={busy} onclick={release}>{m.lb_release()}</Button>{/if}
      </div>
    {/if}
  {:else if pending}
    <div class="lb-pending" role="status">
      <p><strong>{m.lb_pending_title()}</strong> {pending.entry ? m.lb_pending_entry({ title: pending.entry }) : m.lb_pending_new({ title: pending.proposal?.title ?? '' })}</p>
      {#if operator}<div class="lb-row-actions">
          <Button size="sm" disabled={busy} onclick={() => decide(pending!.id, true)}><Check size={15} />{m.lb_approve()}</Button>
          <Button variant="outline" size="sm" disabled={busy} onclick={() => decide(pending!.id, false)}><X size={15} />{m.dm_decline()}</Button>
        </div>{:else if steward}<Button variant="ghost" size="sm" disabled={busy} onclick={release}>{m.lb_withdraw()}</Button>{/if}
    </div>
  {:else if steward && group.visibility === 'public'}
    <p class="lb-empty">{m.lb_not_linked_steward()}</p>
    <div class="lb-row-actions"><Button variant="outline" size="sm" onclick={openClaim}><Link2 size={15} />{m.lb_link()}</Button></div>
  {:else}<p class="lb-empty">{m.lb_not_linked()}</p>{/if}
  {#if problem && !editing && !claiming}<p class="lb-problem" role="alert">{problem}</p>{/if}
</section>
{/if}

<Dialog.Root bind:open={editing}>
  <Dialog.Content class="platform-dialog lb-dialog">
    <Dialog.Header>
      <Dialog.Title>{m.lb_edit_title()}</Dialog.Title>
      <Dialog.Description>{m.lb_edit_hint()}</Dialog.Description>
    </Dialog.Header>
    <form class="cx-form lb-form" onsubmit={(e) => { e.preventDefault(); void saveProfile() }}>
      <div class="lb-logo-field">
        {#if profile.logo}<img class="lb-logo" src={profile.logo} alt="" width="56" height="56" />{:else}<span class="lb-logo avatar-tinted" style={avatarTone(group.id)} aria-hidden="true">{initials(group.title)}</span>{/if}
        <label class="lb-file">{m.lb_logo_change()}<input type="file" accept="image/jpeg,image/png,image/webp" onchange={pickLogo} disabled={busy} /></label>
      </div>
      {#if group.visibility === 'public'}<Label for={uid + '-jenis'}>{m.lb_kind()}</Label>
        <Choice id={uid + '-jenis'} bind:value={jenis} items={[{ value: '', label: m.lb_none_chosen() }, ...jenisChoices.map((j) => ({ value: j.id, label: j.title }))]} />{/if}
      <Label for={uid + '-about'}>{m.lb_about()}</Label>
      <Textarea id={uid + '-about'} bind:value={about} rows={6} maxlength={4000} placeholder={m.lb_about_placeholder()} />
      <fieldset class="lb-rows">
        <legend>{m.lb_contact()}</legend>
        {#each contactRows as c, i (i)}<div class="lb-pair">
            <Input aria-label={m.lb_contact_kind()} bind:value={c.label} maxlength={40} placeholder={m.lb_contact_kind_placeholder()} />
            <Input aria-label={m.lb_contact_value()} bind:value={c.value} maxlength={200} placeholder={m.lb_contact_value_placeholder()} />
            <Button type="button" variant="ghost" size="sm" aria-label={m.lb_contact_remove()} onclick={() => (contactRows = contactRows.filter((_, j) => j !== i))}><X size={15} /></Button>
          </div>{/each}
        {#if contactRows.length < 6}<Button type="button" variant="ghost" size="sm" onclick={() => (contactRows = [...contactRows, { label: '', value: '' }])}>{m.lb_contact_add()}</Button>{/if}
      </fieldset>
      <Label for={uid + '-web'}>{m.profile_edit_website()}</Label>
      <Input id={uid + '-web'} type="url" bind:value={website} maxlength={2048} placeholder="https://" />
      <fieldset class="lb-rows">
        <legend>{m.lb_recognition()}</legend>
        <p class="lb-hint">{m.lb_recognition_hint()}</p>
        {#each recognitionRows as r, i (i)}<div class="lb-pair">
            <Input aria-label={m.lb_recognised()} bind:value={r.by} maxlength={120} placeholder={m.lb_recognised()} />
            <Input aria-label={m.lb_source_link()} type="url" bind:value={r.source} maxlength={2048} placeholder="https://" />
            <Button type="button" variant="ghost" size="sm" aria-label={m.lb_recognition_remove()} onclick={() => (recognitionRows = recognitionRows.filter((_, j) => j !== i))}><X size={15} /></Button>
          </div>{/each}
        {#if recognitionRows.length < 5}<Button type="button" variant="ghost" size="sm" onclick={() => (recognitionRows = [...recognitionRows, { by: '', source: '' }])}>{m.lb_recognition_add()}</Button>{/if}
      </fieldset>
      {#if group.visibility === 'public'}<fieldset class="lb-rows">
          <legend>{m.frun_places()}</legend>
          {#each places as p (p.id)}<div class="lb-held"><span>{p.title}</span><Button type="button" variant="ghost" size="sm" disabled={busy} onclick={() => removePlace(p.id)}>{m.lb_remove()}</Button></div>{/each}
          <Choice aria-label={m.lb_add_place()} bind:value={placeId} items={[{ value: '', label: m.lb_add_place() }, ...placeChoices.filter((c) => !places.some((p) => p.id === c.id)).map((c) => ({ value: c.id, label: c.title }))]} />
        </fieldset>{/if}
      <label class="lb-switch"><Switch bind:checked={hideCount} /><span><strong>{m.lb_hide_count()}</strong><small>{m.lb_hide_count_hint()}</small></span></label>
      {#if problem}<p class="lb-problem" role="alert">{problem}</p>{/if}
      <div class="lb-dialog-actions"><Button type="button" variant="ghost" onclick={() => (editing = false)}>{m.common_cancel()}</Button><Button type="submit" disabled={busy}>{m.common_save()}</Button></div>
    </form>
  </Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={claiming}>
  <Dialog.Content class="platform-dialog lb-dialog">
    <Dialog.Header>
      <Dialog.Title>{m.lb_link()}</Dialog.Title>
      <Dialog.Description>{m.lb_claim_hint({ title: group.title })}</Dialog.Description>
    </Dialog.Header>
    <form class="cx-form lb-form" onsubmit={(e) => { e.preventDefault(); void sendClaim() }}>
      {#if lembagaEntries.length}<div class="lb-modes" role="radiogroup" aria-label={m.lb_claim_choice()}>
          <button type="button" role="radio" aria-checked={claimMode === 'existing'} onclick={() => (claimMode = 'existing')}>{m.lb_existing()}</button>
          <button type="button" role="radio" aria-checked={claimMode === 'new'} onclick={() => (claimMode = 'new')}>{m.lb_new()}</button>
        </div>{/if}
      {#if claimMode === 'existing'}
        <Label for={uid + '-entry'}>{m.lb_entry()}</Label>
        <Choice id={uid + '-entry'} bind:value={claimEntry} required items={[{ value: '', label: m.lb_pick() }, ...lembagaEntries.map((e) => ({ value: e.slug, label: e.title }))]} />
      {:else}
        <p class="lb-hint">{m.lb_new_hint()}</p>
        <Label for={uid + '-ct'}>{m.lb_entry_name()}</Label>
        <Input id={uid + '-ct'} bind:value={claimTitle} maxlength={100} required />
        <Label for={uid + '-cd'}>{m.lb_short()}</Label>
        <Textarea id={uid + '-cd'} bind:value={claimDescription} rows={3} maxlength={600} required />
        <Label for={uid + '-cp'}>{m.pk_kind_place()}</Label>
        <Choice id={uid + '-cp'} bind:value={claimPlace} items={[{ value: '', label: m.lb_none_chosen() }, ...placeChoices.map((c) => ({ value: c.id, label: c.title }))]} />
      {/if}
      {#if problem}<p class="lb-problem" role="alert">{problem}</p>{/if}
      <div class="lb-dialog-actions"><Button type="button" variant="ghost" onclick={() => (claiming = false)}>{m.common_cancel()}</Button><Button type="submit" disabled={busy || (claimMode === 'existing' ? !claimEntry : !claimTitle.trim() || !claimDescription.trim())}>{m.lb_send()}</Button></div>
    </form>
  </Dialog.Content>
</Dialog.Root>

<style>
  .lb-head { display: grid; gap: 12px; padding: 24px var(--gutter, 24px) 20px; border-bottom: 1px solid var(--border); }
  .lb-id { display: flex; align-items: center; gap: 14px; min-width: 0; }
  .lb-id > div { min-width: 0; }
  .lb-logo { display: inline-grid; place-items: center; flex: none; width: 64px; height: 64px; border-radius: 16px; object-fit: cover; font-size: 20px; font-weight: 800; box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--foreground) 8%, transparent); }
  h1 { margin: 0; font-size: 24px; font-weight: 800; line-height: 1.15; letter-spacing: -0.02em; overflow-wrap: anywhere; }
  .lb-kind { margin: 4px 0 0; font-size: 13.5px; color: var(--muted-foreground); }
  .lb-lede { margin: 0; font-size: 15px; line-height: 1.55; max-width: 68ch; }
  .lb-places { display: flex; flex-wrap: wrap; gap: 6px; }
  .lb-places a { display: inline-flex; align-items: center; min-height: 32px; padding: 0 12px; border: 1px solid var(--border); border-radius: 999px; font-size: 13px; color: var(--foreground); text-decoration: none; }
  .lb-places a:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .lb-actions, .lb-row-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .lb-voice { display: grid; gap: 12px; padding: 26px var(--gutter, 24px) 24px; border-bottom: 1px solid var(--border); }
  .lb-voice h2 { margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.015em; line-height: 1.15; }
  .lb-voice h3 { margin: 6px 0 0; font-size: 14px; font-weight: 650; }
  .lb-who { margin: -6px 0 0; font-size: 13.5px; color: var(--muted-foreground); }
  .lb-about p, .lb-article p { margin: 0 0 10px; font-size: 15px; line-height: 1.55; max-width: 68ch; }
  .lb-about p:last-child { margin-bottom: 0; }
  .lb-empty { margin: 0; font-size: 14.5px; line-height: 1.5; color: var(--muted-foreground); max-width: 68ch; }
  .lb-facts { display: grid; margin: 0; }
  .lb-facts > div { display: grid; gap: 2px; padding: 10px 0; border-top: 1px solid var(--border); }
  .lb-facts > div:last-child { border-bottom: 1px solid var(--border); }
  @media (min-width: 640px) { .lb-facts > div { grid-template-columns: 150px minmax(0, 1fr); gap: 16px; } }
  .lb-facts dt { font-size: 13.5px; color: var(--muted-foreground); }
  .lb-facts dd { margin: 0; font-size: 15px; line-height: 1.5; overflow-wrap: anywhere; }
  .lb-facts a, .lb-claims a { color: inherit; text-decoration: underline; text-underline-offset: 3px; text-decoration-color: color-mix(in oklab, currentColor 35%, transparent); display: inline-flex; align-items: center; gap: 3px; }
  .lb-claims { display: grid; gap: 6px; }
  .lb-claims ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 4px; font-size: 14.5px; line-height: 1.45; }
  .lb-claims p { margin: 0; font-size: 13px; color: var(--muted-foreground); }
  .lb-rooms { display: grid; }
  .lb-room { display: flex; align-items: center; gap: 12px; min-height: 56px; margin: 0 calc(var(--gutter, 24px) * -1); padding: 6px var(--gutter, 24px); color: inherit; text-decoration: none; }
  .lb-room:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .lb-room > span:last-child { display: grid; min-width: 0; }
  .lb-room strong { font-size: 15.5px; font-weight: 700; overflow-wrap: anywhere; }
  .lb-room small { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; color: var(--muted-foreground); }
  .lb-hidden { display: flex; gap: 8px; align-items: flex-start; margin: 8px 0 0; font-size: 13.5px; line-height: 1.45; color: var(--muted-foreground); }
  .lb-hidden :global(svg) { flex: none; margin-top: 2px; }
  .lb-situs { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border-radius: 16px; background: color-mix(in oklab, var(--brand) 8%, transparent); color: inherit; text-decoration: none; }
  .lb-situs:hover { background: color-mix(in oklab, var(--brand) 13%, transparent); }
  .lb-situs > span { display: grid; gap: 2px; flex: 1; min-width: 0; }
  .lb-situs strong { font-size: 15.5px; font-weight: 700; }
  .lb-situs small { font-size: 13.5px; color: var(--muted-foreground); overflow-wrap: anywhere; }
  .lb-situs-manage { display: grid; gap: 10px; justify-items: start; }
  .lb-entry { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 16px; border-radius: 16px; background: color-mix(in oklab, var(--foreground) 3%, transparent); color: inherit; text-decoration: none; }
  .lb-entry:hover { background: color-mix(in oklab, var(--foreground) 6%, transparent); }
  .lb-entry > span { display: grid; gap: 2px; min-width: 0; }
  .lb-entry strong { font-size: 16px; font-weight: 700; }
  .lb-entry small { font-size: 13.5px; color: var(--muted-foreground); }
  .lb-by { font-size: 13.5px !important; color: var(--muted-foreground); }
  .lb-pending { display: grid; gap: 10px; padding: 14px 16px; border-radius: 16px; background: color-mix(in oklab, var(--brand) 8%, transparent); }
  .lb-pending p { margin: 0; font-size: 14.5px; line-height: 1.5; }
  .lb-problem { margin: 0; font-size: 14px; color: var(--destructive); }
  .lb-form { display: grid; gap: 10px; }
  .lb-rows { display: grid; gap: 8px; margin: 0; padding: 0; border: 0; }
  .lb-rows legend { margin-bottom: 6px; font-size: 14px; font-weight: 500; }
  .lb-pair { display: grid; grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr) auto; gap: 6px; }
  .lb-held { display: flex; align-items: center; justify-content: space-between; min-height: 40px; font-size: 14.5px; }
  .lb-hint { margin: 0; font-size: 13.5px; line-height: 1.45; color: var(--muted-foreground); }
  .lb-logo-field { display: flex; align-items: center; gap: 12px; }
  .lb-logo-field .lb-logo { width: 56px; height: 56px; }
  .lb-file { position: relative; display: inline-flex; align-items: center; min-height: 40px; padding: 0 14px; border: 1px solid var(--border); border-radius: 999px; font-size: 14px; font-weight: 550; cursor: pointer; }
  .lb-file input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  .lb-file:focus-within { outline: 2px solid var(--ring, var(--brand)); outline-offset: 2px; }
  .lb-switch { display: flex; gap: 10px; align-items: flex-start; cursor: pointer; }
  .lb-switch span { display: grid; gap: 2px; }
  .lb-switch strong { font-size: 14.5px; font-weight: 600; }
  .lb-switch small { font-size: 13px; color: var(--muted-foreground); }
  .lb-dialog-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 6px; }
  .lb-modes { display: inline-flex; gap: 6px; }
  .lb-modes button { min-height: 36px; padding: 0 14px; border: 1px solid var(--border); border-radius: 999px; background: none; color: var(--foreground); font: inherit; font-size: 13.5px; font-weight: 550; cursor: pointer; }
  .lb-modes button[aria-checked='true'] { background: var(--foreground); color: var(--background); border-color: var(--foreground); }
  :global(.lb-dialog) { max-height: 90dvh; overflow-y: auto; }
  @media (max-width: 639px) {
    .lb-head, .lb-voice { --gutter: 16px; }
    h1 { font-size: 22px; }
    .lb-pair { grid-template-columns: minmax(0, 1fr) auto; }
    .lb-pair > :global(:first-child) { grid-column: 1 / -1; }
  }
</style>
