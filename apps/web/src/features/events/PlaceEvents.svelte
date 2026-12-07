<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  // "Acara di sini" and "Catatan acara" on a place entry (src/events/events.ts). Both come from public communities
  // only: upcoming events linked to this place or a place below it, and the notes their authors wrote after.
  import EventList from './EventList.svelte'
  import { eventWhen } from './event-time'
  import type { EventItem, EventNote } from '../../lib/api'
  let { events, notes, place }: { events: EventItem[]; notes: EventNote[]; place: string } = $props()
  const uid = $props.id()
</script>

{#if events.length}
  <section class="pe" aria-labelledby={uid + '-events'}>
    <h2 id={uid + '-events'}>{m.place_events_here()}</h2>
    <EventList items={events} showPlace={false} />
  </section>
{/if}
{#if notes.length}
  <section class="pe" aria-labelledby={uid + '-notes'}>
    <h2 id={uid + '-notes'}>{m.place_events_notes({ place })}</h2>
    <ul class="pe-notes">
      {#each notes as n (n.id)}<li>
          <a href={'/square/' + n.event.id + '#post-' + n.id} class:img={!!n.image}>
            <span class="pe-copy">
              <strong>{n.event.title}</strong>
              <span class="pe-text">{n.text}</span>
              <span class="pe-meta">{n.author} · {eventWhen(n.event.startsAt).split(' · ')[0]}</span>
            </span>
            {#if n.image}<img src={n.image.url} alt={n.image.alt} loading="lazy" decoding="async" />{/if}
          </a>
        </li>{/each}
    </ul>
  </section>
{/if}

<style>
  .pe { display: grid; gap: 6px; min-width: 0; }
  .pe h2 { margin: 0; font-size: 18px; font-weight: 800; letter-spacing: -0.012em; }
  .pe-notes { display: grid; margin: 0; padding: 0; list-style: none; }
  .pe-notes a { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0 16px; align-items: center; margin: 0 calc(var(--gutter, 16px) * -1); padding: 14px var(--gutter, 16px); color: inherit; text-decoration: none; transition: background-color 0.2s cubic-bezier(0.16, 1, 0.3, 1); }
  .pe-notes a.img { grid-template-columns: minmax(0, 1fr) 76px; }
  .pe-notes a:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .pe-notes a:focus-visible { outline: 2px solid var(--ring, var(--foreground)); outline-offset: -2px; border-radius: 12px; }
  .pe-copy { display: grid; gap: 4px; min-width: 0; }
  .pe-copy strong { font-size: 16px; font-weight: 700; line-height: 1.3; letter-spacing: -0.012em; }
  .pe-text { font-size: 14.5px; line-height: 1.4; color: color-mix(in oklab, var(--foreground) 78%, transparent); display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
  .pe-meta { font-size: 13.5px; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
  .pe-notes img { width: 76px; height: 76px; border-radius: 14px; object-fit: cover; background: var(--secondary); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--foreground) 8%, transparent); }
  @media (prefers-reduced-motion: reduce) { .pe-notes a { transition: none; } }
</style>
