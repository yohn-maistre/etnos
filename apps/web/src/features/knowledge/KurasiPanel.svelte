<script lang="ts">
  // Kurasi Balik (reciprocal museum/IIIF curation) & structured Usulan panel for a community's Wiki tab.
  // Wires GET /v1/communities/:id/saluran, GET/POST /v1/communities/:id/kurasi, POST /v1/saluran/iiif-inspect,
  // POST /v1/kurasi/:id/withdraw, POST /v1/communities/:id/saluran/usulan, and public W3C JSON-LD link.
  import { untrack } from 'svelte'
  import { ExternalLink, FileCode2, Landmark, Plus, Search, Sparkles, Trash2, X } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import Choice from '../../components/Choice.svelte'
  import { request, relativeDate } from '../../lib/api'
  import { notify } from '../../lib/notifications.svelte'
  import { m } from '../../paraglide/messages.js'

  type SaluranSettings = { plantId: boolean; kurasiBalik: boolean; updated: number | null }
  type Annotation = {
    id: string
    communityId: string
    targetUri: string
    targetLabel: string
    author: { id: string; name: string }
    body: string
    localName: string
    language: string
    licence: string
    state: 'active' | 'withdrawn'
    created: number
  }
  type IiifSummary = { manifestUrl: string; label: string; attribution: string; licence: string; thumbnail: string | null }

  let {
    communityId,
    visibility,
    actorId = '',
    member = false,
    steward = false,
    onProposed,
  }: {
    communityId: string
    visibility: 'public' | 'listed-private' | 'hidden-private'
    actorId?: string
    member?: boolean
    steward?: boolean
    onProposed?: () => void
  } = $props()

  const uid = $props.id()
  const isPublic = $derived(visibility === 'public')

  let settings = $state<SaluranSettings | null>(null),
    annotations = $state<Annotation[]>([]),
    loading = $state(true),
    panel = $state<'none' | 'kurasi' | 'usulan'>('none'),
    problem = $state(''),
    busy = $state(false)

  // Kurasi Balik form state
  let targetUri = $state(''),
    targetLabel = $state(''),
    localName = $state(''),
    language = $state(''),
    body = $state(''),
    licence = $state('CC BY 4.0'),
    iiifBusy = $state(false),
    iiifPreview = $state<IiifSummary | null>(null),
    withdrawingId = $state<string | null>(null)

  // Usulan form state
  let jenis = $state<'kata' | 'tentang' | 'entri-baru' | 'nilai'>('tentang'),
    subject = $state(''),
    statement = $state(''),
    source = $state('')

  async function load() {
    loading = true
    try {
      const id = encodeURIComponent(communityId)
      const [cfg, list] = await Promise.all([
        request<SaluranSettings>('/v1/communities/' + id + '/saluran', undefined, undefined, true),
        request<{ annotations: Annotation[] }>('/v1/communities/' + id + '/kurasi', undefined, undefined, true),
      ])
      settings = cfg
      annotations = list.annotations ?? []
    } catch {
      settings = null
      annotations = []
    } finally {
      loading = false
    }
  }

  $effect(() => {
    void communityId
    untrack(() => void load())
  })

  async function inspectIiif() {
    if (!targetUri.trim() || iiifBusy) return
    iiifBusy = true
    problem = ''
    iiifPreview = null
    try {
      const info = await request<IiifSummary>('/v1/saluran/iiif-inspect', { manifestUrl: targetUri.trim() })
      iiifPreview = info
      if (!targetLabel.trim() && info.label) targetLabel = info.label
    } catch (e) {
      problem = e instanceof Error ? e.message : m.se_failed()
    } finally {
      iiifBusy = false
    }
  }

  async function submitKurasi(e: SubmitEvent) {
    e.preventDefault()
    if (busy || !targetUri.trim() || !targetLabel.trim() || !body.trim()) return
    busy = true
    problem = ''
    try {
      const created = await request<Annotation>('/v1/communities/' + encodeURIComponent(communityId) + '/kurasi', {
        targetUri: targetUri.trim(),
        targetLabel: targetLabel.trim(),
        body: body.trim(),
        localName: localName.trim(),
        language: language.trim(),
        licence: licence.trim() || 'CC BY 4.0',
      })
      annotations = [created, ...annotations]
      targetUri = ''
      targetLabel = ''
      localName = ''
      language = ''
      body = ''
      iiifPreview = null
      panel = 'none'
      notify(m.sal_kurasi_saved())
    } catch (err) {
      problem = err instanceof Error ? err.message : m.se_failed()
    } finally {
      busy = false
    }
  }

  async function withdraw(item: Annotation) {
    if (withdrawingId) return
    withdrawingId = item.id
    problem = ''
    try {
      await request('/v1/kurasi/' + encodeURIComponent(item.id) + '/withdraw', {})
      annotations = annotations.filter((a) => a.id !== item.id)
      notify(m.sal_kurasi_withdrawn())
    } catch (err) {
      problem = err instanceof Error ? err.message : m.se_failed()
    } finally {
      withdrawingId = null
    }
  }

  async function submitUsulan(e: SubmitEvent) {
    e.preventDefault()
    if (busy || !subject.trim() || !statement.trim() || !source.trim()) return
    busy = true
    problem = ''
    try {
      await request('/v1/communities/' + encodeURIComponent(communityId) + '/saluran/usulan', {
        jenis,
        subject: subject.trim(),
        statement: statement.trim(),
        source: source.trim(),
      })
      subject = ''
      statement = ''
      source = ''
      panel = 'none'
      notify(m.sal_usulan_sent())
      onProposed?.()
    } catch (err) {
      problem = err instanceof Error ? err.message : m.se_failed()
    } finally {
      busy = false
    }
  }

  const canWithdraw = (a: Annotation) => !!actorId && (a.author.id === actorId || steward)
</script>

{#if !loading && (settings?.kurasiBalik || annotations.length > 0 || member)}
  <section class="kp" aria-labelledby={uid + '-h'}>
    <div class="kp-head">
      <div class="kp-title">
        <Landmark size={18} aria-hidden="true" />
        <h3 id={uid + '-h'}>{m.sal_kurasi_heading()}</h3>
      </div>
      <div class="kp-actions">
        {#if member}
          <Button variant={panel === 'usulan' ? 'default' : 'outline'} size="sm" onclick={() => { panel = panel === 'usulan' ? 'none' : 'usulan'; problem = '' }}>
            {#if panel === 'usulan'}<X size={14} />{m.common_close()}{:else}<Sparkles size={14} />{m.sal_usulan_open()}{/if}
          </Button>
        {/if}
        {#if member && settings?.kurasiBalik}
          <Button variant={panel === 'kurasi' ? 'default' : 'outline'} size="sm" onclick={() => { panel = panel === 'kurasi' ? 'none' : 'kurasi'; problem = '' }}>
            {#if panel === 'kurasi'}<X size={14} />{m.common_close()}{:else}<Plus size={14} />{m.sal_kurasi_add()}{/if}
          </Button>
        {/if}
        {#if isPublic && settings?.kurasiBalik}
          <Button variant="ghost" size="sm" href="/v1/kurasi/annotations.jsonld" target="_blank" rel="noreferrer">
            <FileCode2 size={14} />{m.sal_kurasi_jsonld()}
          </Button>
        {/if}
      </div>
    </div>

    {#if panel === 'usulan' && member}
      <form class="kp-form" onsubmit={submitUsulan}>
        <p class="kp-hint">{m.sal_usulan_hint()}</p>
        <div class="kp-field">
          <Label for={uid + '-u-kind'}>{m.sal_usulan_kind()}</Label>
          <Choice
            id={uid + '-u-kind'}
            value={jenis}
            onchange={(v) => (jenis = v as typeof jenis)}
            items={[
              { value: 'kata', label: m.sal_kind_kata() },
              { value: 'tentang', label: m.sal_kind_tentang() },
              { value: 'entri-baru', label: m.sal_kind_entri() },
              { value: 'nilai', label: m.sal_kind_nilai() },
            ]}
          />
        </div>
        <div class="kp-field">
          <Label for={uid + '-u-subj'}>{m.sal_usulan_subject()}</Label>
          <Input id={uid + '-u-subj'} bind:value={subject} maxlength={120} placeholder={m.sal_usulan_subject_ph()} required />
        </div>
        <div class="kp-field">
          <Label for={uid + '-u-stmt'}>{m.sal_usulan_statement()}</Label>
          <Textarea id={uid + '-u-stmt'} bind:value={statement} rows={2} maxlength={500} placeholder={m.sal_usulan_statement_ph()} required />
        </div>
        <div class="kp-field">
          <Label for={uid + '-u-src'}>{m.sal_usulan_source()}</Label>
          <Input id={uid + '-u-src'} bind:value={source} maxlength={300} placeholder={m.sal_usulan_source_ph()} required />
        </div>
        {#if problem}<p class="kp-err" role="alert">{problem}</p>{/if}
        <div class="kp-end">
          <Button type="submit" size="sm" disabled={busy || !subject.trim() || !statement.trim() || !source.trim()}>{m.sal_usulan_submit()}</Button>
        </div>
      </form>
    {:else if panel === 'kurasi' && member && settings?.kurasiBalik}
      <form class="kp-form" onsubmit={submitKurasi}>
        <div class="kp-field">
          <Label for={uid + '-k-uri'}>{m.sal_kurasi_iiif_url()}</Label>
          <div class="kp-url-row">
            <Input id={uid + '-k-uri'} type="url" bind:value={targetUri} placeholder="https://..." required />
            <Button type="button" variant="outline" size="sm" disabled={iiifBusy || !targetUri.trim()} onclick={() => void inspectIiif()}>
              <Search size={14} />{iiifBusy ? m.sal_kurasi_inspecting() : m.sal_kurasi_inspect()}
            </Button>
          </div>
        </div>

        {#if iiifPreview}
          <div class="kp-iiif">
            {#if iiifPreview.thumbnail}<img src={iiifPreview.thumbnail} alt="" loading="lazy" />{/if}
            <div>
              <strong>{iiifPreview.label}</strong>
              {#if iiifPreview.attribution}<small>{iiifPreview.attribution}</small>{/if}
              {#if iiifPreview.licence}<small>{iiifPreview.licence}</small>{/if}
            </div>
          </div>
        {/if}

        <div class="kp-field">
          <Label for={uid + '-k-label'}>{m.sal_kurasi_target_label()}</Label>
          <Input id={uid + '-k-label'} bind:value={targetLabel} maxlength={200} required />
        </div>
        <div class="kp-two">
          <div class="kp-field">
            <Label for={uid + '-k-local'}>{m.sal_kurasi_local_name()}</Label>
            <Input id={uid + '-k-local'} bind:value={localName} maxlength={160} />
          </div>
          <div class="kp-field">
            <Label for={uid + '-k-lang'}>{m.sal_kurasi_language()}</Label>
            <Input id={uid + '-k-lang'} bind:value={language} maxlength={80} />
          </div>
        </div>
        <div class="kp-field">
          <Label for={uid + '-k-body'}>{m.sal_kurasi_body()}</Label>
          <Textarea id={uid + '-k-body'} bind:value={body} rows={3} maxlength={2000} placeholder={m.sal_kurasi_body_ph()} required />
        </div>
        <div class="kp-field">
          <Label for={uid + '-k-lic'}>{m.sal_kurasi_licence()}</Label>
          <Input id={uid + '-k-lic'} bind:value={licence} maxlength={80} />
        </div>
        {#if problem}<p class="kp-err" role="alert">{problem}</p>{/if}
        <div class="kp-end">
          <Button type="submit" size="sm" disabled={busy || !targetUri.trim() || !targetLabel.trim() || !body.trim()}>{m.sal_kurasi_save()}</Button>
        </div>
      </form>
    {/if}

    {#if problem && panel === 'none'}<p class="kp-err" role="alert">{problem}</p>{/if}

    {#if annotations.length}
      <ul class="kp-list">
        {#each annotations as item (item.id)}
          <li class="kp-item">
            <div class="kp-item-top">
              <a href={item.targetUri} target="_blank" rel="noreferrer">{item.targetLabel}<ExternalLink size={13} aria-hidden="true" /></a>
              {#if canWithdraw(item)}
                <Button variant="ghost" size="icon" disabled={withdrawingId === item.id} aria-label={m.sal_kurasi_withdraw()} title={m.sal_kurasi_withdraw()} onclick={() => void withdraw(item)}>
                  <Trash2 size={14} />
                </Button>
              {/if}
            </div>
            {#if item.localName}
              <p class="kp-local"><strong>{item.localName}</strong>{#if item.language}{' '}<span>({item.language})</span>{/if}</p>
            {/if}
            <p class="kp-body">{item.body}</p>
            <small class="kp-meta">{item.author.name} · {relativeDate(item.created)} · {item.licence}</small>
          </li>
        {/each}
      </ul>
    {:else if settings?.kurasiBalik && panel === 'none'}
      <p class="kp-hint">{m.sal_kurasi_empty()}</p>
    {:else if !settings?.kurasiBalik && steward && panel === 'none'}
      <p class="kp-hint">{m.sal_kurasi_off_hint()}</p>
    {/if}
  </section>
{/if}

<style>
  .kp { display: grid; gap: 12px; margin: 16px 24px 20px; padding: 14px 16px; border: 1px solid var(--border); border-radius: var(--r-card); background: color-mix(in oklab, var(--foreground) 2.5%, transparent); }
  @media (max-width: 767px) { .kp { margin: 14px 16px 18px; } }
  .kp-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
  .kp-title { display: inline-flex; align-items: center; gap: 8px; }
  .kp-title h3 { margin: 0; font-size: 16px; font-weight: 750; letter-spacing: -0.01em; }
  .kp-actions { display: flex; flex-wrap: wrap; gap: 6px; }
  .kp-form { display: grid; gap: 10px; padding-top: 10px; border-top: 1px solid var(--border); }
  .kp-field { display: grid; gap: 6px; }
  .kp-two { display: grid; gap: 10px; }
  @media (min-width: 540px) { .kp-two { grid-template-columns: 1fr 1fr; } }
  .kp-url-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .kp-url-row :global(input) { flex: 1 1 220px; min-width: 0; }
  .kp-iiif { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--r-field); background: var(--background); }
  .kp-iiif img { width: 52px; height: 52px; border-radius: var(--r-field); object-fit: cover; flex: none; }
  .kp-iiif > div { display: grid; gap: 2px; min-width: 0; }
  .kp-iiif strong { font-size: 14px; font-weight: 650; }
  .kp-iiif small { font-size: 12.5px; color: var(--muted-foreground); overflow-wrap: anywhere; }
  .kp-hint { margin: 0; font-size: 13.5px; color: var(--muted-foreground); line-height: 1.45; }
  .kp-err { margin: 0; font-size: 13.5px; color: var(--destructive); }
  .kp-end { display: flex; justify-content: flex-end; }
  .kp-list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
  .kp-item { display: grid; gap: 4px; padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--r-field); background: var(--background); }
  .kp-item-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .kp-item-top a { display: inline-flex; align-items: center; gap: 5px; font-weight: 700; font-size: 14.5px; color: var(--foreground); text-underline-offset: 3px; min-width: 0; overflow-wrap: anywhere; }
  .kp-local { margin: 0; font-size: 14px; }
  .kp-local span { color: var(--muted-foreground); }
  .kp-body { margin: 0; font-size: 14.5px; line-height: 1.5; }
  .kp-meta { font-size: 12.5px; color: var(--muted-foreground); }
</style>
