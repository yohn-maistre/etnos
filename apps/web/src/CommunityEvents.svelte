<script lang="ts">
  // The Acara tab of a community: what is coming and what has passed. The node lists only events the reader
  // may see (src/events.ts); a private community answers like a missing one to outsiders.
  import { CalendarDays } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import EventList from './EventList.svelte'
  import { request, type EventItem } from './api'
  let { communityId, member = false, onCreate }: { communityId: string; member?: boolean; onCreate?: () => void } = $props()
  let upcoming = $state<EventItem[] | null>(null), past = $state<EventItem[]>([]), failed = $state(false)
  $effect(() => {
    const id = communityId, abort = new AbortController()
    upcoming = null; past = []; failed = false
    Promise.all([
      request<{ items: EventItem[] }>(`/v1/events?community=${encodeURIComponent(id)}&limit=30`, undefined, abort.signal, true),
      request<{ items: EventItem[] }>(`/v1/events?community=${encodeURIComponent(id)}&when=past&limit=10`, undefined, abort.signal, true),
    ]).then(([next, before]) => { if (!abort.signal.aborted) { upcoming = next.items; past = before.items } })
      .catch(() => { if (!abort.signal.aborted) failed = true })
    return () => abort.abort()
  })
</script>

<div class="community-events">
  {#if failed}<p class="ce-note" role="alert">Daftar acara belum dapat dimuat.</p>
  {:else if upcoming === null}<p class="ce-note" role="status">Memuat acara…</p>
  {:else}
    <section aria-labelledby="ce-upcoming">
      <h2 id="ce-upcoming">Akan datang</h2>
      {#if upcoming.length}<EventList items={upcoming} showCommunity={false} />
      {:else}<div class="ce-empty">
          <CalendarDays size={22} aria-hidden="true" />
          <p>Belum ada acara yang akan datang di komunitas ini. Pakai alat Acara saat menulis, atau tag @aksara di percakapan dan minta dibuatkan draf acara.</p>
          {#if member && onCreate}<Button size="sm" variant="outline" onclick={onCreate}>Buat acara</Button>{/if}
        </div>{/if}
    </section>
    {#if past.length}<section aria-labelledby="ce-past">
        <h2 id="ce-past">Sudah lewat</h2>
        <EventList items={past} showCommunity={false} />
      </section>{/if}
  {/if}
</div>

<style>
  .community-events { --gutter: 16px; display: grid; gap: 22px; padding: 18px var(--gutter) 16px; }
  h2 { margin: 0 0 4px; font-size: 18px; font-weight: 800; letter-spacing: -0.012em; }
  .ce-note { margin: 0; font-size: 14.5px; color: var(--muted-foreground); }
  .ce-empty { display: grid; justify-items: start; gap: 10px; padding: 14px 0 4px; color: var(--muted-foreground); }
  .ce-empty p { margin: 0; max-width: 56ch; font-size: 14.5px; line-height: 1.45; }
  @media (min-width: 768px) { .community-events { --gutter: 24px; } }
</style>
