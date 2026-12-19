<script lang="ts">
  // Community 3D capture manager: lists ready .spz/.ply/.glb scans and video-to-splat jobs,
  // lets members upload 3D files (POST /v1/captures), queues public-only GPU video reconstruction
  // (POST /v1/captures/video), opens ready items in Penampil (/wiki/lihat/cap-<id>), and lets
  // authors/stewards withdraw scans (POST /v1/captures/:id/withdraw).
  import { untrack } from 'svelte'
  import { Box, ExternalLink, Film, LockKeyhole, Plus, Trash2, Upload, X } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import { request } from '../../../lib/api'
  import { notify } from '../../../lib/notifications.svelte'
  import { sizeLabel } from './viewer-data.ts'
  import { m } from '../../../paraglide/messages.js'

  export type CaptureItem = {
    id: string
    viewerId: string
    communityId: string
    entrySlug: string | null
    title: string
    summary: string
    format: 'spz' | 'rad' | 'ply' | 'glb' | 'video-job'
    state: 'queued' | 'processing' | 'ready' | 'failed'
    splatCount: number
    size: number
    fileUrl: string | null
    error: string | null
    created: number
    updated: number
    canManage: boolean
  }

  let {
    communityId,
    visibility,
    member = false,
    defaultEntrySlug = '',
  }: {
    communityId: string
    visibility: 'public' | 'listed-private' | 'hidden-private'
    member?: boolean
    defaultEntrySlug?: string
  } = $props()

  const MAX_BYTES = 3 * 1024 * 1024
  const uid = $props.id()

  let items = $state<CaptureItem[]>([]),
    loading = $state(true),
    open = $state(false),
    mode = $state<'file' | 'video'>('file'),
    title = $state(''),
    summary = $state(''),
    entrySlug = $state(untrack(() => defaultEntrySlug)),
    file = $state<File | null>(null),
    videoUrl = $state(''),
    quality = $state<'fast' | 'high'>('fast'),
    busy = $state(false),
    problem = $state(''),
    withdrawingId = $state<string | null>(null)

  const isPublic = $derived(visibility === 'public')

  async function load() {
    loading = true
    try {
      const res = await request<{ captures: CaptureItem[] }>(
        '/v1/captures?community=' + encodeURIComponent(communityId),
        undefined,
        undefined,
        true,
      )
      items = res.captures ?? []
    } catch {
      items = []
    } finally {
      loading = false
    }
  }

  $effect(() => {
    void communityId
    untrack(() => void load())
  })

  function toBase64(bytes: Uint8Array): string {
    let bin = ''
    const chunk = 0x8000
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
    }
    return btoa(bin)
  }

  function onFileChange(e: Event) {
    const input = e.currentTarget as HTMLInputElement
    const picked = input.files?.[0] ?? null
    problem = ''
    if (picked && picked.size > MAX_BYTES) {
      file = null
      problem = m.cap_file_too_big()
      return
    }
    file = picked
    if (picked && !title.trim()) {
      title = picked.name.replace(/\.(spz|ply|glb)$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 120)
    }
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault()
    if (busy || !title.trim()) return
    problem = ''
    busy = true
    try {
      if (mode === 'file') {
        if (!file) {
          problem = m.cap_file_label()
          return
        }
        if (file.size > MAX_BYTES) {
          problem = m.cap_file_too_big()
          return
        }
        const bytes = new Uint8Array(await file.arrayBuffer())
        const created = await request<CaptureItem>('/v1/captures', {
          communityId,
          title: title.trim(),
          summary: summary.trim(),
          entrySlug: entrySlug.trim() || undefined,
          bytes: toBase64(bytes),
        })
        items = [created, ...items]
        notify(m.cap_uploaded())
      } else {
        if (!isPublic) {
          problem = m.cap_video_private()
          return
        }
        const created = await request<CaptureItem>('/v1/captures/video', {
          communityId,
          title: title.trim(),
          summary: summary.trim(),
          entrySlug: entrySlug.trim() || undefined,
          videoUrl: videoUrl.trim(),
          mode: quality,
        })
        items = [created, ...items]
        notify(m.cap_queued())
      }
      title = ''
      summary = ''
      file = null
      videoUrl = ''
      open = false
    } catch (err) {
      problem = err instanceof Error ? err.message : m.se_failed()
    } finally {
      busy = false
    }
  }

  async function withdraw(item: CaptureItem) {
    if (withdrawingId) return
    withdrawingId = item.id
    problem = ''
    try {
      await request('/v1/captures/' + encodeURIComponent(item.id) + '/withdraw', {})
      items = items.filter((x) => x.id !== item.id)
      notify(m.vw_capture_withdrawn())
    } catch (err) {
      problem = err instanceof Error ? err.message : m.vw_capture_withdraw_failed()
    } finally {
      withdrawingId = null
    }
  }

  function stateLabel(state: CaptureItem['state']): string {
    if (state === 'ready') return m.cap_state_ready()
    if (state === 'processing') return m.cap_state_processing()
    if (state === 'failed') return m.cap_state_failed()
    return m.cap_state_queued()
  }
</script>

{#if !loading && (items.length > 0 || member)}
  <section class="cp" aria-labelledby={uid + '-h'}>
    <div class="cp-head">
      <div class="cp-title">
        <Box size={18} aria-hidden="true" />
        <h2 id={uid + '-h'}>{m.cap_heading()}</h2>
      </div>
      {#if member}
        <Button variant={open ? 'ghost' : 'outline'} size="sm" onclick={() => { open = !open; problem = '' }}>
          {#if open}<X size={14} />{m.common_close()}{:else}<Plus size={14} />{m.cap_add()}{/if}
        </Button>
      {/if}
    </div>

    {#if open && member}
      <form class="cp-form" onsubmit={submit}>
        <div class="cp-seg" role="tablist" aria-label={m.cap_add()}>
          <button type="button" role="tab" aria-selected={mode === 'file'} onclick={() => { mode = 'file'; problem = '' }}>
            <Upload size={14} aria-hidden="true" />{m.cap_mode_file()}
          </button>
          <button type="button" role="tab" aria-selected={mode === 'video'} onclick={() => { mode = 'video'; problem = '' }}>
            <Film size={14} aria-hidden="true" />{m.cap_mode_video()}
          </button>
        </div>

        {#if mode === 'video' && !isPublic}
          <p class="cp-private" role="status"><LockKeyhole size={15} aria-hidden="true" /><span>{m.cap_video_private()}</span></p>
        {:else}
          <div class="cp-field">
            <Label for={uid + '-title'}>{m.cap_title_label()}</Label>
            <Input id={uid + '-title'} bind:value={title} maxlength={140} placeholder={m.cap_title_placeholder()} required />
          </div>

          {#if mode === 'file'}
            <div class="cp-field">
              <Label for={uid + '-file'}>{m.cap_file_label()}</Label>
              <input id={uid + '-file'} class="cp-file" type="file" accept=".spz,.rad,.ply,.glb" onchange={onFileChange} required />
              <small class="cp-hint">{m.cap_file_hint()}</small>
            </div>
          {:else}
            <div class="cp-field">
              <Label for={uid + '-url'}>{m.cap_video_url()}</Label>
              <Input id={uid + '-url'} type="url" bind:value={videoUrl} placeholder="https://..." required />
            </div>
            <div class="cp-field">
              <span class="cp-label">{m.cap_video_mode()}</span>
              <div class="cp-seg" role="radiogroup" aria-label={m.cap_video_mode()}>
                <button type="button" role="radio" aria-checked={quality === 'fast'} onclick={() => (quality = 'fast')}>{m.cap_mode_fast()}</button>
                <button type="button" role="radio" aria-checked={quality === 'high'} onclick={() => (quality = 'high')}>{m.cap_mode_high()}</button>
              </div>
            </div>
          {/if}

          <div class="cp-field">
            <Label for={uid + '-sum'}>{m.cap_summary_label()}</Label>
            <Textarea id={uid + '-sum'} bind:value={summary} rows={2} maxlength={1000} />
          </div>

          <div class="cp-field">
            <Label for={uid + '-slug'}>{m.cap_entry_label()}</Label>
            <Input id={uid + '-slug'} bind:value={entrySlug} maxlength={120} placeholder={m.cap_entry_placeholder()} autocomplete="off" />
          </div>

          {#if problem}<p class="cp-err" role="alert">{problem}</p>{/if}

          <div class="cp-actions">
            <Button type="submit" size="sm" disabled={busy || !title.trim() || (mode === 'file' ? !file : !videoUrl.trim())}>
              {busy ? m.cap_uploading() : mode === 'file' ? m.cap_submit_file() : m.cap_submit_video()}
            </Button>
          </div>
        {/if}
      </form>
    {/if}

    {#if problem && !open}<p class="cp-err" role="alert">{problem}</p>{/if}

    {#if items.length}
      <ul class="cp-list">
        {#each items as item (item.id)}
          <li class="cp-item">
            <div class="cp-meta">
              <div class="cp-row">
                <strong>{item.title}</strong>
                <span class="cp-badge" class:ready={item.state === 'ready'} class:failed={item.state === 'failed'}>{stateLabel(item.state)}</span>
                <span class="cp-fmt">{item.format === 'video-job' ? 'video' : '.' + item.format}</span>
                {#if item.size > 0}<span class="cp-size">{sizeLabel(item.size)}</span>{/if}
              </div>
              {#if item.summary}<p class="cp-summary">{item.summary}</p>{/if}
              {#if item.error}<p class="cp-err">{item.error}</p>{/if}
            </div>
            <div class="cp-item-actions">
              {#if item.state === 'ready' && item.fileUrl}
                <Button variant="outline" size="sm" href={'/wiki/lihat/' + encodeURIComponent(item.viewerId)}>
                  <ExternalLink size={14} />{m.cap_open()}
                </Button>
              {/if}
              {#if item.canManage}
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={withdrawingId === item.id}
                  aria-label={m.vw_capture_withdraw()}
                  title={m.vw_capture_withdraw()}
                  onclick={() => void withdraw(item)}
                >
                  <Trash2 size={15} />
                </Button>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {:else if !open}
      <p class="cp-hint">{m.cap_empty()}</p>
    {/if}
  </section>
{/if}

<style>
  .cp { display: grid; gap: 12px; margin: 16px 24px 18px; padding: 14px 16px; border: 1px solid var(--border); border-radius: var(--r-card); background: color-mix(in oklab, var(--foreground) 2.5%, transparent); }
  @media (max-width: 767px) { .cp { margin: 14px 16px; } }
  .cp-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .cp-title { display: inline-flex; align-items: center; gap: 8px; }
  .cp-title h2 { margin: 0; font-size: 16px; font-weight: 750; letter-spacing: -0.01em; }
  .cp-form { display: grid; gap: 10px; padding-top: 10px; border-top: 1px solid var(--border); }
  .cp-seg { display: inline-flex; width: fit-content; padding: 3px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--foreground) 6%, transparent); }
  .cp-seg button { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 14px; border: 0; border-radius: var(--r-pill); background: none; color: var(--muted-foreground); font: inherit; font-size: 13.5px; font-weight: 600; cursor: pointer; }
  .cp-seg button[aria-selected='true'], .cp-seg button[aria-checked='true'] { background: var(--background); color: var(--foreground); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12); }
  .cp-field { display: grid; gap: 6px; }
  .cp-label { font-size: 14px; font-weight: 500; }
  .cp-file { font: inherit; font-size: 14px; padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--r-field); background: var(--background); color: var(--foreground); }
  .cp-hint { margin: 0; font-size: 13px; color: var(--muted-foreground); line-height: 1.45; }
  .cp-private { display: flex; align-items: flex-start; gap: 8px; margin: 0; padding: 10px 12px; border-radius: var(--r-field); background: color-mix(in oklab, var(--foreground) 5%, transparent); font-size: 13.5px; line-height: 1.45; color: var(--muted-foreground); }
  .cp-err { margin: 0; font-size: 13.5px; color: var(--destructive); }
  .cp-actions { display: flex; justify-content: flex-end; }
  .cp-list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
  .cp-item { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--r-field); background: var(--background); }
  .cp-meta { display: grid; gap: 4px; flex: 1 1 200px; min-width: 0; }
  .cp-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
  .cp-row strong { font-size: 14.5px; font-weight: 700; }
  .cp-badge { display: inline-flex; align-items: center; padding: 2px 9px; border-radius: var(--r-pill); font-size: 12px; font-weight: 600; background: color-mix(in oklab, var(--foreground) 7%, transparent); color: var(--muted-foreground); }
  .cp-badge.ready { background: color-mix(in oklab, var(--brand) 14%, transparent); color: var(--foreground); }
  .cp-badge.failed { background: color-mix(in oklab, var(--destructive) 14%, transparent); color: var(--destructive); }
  .cp-fmt, .cp-size { font-size: 12.5px; color: var(--muted-foreground); }
  .cp-summary { margin: 0; font-size: 13.5px; color: var(--muted-foreground); line-height: 1.4; }
  .cp-item-actions { display: flex; align-items: center; gap: 6px; }
</style>
