<script lang="ts">
  import type { WelcomeArtwork } from '../lib/site-branding'
  let { artwork, decorative = false, phoneBand = false, onerror }: {
    artwork: WelcomeArtwork
    decorative?: boolean
    /** The welcome screen on phones shows only a strip of the print; the browser then loads the band (site-branding.ts). */
    phoneBand?: boolean
    onerror?: () => void
  } = $props()
  let failed = $state(false),
    // The ink filter paints solid accent over an image that has not arrived yet, so the print stays hidden until
    // it has loaded.
    loaded = $state(false)
  const uid = $props.id()
  const filterId = 'landscape-ink-' + uid
</script>
<!-- Extract ink density, then print it with the current accent on the current
     paper. Original generated assets stay unchanged; no per-palette downloads. -->
<svg class="landscape-filter" aria-hidden="true" focusable="false" width="0" height="0">
  <defs><filter id={filterId} x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
    <feColorMatrix in="SourceGraphic" type="luminanceToAlpha" result="density"/>
    <feComponentTransfer in="density" result="ink-mask"><feFuncA type="linear" slope="-1.5" intercept="1.4"/></feComponentTransfer>
    <feFlood style="flood-color:var(--brand)" result="ink"/>
    <feComposite in="ink" in2="ink-mask" operator="in" result="print"/>
    <feFlood style="flood-color:#f4f0e5" result="paper"/>
    <feMerge><feMergeNode in="paper"/><feMergeNode in="print"/></feMerge>
  </filter></defs>
</svg>
{#snippet print()}<img class="landscape-print" src={artwork.src} width={artwork.width} height={artwork.height} alt={decorative ? '' : artwork.description} style={'filter:url(#' + filterId + ');' + (loaded ? '' : 'visibility:hidden')} decoding="async" onload={() => (loaded = true)} onerror={() => { failed = true; onerror?.() }}/>{/snippet}
{#if !failed}{#if phoneBand && artwork.band}<picture style="display:contents"><source media="(max-width: 699px)" srcset={artwork.band.src} width={artwork.band.width} height={artwork.band.height} />{@render print()}</picture>{:else}{@render print()}{/if}{/if}
