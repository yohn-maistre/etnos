<script lang="ts" module>
  // What people are talking about, by place, language and topic. Seven days first; a quiet week widens to 30
  // days; with no labelled conversation at all it shows the most recorded things and says so.
  export type TalkedItem = {
    context: { id: string; slug: string; title: string; kind: string }
    posts: number
    threads: number
    people: number
    lead: { id: string; title: string; image?: string | null } | null
  }
  export type Recorded = { id: string; slug: string; title: string; kind: string; indexed: number }
</script>

<script lang="ts">
  import { onMount } from 'svelte'
  import { request, type Community } from '../../lib/api'
  import ExploreRow from './ExploreRow.svelte'
  import { m } from '../../paraglide/messages.js'
  import type { Ctx } from './explore-data'
  let {
    recorded,
    within = null,
    communities = [],
    initial = undefined,
    loading = false,
  }: {
    recorded: Ctx[]
    within?: Set<string> | null
    communities?: Community[]
    initial?: { days: number; items: TalkedItem[] } | null
    loading?: boolean
  } = $props()
  let fetched = $state<{ days: number; items: TalkedItem[] } | null>(null)
  const items = $derived(initial !== undefined ? (loading && !initial ? null : (initial?.items ?? [])) : (fetched?.items ?? null))
  const days = $derived(initial !== undefined ? (initial?.days ?? 7) : (fetched?.days ?? 7))
  onMount(() => {
    if (initial !== undefined) return
    const abort = new AbortController()
    const load = (d: number) => request<{ days: number; items: TalkedItem[] }>('/v1/contexts/talked?days=' + d, undefined, abort.signal, true)
    load(7)
      .then(async (r) => (r.items.length >= 3 ? r : await load(30)))
      .then((r) => (fetched = r))
      .catch(() => (fetched = { days: 7, items: [] }))
    return () => abort.abort()
  })
  const SIZE = 8
  const kindName: Record<string, string> = { place: m.facet_regency(), region: m.facet_customary_region(), language: m.dir_kind_language(), topic: m.dir_kind_topic() }
  const admission: Record<string, string> = { open: m.admission_open(), approval: m.admission_approval(), invite: m.community_invite_only() }
  type Row = { key: string; title: string; text?: string; meta: string; href: string; image?: string | null }

  const talked = $derived(
    (items ?? [])
      .filter((i) => !within || within.has(i.context.id))
      .slice(0, SIZE)
      .map<Row>((t) => ({
        key: 'c' + t.context.id,
        title: t.context.title,
        text: t.lead?.title || undefined,
        meta: [kindName[t.context.kind] ?? m.dir_kind_topic(), m.talked_people({ count: t.people }), m.talked_threads({ count: t.threads })].join(' · '),
        href: t.lead ? '/square/' + t.lead.id : '/wiki/' + t.context.slug,
        image: t.lead?.image ?? null,
      })),
  )
  // A quiet week leaves the list short. The most recorded topics, places and languages fill it, then communities.
  const filler = $derived.by(() => {
    const used = new Set((items ?? []).map((i) => i.context.id))
    const rows: Row[] = recorded
      .filter((c) => c.indexed > 0 && !used.has(c.id) && (!within || within.has(c.id)))
      .sort((a, b) => b.indexed - a.indexed)
      .map((c) => ({ key: 'x' + c.id, title: c.title, meta: (kindName[c.kind] ?? m.dir_kind_topic()) + ' · ' + m.talked_records({ count: c.indexed }), href: '/wiki/' + c.slug }))
    const rooms: Row[] = communities.map((c) => ({ key: 'k' + c.id, title: c.title, text: c.description, meta: m.shell_nav_communities() + ' · ' + (admission[c.admission] ?? ''), href: '/communities/' + c.id }))
    // Alternate, so one kind does not take the whole list.
    const mixed: Row[] = []
    for (let i = 0; mixed.length < rows.length + rooms.length; i++) {
      if (rows[i]) mixed.push(rows[i])
      if (rooms[i]) mixed.push(rooms[i])
    }
    return mixed
  })
  const shown = $derived(talked.length >= 3 ? talked : [...talked, ...filler].slice(0, SIZE))
</script>

{#if items === null}<p class="talked-note" role="status">{m.common_loading()}</p>
{:else if shown.length}
  {#if !talked.length}<p class="talked-note lead">{m.talked_quiet({ days })}</p>{/if}
  <ul class="open-list talked-list">
    {#each shown as r (r.key)}<ExploreRow title={r.title} text={r.text} meta={r.meta} href={r.href} image={r.image} />{/each}
  </ul>
  {#if talked.length}<p class="talked-note">{m.talked_note({ days })}</p>{/if}
{:else}<p class="talked-note">{m.talked_empty()}</p>{/if}

<style>
  .talked-note { margin: 12px 0 0; font-size: 13px; line-height: 1.5; color: var(--muted-foreground); max-width: 62ch; }
  .talked-note.lead { margin: 0 0 6px; }
</style>
