<script lang="ts">
  // Aksara's event cards in a thread (src/events/events.ts): answers to "@aksara ada acara apa", the event draft read
  // from this thread, and the question after an event. The node writes them without a model; only the
  // thread's author edits, publishes or closes the draft.
  import { Sparkle, CalendarPlus, PencilLine, ArrowUpRight, LoaderCircle, Megaphone } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Badge } from '$lib/components/ui/badge/index.js'
  import EventList from './EventList.svelte'
  import { request, type EventThread, type EventDraft, type EventDraftField } from '../../lib/api'
  import { eventWhen } from './event-time'
  import { m } from '../../paraglide/messages.js'

  let { postId, replyCount = 0, onPublished }: { postId: string; replyCount?: number; onPublished?: (id: string) => void } = $props()
  let data = $state<EventThread | null>(null),
    editing = $state(false),
    busy = $state(false),
    error = $state(''),
    form = $state({ title: '', date: '', start: '', end: '', place: '' })

  $effect(() => {
    const id = postId
    void replyCount
    const abort = new AbortController()
    request<EventThread>(`/v1/posts/${id}/events`, undefined, abort.signal, true)
      .then((next) => { if (!abort.signal.aborted) data = next })
      .catch(() => {})
    return () => abort.abort()
  })

  const LABELS: [keyof Pick<EventDraft, 'title' | 'date' | 'start' | 'end' | 'place'>, string][] = [
    ['title', m.events_field_title()], ['date', m.events_field_date()], ['start', m.events_field_start()], ['end', m.events_field_end()], ['place', m.events_field_place()],
  ]
  function shown(key: string, f: EventDraftField) {
    if (f.value === null) return ''
    if (key === 'date') {
      const [y, mo, d] = f.value.split('-').map(Number)
      return eventWhen(Date.UTC(y, mo - 1, d, 3), null).split(' · ')[0]
    }
    if (key === 'start' || key === 'end') return f.value.replace(':', '.') + ' WIT'
    return f.value
  }
  const ready = $derived(!!data?.draft && !!data.draft.title.value && !!data.draft.date.value && !!data.draft.start.value)

  function edit(d: EventDraft) {
    form = { title: d.title.value ?? '', date: d.date.value ?? '', start: d.start.value ?? '', end: d.end.value ?? '', place: d.place.value ?? '' }
    error = ''
    editing = true
  }
  async function act(path: string, body: Record<string, unknown>) {
    if (!data?.draft || busy) return
    busy = true
    error = ''
    try {
      return await request<unknown>(`/v1/event-drafts/${data.draft.id}${path}`, { revision: data.draft.revision, ...body })
    } catch (e) {
      error = e instanceof Error ? e.message : m.events_draft_failed()
    } finally {
      busy = false
    }
  }
  async function save(e: SubmitEvent) {
    e.preventDefault()
    const d = data!.draft!, change: Record<string, string | null> = {}
    for (const [key] of LABELS) if ((form[key].trim() || null) !== d[key].value) change[key] = form[key].trim() || null
    if (!Object.keys(change).length) { editing = false; return }
    const next = await act('', change) as EventDraft | undefined
    if (next && data) { data = { ...data, draft: next }; editing = false }
  }
  async function publish(square: boolean) {
    const result = await act('/publish', { square }) as { postId: string } | undefined
    if (!result || !data?.draft) return
    data = { ...data, draft: { ...data.draft, state: 'published', postId: result.postId, text: data.register === 'tenang' ? 'Acara ini sudah terbit.' : 'Acara ini su terbit. Jangan lupa datang e.' } }
    onPublished?.(result.postId)
  }
  async function dismiss() {
    if (await act('/dismiss', {})) data = data ? { ...data, draft: null, answers: data.answers.filter((a) => a.kind !== 'draft') } : data
  }
  function writeNote() {
    const dock = document.getElementById('reply')
    dock?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
    dock?.querySelector<HTMLElement>('textarea,[contenteditable="true"]')?.focus({ preventScroll: true })
  }
</script>

{#snippet who()}
  <header class="te-who">
    <span class="te-mark" aria-hidden="true"><Sparkle size={15} /></span>
    <strong>Aksara</strong>
    <Badge variant="secondary" class="post-agent-badge">AI</Badge>
  </header>
{/snippet}

{#if data && (data.answers.length || data.followup)}
  <section class="thread-events" aria-label={m.events_from_aksara()}>
    {#each data.answers as a (a.postId)}
      <article class="te-card">
        {@render who()}
        <p class="te-text">{a.text} <a class="te-ask" href={'#post-' + a.postId}>{m.events_see_question()}</a></p>
        {#if a.kind === 'list' && a.items.length}<div class="te-list"><EventList items={a.items} /></div>{/if}
        {#if a.kind === 'draft' && data.draft}
          {@const d = data.draft}
          {#if d.state === 'published'}
            <div class="te-actions">
              {#if d.postId}<Button href={'/square/' + d.postId} variant="outline" size="sm"><ArrowUpRight size={15} />{m.events_see_event()}</Button>{/if}
              {#if d.squarePostId}<Button href={'/square/' + d.squarePostId} variant="ghost" size="sm">{m.events_on_square()}</Button>{/if}
            </div>
          {:else if editing}
            <form class="te-form" onsubmit={save}>
              <label><span>{m.events_field_title()}</span><Input bind:value={form.title} maxlength={120} required /></label>
              <div class="te-pair">
                <label><span>{m.events_field_date()}</span><Input type="date" bind:value={form.date} /></label>
                <label><span>{m.events_field_place()}</span><Input bind:value={form.place} maxlength={200} /></label>
              </div>
              <div class="te-pair">
                <label><span>{m.events_start_wit()}</span><Input type="time" bind:value={form.start} /></label>
                <label><span>{m.events_end_wit()}</span><Input type="time" bind:value={form.end} /></label>
              </div>
              <div class="te-actions">
                <Button type="submit" size="sm" disabled={busy}>{#if busy}<LoaderCircle size={15} class="animate-spin" />{/if}{m.common_save()}</Button>
                <Button type="button" variant="ghost" size="sm" disabled={busy} onclick={() => (editing = false)}>{m.common_cancel()}</Button>
              </div>
            </form>
          {:else}
            <dl class="te-fields">
              {#each LABELS as [key, label]}
                {@const f = d[key]}
                <div class="te-field">
                  <dt>{label}</dt>
                  <dd>
                    {#if f.value !== null}{#if key === 'place' && d.place.link}<a class="te-value te-place" href={'/wiki/' + d.place.link.slug}>{shown(key, f)}</a>{:else}<span class="te-value">{shown(key, f)}</span>{/if}
                    {:else if f.state === 'unclear'}<span class="te-open">{m.events_unclear()}</span>
                    {:else}<span class="te-none">{key === 'end' ? m.events_not_mentioned() : m.events_none()}</span>{/if}
                    {#if f.source}<a class="te-source" href={'#post-' + f.source.id}>{m.events_from({ author: f.source.author, excerpt: f.source.excerpt })}</a>
                    {:else if f.state === 'edited'}<span class="te-source">{m.events_edited()}</span>{/if}
                  </dd>
                </div>
              {/each}
            </dl>
            {#if d.canEdit}
              {#if !ready}<p class="te-hint">{m.events_ready_hint()}</p>{/if}
              <div class="te-publish" class:pair={d.canShareSquare}>
                <Button disabled={busy || !ready} onclick={() => publish(false)}>{#if busy}<LoaderCircle size={16} class="animate-spin" />{:else}<CalendarPlus size={16} />{/if}{m.events_publish()}</Button>
                {#if d.canShareSquare}<Button variant="outline" disabled={busy || !ready} onclick={() => publish(true)}><Megaphone size={16} />{m.events_also_square()}</Button>{/if}
              </div>
              <div class="te-tools">
                <Button size="sm" variant="ghost" disabled={busy} onclick={() => edit(d)}><PencilLine size={15} />{m.events_edit()}</Button>
                <Button size="sm" variant="ghost" class="te-dismiss" disabled={busy} onclick={dismiss}>{m.events_close_draft()}</Button>
              </div>
            {:else}<p class="te-hint">{m.events_author_only()}</p>{/if}
          {/if}
          {#if error}<p class="te-error" role="alert">{error}</p>{/if}
        {/if}
      </article>
    {/each}
    {#if data.followup}
      {@const f = data.followup}
      <article class="te-card">
        {@render who()}
        <p class="te-text">{f.text}</p>
        {#if f.note}<a class="te-note" href={'#post-' + f.note.id}><strong>{m.events_note()}</strong><span>{f.note.text}</span></a>
        {:else if f.canNote}<div class="te-actions"><Button size="sm" variant="outline" onclick={writeNote}><PencilLine size={15} />{m.events_write_note()}</Button></div>{/if}
      </article>
    {/if}
  </section>
{/if}

<style>
  .thread-events { display: grid; gap: 12px; margin: 12px 16px 16px; }
  @media (min-width: 768px) { .thread-events { margin-inline: 24px; } }
  .te-card { display: grid; gap: 10px; padding: 14px 16px; border: 1px solid var(--border); border-radius: 16px; background: var(--card, var(--background)); min-width: 0; }
  .te-who { display: flex; align-items: center; gap: 8px; font-size: 14.5px; }
  .te-who strong { font-weight: 700; }
  .te-mark { display: inline-grid; place-items: center; width: 28px; height: 28px; border-radius: 999px; background: var(--secondary); color: var(--foreground); }
  .te-text { margin: 0; font-size: 15px; line-height: 1.55; text-wrap: pretty; }
  .te-ask { margin-left: 4px; font-size: 13.5px; color: var(--muted-foreground); text-underline-offset: 3px; white-space: nowrap; }
  .te-list { --gutter: 16px; }
  .te-list :global(ul) { margin: 0; }
  .te-fields { display: grid; margin: 0; border-top: 1px solid var(--border); }
  .te-field { display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: 4px 14px; padding: 10px 0; border-bottom: 1px solid var(--border); }
  .te-field dt { font-size: 13.5px; color: var(--muted-foreground); padding-top: 1px; }
  .te-field dd { display: grid; gap: 3px; margin: 0; min-width: 0; }
  .te-value { font-size: 15px; font-weight: 650; line-height: 1.35; overflow-wrap: anywhere; }
  .te-place { justify-self: start; color: inherit; text-decoration: underline; text-decoration-color: color-mix(in oklab, var(--foreground) 35%, transparent); text-underline-offset: 4px; }
  .te-open { justify-self: start; padding: 2px 10px; border: 1px dashed color-mix(in oklab, var(--foreground) 40%, transparent); border-radius: 999px; font-size: 13.5px; font-weight: 550; }
  .te-none { font-size: 14.5px; color: var(--muted-foreground); }
  .te-source { font-size: 13px; line-height: 1.35; color: var(--muted-foreground); text-decoration: none; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
  a.te-source:hover { color: var(--foreground); text-decoration: underline; text-underline-offset: 3px; }
  .te-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .te-publish { display: grid; gap: 8px; }
  .te-publish.pair { grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); }
  .te-tools { display: flex; flex-wrap: wrap; gap: 4px; margin: -4px 0 0 -10px; }
  .te-tools :global(.te-dismiss) { color: var(--muted-foreground); }
  .te-hint { margin: 0; font-size: 13.5px; color: var(--muted-foreground); }
  .te-error { margin: 0; font-size: 13.5px; color: var(--destructive); }
  .te-form { display: grid; gap: 12px; }
  .te-form label { display: grid; gap: 5px; font-size: 13.5px; color: var(--muted-foreground); min-width: 0; }
  .te-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .te-note { display: grid; gap: 3px; padding: 10px 12px; border-radius: 12px; background: var(--secondary); color: inherit; text-decoration: none; font-size: 14.5px; }
  .te-note strong { font-size: 13.5px; font-weight: 650; }
  .te-note span { overflow-wrap: anywhere; }
  .te-card a:focus-visible { outline: 2px solid var(--ring, var(--foreground)); outline-offset: 2px; border-radius: 6px; }
  @media (max-width: 480px) {
    .te-field { grid-template-columns: minmax(0, 1fr); gap: 2px; }
    .te-pair { grid-template-columns: minmax(0, 1fr); }
  }
</style>
