<script lang="ts">
  import { newsOutletMonogram } from './news.svelte'
  let {
    outlet,
    compact = false,
    class: className = '',
  }: { outlet: string; compact?: boolean; class?: string } = $props()
  const monogram = $derived(newsOutletMonogram(outlet))
</script>

<span
  class="news-outlet-tile {className}"
  class:compact
  aria-hidden="true"
>
  <strong class="news-outlet-monogram">{monogram}</strong>
  {#if !compact}<span class="news-outlet-label">{outlet}</span>{/if}
</span>

<style>
  .news-outlet-tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    width: 100%;
    height: 100%;
    padding: 12px;
    text-align: center;
    background: linear-gradient(
      145deg,
      var(--secondary),
      color-mix(in srgb, var(--foreground) 6%, var(--secondary))
    );
    color: var(--foreground);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--foreground) 9%, transparent);
    user-select: none;
  }
  .news-outlet-tile.compact {
    padding: 4px;
    gap: 0;
  }
  .news-outlet-monogram {
    font-family: var(--font-sans, inherit);
    font-size: 24px;
    font-weight: 760;
    line-height: 1;
    letter-spacing: -0.04em;
    color: color-mix(in srgb, var(--foreground) 86%, transparent);
  }
  .news-outlet-tile.compact .news-outlet-monogram {
    font-size: 13px;
    letter-spacing: -0.02em;
  }
  .news-outlet-label {
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--muted-foreground);
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
