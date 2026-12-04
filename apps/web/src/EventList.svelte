<script lang="ts">
  // Events as Jelajah rows: the title, where and in which community, the time in WIT, and a date tile on the
  // right where other rows carry a thumbnail. Used on Jelajah, community pages, place pages and Aksara's answers.
  import ExploreRow from './ExploreRow.svelte'
  import { eventDay, eventClock } from './event-time'
  import type { EventItem } from './api'
  let { items, showCommunity = true, showPlace = true }: { items: EventItem[]; showCommunity?: boolean; showPlace?: boolean } = $props()
  // Where it happens as its author wrote it; the linked place stands in when nothing was written.
  const text = (e: EventItem) => [e.location || (showPlace ? e.place?.title ?? '' : ''), showCommunity ? e.community.title : ''].filter(Boolean).join(' · ')
  const meta = (e: EventItem) => {
    const d = eventDay(e.startsAt)
    const when = `${d.weekday} ${d.day} ${d.month} · ${eventClock(e.startsAt)}${e.endsAt ? ' sampai ' + eventClock(e.endsAt) : ''} WIT`
    return when + (e.going ? ` · ${e.going} ikut` : '') + (e.myResponse === 'going' ? ' · kamu ikut' : '')
  }
</script>

<ul class="open-list event-list">
  {#each items as e (e.id)}
    {@const d = eventDay(e.startsAt)}
    <ExploreRow title={e.title} text={text(e)} meta={meta(e)} href={'/square/' + e.id}>
      {#snippet art()}<span class="date-tile"><span>{d.weekday}</span><strong>{d.day}</strong><span>{d.month}</span></span>{/snippet}
    </ExploreRow>
  {/each}
</ul>

<style>
  .event-list { margin: 0; padding: 0; }
  .date-tile { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 0; line-height: 1.1; font-variant-numeric: tabular-nums; }
  .date-tile span { font-size: 12.5px; font-weight: 550; color: var(--muted-foreground); }
  .date-tile strong { font-size: 27px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.05; color: var(--foreground); }
</style>
