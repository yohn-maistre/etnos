<script lang="ts">
  import { CalendarDays } from '@lucide/svelte'
  import { bootReady } from '../../lib/boot-ready.svelte'
  import { m } from '../../paraglide/messages.js'

  type ChronicleTile = {
    day: string
    count: number
    level: 0 | 1 | 2 | 3 | 4
    hasSummary: boolean
  }
  type TilesPayload = {
    scope: 'node' | 'community' | 'group'
    id: string
    days: number
    tiles: ChronicleTile[]
  }

  let {
    scope = 'node',
    id = '',
  }: {
    scope?: 'node' | 'community' | 'group'
    id?: string
  } = $props()

  let tiles = $state<ChronicleTile[]>([])
  let pending = $state(true)

  const latestDay = $derived(tiles.length ? tiles[tiles.length - 1].day : '')

  function dayHref(day: string): string {
    const base = '/hari/' + encodeURIComponent(day)
    if (scope !== 'node' && id) {
      const q = new URLSearchParams({ scope, id })
      return base + '?' + q.toString()
    }
    return base
  }

  $effect(() => {
    const q = new URLSearchParams({ days: '84' })
    if (scope !== 'node' && id) {
      q.set('scope', scope)
      q.set('id', id)
    }
    const ctrl = new AbortController()
    pending = true
    fetch('/v1/chronicles/tiles?' + q.toString(), {
      credentials: 'same-origin',
      signal: ctrl.signal,
    })
      .then((r) => (r.ok ? (r.json() as Promise<TilesPayload>) : null))
      .then((data) => {
        if (!ctrl.signal.aborted && data && Array.isArray(data.tiles)) {
          tiles = data.tiles
        }
      })
      .catch(() => {})
      .finally(() => {
        bootReady.mark('jejak')
        if (!ctrl.signal.aborted) pending = false
      })
    return () => ctrl.abort()
  })
</script>

<section class="cx-context-block jejak-rail" aria-label={m.jejak_title()}>
  <div class="cx-section-head">
    <h2>
      <CalendarDays size={14} strokeWidth={2.1} aria-hidden="true" />
      <span>{m.jejak_title()}</span>
    </h2>
    {#if latestDay}
      <a href={dayHref(latestDay)} class="jejak-today-link">{m.jejak_subtitle()}</a>
    {:else}
      <span class="jejak-subtitle">{m.jejak_subtitle()}</span>
    {/if}
  </div>
  <div class="jejak-grid" aria-busy={pending}>
    {#if tiles.length}
      {#each tiles as tile (tile.day)}
        <a
          class="jejak-tile"
          class:has-summary={tile.hasSummary}
          data-level={tile.level}
          href={dayHref(tile.day)}
          title={m.jejak_tile_label({ day: tile.day, count: tile.count })}
          aria-label={m.jejak_tile_label({ day: tile.day, count: tile.count })}
        ></a>
      {/each}
    {:else}
      {#each Array.from({ length: 84 }) as _, idx (idx)}
        <span class="jejak-tile placeholder" data-level="0" aria-hidden="true"></span>
      {/each}
    {/if}
  </div>
</section>

<style>
  .jejak-rail h2 {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin: 0;
  }
  .jejak-today-link,
  .jejak-subtitle {
    font-size: 12px;
    color: var(--muted-foreground);
  }
  .jejak-today-link:hover {
    color: var(--foreground);
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .jejak-grid {
    display: grid;
    grid-auto-flow: column;
    grid-template-rows: repeat(7, 1fr);
    grid-auto-columns: 1fr;
    gap: 3px;
    padding-top: 2px;
  }
  .jejak-tile {
    display: block;
    position: relative;
    aspect-ratio: 1;
    min-width: 11px;
    border-radius: 3px;
    background: var(--surface-hairline, color-mix(in oklch, var(--foreground) 8%, transparent));
    transition: transform 140ms var(--ease-swing, ease), outline-color 140ms ease;
  }
  .jejak-tile[data-level='1'] {
    background: color-mix(in oklch, var(--brand) 28%, var(--background));
  }
  .jejak-tile[data-level='2'] {
    background: color-mix(in oklch, var(--brand) 52%, var(--background));
  }
  .jejak-tile[data-level='3'] {
    background: color-mix(in oklch, var(--brand) 76%, var(--background));
  }
  .jejak-tile[data-level='4'] {
    background: var(--brand);
  }
  .jejak-tile.has-summary::after {
    content: '';
    position: absolute;
    inset: 2px 2px auto auto;
    width: 3px;
    height: 3px;
    border-radius: 999px;
    background: var(--background);
  }
  a.jejak-tile:hover {
    transform: scale(1.18);
    z-index: 1;
  }
  a.jejak-tile:focus-visible {
    outline: 2px solid var(--brand);
    outline-offset: 1px;
  }
  @media (prefers-reduced-motion: reduce) {
    .jejak-tile,
    a.jejak-tile:hover {
      transition: none;
      transform: none;
    }
  }
</style>
