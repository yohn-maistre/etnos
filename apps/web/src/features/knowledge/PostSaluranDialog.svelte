<script lang="ts">
  // Lazy-loaded dialog launched from PostCard dropdown:
  // - mode === 'usulan': propose a structured knowledge card from this post into Periksa (POST /v1/communities/:id/saluran/usulan)
  // - mode === 'plant': opt-in Pl@ntNet identification on a photo from a PUBLIC community post ONLY (POST /v1/communities/:id/saluran/plant-id)
  import { untrack } from 'svelte'
  import { Leaf, Sparkles } from '@lucide/svelte'
  import * as Dialog from '$lib/components/ui/dialog/index.js'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import Choice from '../../components/Choice.svelte'
  import { request, type MediaAttachment, type Post } from '../../lib/api'
  import { notify } from '../../lib/notifications.svelte'
  import { m } from '../../paraglide/messages.js'

  type SpeciesHit = { scientificName: string; commonNames: string[]; score: number }

  let {
    open = $bindable(false),
    mode,
    post,
    isPublic = false,
  }: {
    open: boolean
    mode: 'usulan' | 'plant'
    post: Post
    isPublic?: boolean
  } = $props()

  const uid = $props.id()
  const photos = $derived((post.media ?? []) as MediaAttachment[])

  // Usulan state
  let jenis = $state<'kata' | 'tentang' | 'entri-baru' | 'nilai'>('tentang'),
    subject = $state(''),
    statement = $state(''),
    source = $state('')

  // Pl@ntNet state
  let mediaId = $state(''),
    organ = $state<'auto' | 'leaf' | 'flower' | 'fruit' | 'bark'>('auto'),
    species = $state<SpeciesHit[] | null>(null)

  let busy = $state(false),
    problem = $state('')

  $effect(() => {
    if (!open) return
    untrack(() => {
      problem = ''
      species = null
      if (mode === 'plant') {
        mediaId = photos[0]?.id ?? ''
      } else {
        if (!subject) subject = (post.content?.title ?? '').trim().slice(0, 120)
        if (!statement) statement = post.text.replace(/\s+/g, ' ').trim().slice(0, 280)
        if (!source) source = post.author.name
      }
    })
  })

  async function submitUsulan(e: SubmitEvent) {
    e.preventDefault()
    if (busy || !subject.trim() || !statement.trim() || !source.trim()) return
    busy = true
    problem = ''
    try {
      await request('/v1/communities/' + encodeURIComponent(post.community_id) + '/saluran/usulan', {
        jenis,
        subject: subject.trim(),
        statement: statement.trim(),
        source: source.trim(),
        postId: post.id,
      })
      notify(m.sal_usulan_sent())
      open = false
    } catch (err) {
      problem = err instanceof Error ? err.message : m.se_failed()
    } finally {
      busy = false
    }
  }

  async function runPlantId(e: SubmitEvent) {
    e.preventDefault()
    if (!isPublic || busy || !mediaId) return
    busy = true
    problem = ''
    species = null
    try {
      const res = await request<{ species: SpeciesHit[]; claim: unknown }>(
        '/v1/communities/' + encodeURIComponent(post.community_id) + '/saluran/plant-id',
        { mediaId, organ },
      )
      species = res.species ?? []
      if (res.claim) notify(m.sal_plant_sent())
    } catch (err) {
      problem = err instanceof Error ? err.message : m.se_failed()
    } finally {
      busy = false
    }
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Content class="etnos-dialog">
    {#if mode === 'plant' && isPublic}
      <Dialog.Header>
        <Dialog.Title class="psd-title"><Leaf size={18} aria-hidden="true" />{m.sal_plant_dialog()}</Dialog.Title>
        <Dialog.Description>{m.sal_plant_dialog_hint()}</Dialog.Description>
      </Dialog.Header>
      <form class="psd-form" onsubmit={runPlantId}>
        {#if photos.length > 1}
          <div class="psd-field">
            <span class="psd-label">{m.sal_plant_photo()}</span>
            <div class="psd-pics" role="radiogroup" aria-label={m.sal_plant_photo()}>
              {#each photos as p (p.id)}
                <button type="button" role="radio" aria-checked={mediaId === p.id} class="psd-pic" onclick={() => (mediaId = p.id)}>
                  <img src={p.url} alt={p.alt} loading="lazy" />
                </button>
              {/each}
            </div>
          </div>
        {:else if photos[0]}
          <img class="psd-single" src={photos[0].url} alt={photos[0].alt} />
        {/if}

        <div class="psd-field">
          <Label for={uid + '-organ'}>{m.sal_plant_organ()}</Label>
          <Choice
            id={uid + '-organ'}
            value={organ}
            onchange={(v) => (organ = v as typeof organ)}
            items={[
              { value: 'auto', label: m.sal_organ_auto() },
              { value: 'leaf', label: m.sal_organ_leaf() },
              { value: 'flower', label: m.sal_organ_flower() },
              { value: 'fruit', label: m.sal_organ_fruit() },
              { value: 'bark', label: m.sal_organ_bark() },
            ]}
          />
        </div>

        {#if problem}<p class="psd-err" role="alert">{problem}</p>{/if}

        {#if species !== null}
          {#if species.length === 0}
            <p class="psd-hint">{m.sal_plant_none()}</p>
          {:else}
            <div class="psd-results">
              <span class="psd-label">{m.sal_plant_results()}</span>
              <ul>
                {#each species as s (s.scientificName)}
                  <li>
                    <strong><i>{s.scientificName}</i></strong>
                    <span class="psd-pct">{Math.round(s.score * 100)}%</span>
                    {#if s.commonNames.length}<small>{s.commonNames.join(', ')}</small>{/if}
                  </li>
                {/each}
              </ul>
            </div>
          {/if}
        {/if}

        <Dialog.Footer>
          <Button type="button" variant="ghost" onclick={() => (open = false)}>{m.common_close()}</Button>
          <Button type="submit" disabled={busy || !mediaId}>{busy ? m.sal_plant_running() : m.sal_plant_run()}</Button>
        </Dialog.Footer>
      </form>
    {:else}
      <Dialog.Header>
        <Dialog.Title class="psd-title"><Sparkles size={18} aria-hidden="true" />{m.sal_usulan_title()}</Dialog.Title>
        <Dialog.Description>{m.sal_usulan_hint()}</Dialog.Description>
      </Dialog.Header>
      <form class="psd-form" onsubmit={submitUsulan}>
        <div class="psd-field">
          <Label for={uid + '-kind'}>{m.sal_usulan_kind()}</Label>
          <Choice
            id={uid + '-kind'}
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
        <div class="psd-field">
          <Label for={uid + '-subj'}>{m.sal_usulan_subject()}</Label>
          <Input id={uid + '-subj'} bind:value={subject} maxlength={120} placeholder={m.sal_usulan_subject_ph()} required />
        </div>
        <div class="psd-field">
          <Label for={uid + '-stmt'}>{m.sal_usulan_statement()}</Label>
          <Textarea id={uid + '-stmt'} bind:value={statement} rows={3} maxlength={500} placeholder={m.sal_usulan_statement_ph()} required />
        </div>
        <div class="psd-field">
          <Label for={uid + '-src'}>{m.sal_usulan_source()}</Label>
          <Input id={uid + '-src'} bind:value={source} maxlength={300} placeholder={m.sal_usulan_source_ph()} required />
        </div>
        {#if problem}<p class="psd-err" role="alert">{problem}</p>{/if}
        <Dialog.Footer>
          <Button type="button" variant="ghost" onclick={() => (open = false)}>{m.common_cancel()}</Button>
          <Button type="submit" disabled={busy || !subject.trim() || !statement.trim() || !source.trim()}>{m.sal_usulan_submit()}</Button>
        </Dialog.Footer>
      </form>
    {/if}
  </Dialog.Content>
</Dialog.Root>

<style>
  :global(.psd-title) { display: inline-flex; align-items: center; gap: 8px; }
  .psd-form { display: grid; gap: 12px; margin-top: 8px; }
  .psd-field { display: grid; gap: 6px; }
  .psd-label { font-size: 14px; font-weight: 550; }
  .psd-pics { display: grid; grid-template-columns: repeat(auto-fill, minmax(76px, 1fr)); gap: 8px; }
  .psd-pic { aspect-ratio: 1; padding: 0; border: 0; border-radius: var(--r-field); overflow: hidden; background: var(--muted); cursor: pointer; }
  .psd-pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .psd-pic[aria-checked='true'] { outline: 3px solid var(--brand, var(--foreground)); outline-offset: -3px; }
  .psd-single { width: 100%; max-height: 200px; object-fit: cover; border-radius: var(--r-field); }
  .psd-results { display: grid; gap: 6px; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--r-field); background: color-mix(in oklab, var(--foreground) 3%, transparent); }
  .psd-results ul { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
  .psd-results li { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 10px; font-size: 14px; }
  .psd-results small { flex-basis: 100%; font-size: 12.5px; color: var(--muted-foreground); }
  .psd-pct { font-size: 12.5px; font-weight: 650; color: var(--brand); font-variant-numeric: tabular-nums; }
  .psd-hint { margin: 0; font-size: 13.5px; color: var(--muted-foreground); }
  .psd-err { margin: 0; font-size: 13.5px; color: var(--destructive); }
</style>
