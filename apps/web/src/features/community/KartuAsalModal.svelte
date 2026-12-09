<script lang="ts">
  // Printable QR Kartu Asal sheet (single card or 4-up A4 cut-sheet) for public Kios offers.
  // Follows CetakShell's print isolation pattern (html.kartu-asal-open) so dark themes never bleed onto PDFs.
  import { onMount } from 'svelte'
  import { Portal } from 'bits-ui'
  import { Printer, X } from '@lucide/svelte'
  import { qrSvg } from '../../lib/qr'
  import { m } from '../../paraglide/messages.js'

  export type KartuAsalItem = {
    id: string
    title: string
    maker: string
    communityTitle?: string
    place?: string | null
    priceText: string
    unit?: string
  }

  let { item, onClose }: { item: KartuAsalItem; onClose: () => void } = $props()
  let layout = $state<'single' | 'four'>('single')
  let closeBtn = $state<HTMLButtonElement | null>(null)

  const tagUrl = $derived((typeof location !== 'undefined' ? location.origin : 'https://etnos.space') + '/square/' + encodeURIComponent(item.id))
  const singleQr = $derived(qrSvg(tagUrl, 148))
  const gridQr = $derived(qrSvg(tagUrl, 104))
  const pageRule = $derived(layout === 'four' ? '@page { size: A4 portrait; margin: 10mm; }' : '@page { size: auto; margin: 12mm; }')

  onMount(() => {
    closeBtn?.focus()
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', esc)
    document.documentElement.classList.add('kartu-asal-open')
    return () => {
      removeEventListener('keydown', esc)
      document.documentElement.classList.remove('kartu-asal-open')
    }
  })
</script>

<svelte:head>{@html '<style data-kartu-asal>' + pageRule + '</style>'}</svelte:head>

<Portal>
  <div class="kartu-asal-backdrop" role="dialog" aria-modal="true" aria-labelledby={'ka-title-' + item.id}>
    <div class="ka-bar">
      <button type="button" bind:this={closeBtn} onclick={onClose}><X size={16} aria-hidden="true" /><span>{m.common_close()}</span></button>
      <div class="ka-layouts" role="radiogroup" aria-label={m.oc_layout_label()}>
        <button type="button" role="radio" aria-checked={layout === 'single'} class:on={layout === 'single'} onclick={() => (layout = 'single')}>{m.oc_layout_one()}</button>
        <button type="button" role="radio" aria-checked={layout === 'four'} class:on={layout === 'four'} onclick={() => (layout = 'four')}>{m.oc_layout_four()}</button>
      </div>
      <button type="button" class="ka-print" onclick={() => print()}><Printer size={16} aria-hidden="true" /><span>{m.oc_print()}</span></button>
    </div>

    <div class="ka-sheet" class:ka-sheet-four={layout === 'four'}>
      {#if layout === 'single'}
        <article class="ka-card">
          <div class="ka-meta">
            <h2 id={'ka-title-' + item.id}>{item.title}</h2>
            <p class="ka-maker">{m.oc_maker()} <strong>{item.maker}</strong>{#if item.communityTitle} · {item.communityTitle}{/if}</p>
            {#if item.place}<p class="ka-place">{m.oc_origin({ place: item.place })}</p>{/if}
            <p class="ka-price">{item.priceText}{#if item.unit} · {item.unit}{/if}</p>
            <p class="ka-hint">{m.oc_scan()}</p>
            <small class="ka-url">{m.oc_kicker()} · {tagUrl}</small>
          </div>
          <div class="ka-qr">{@html singleQr}</div>
        </article>
      {:else}
        <h2 id={'ka-title-' + item.id} class="sr-only">{item.title}</h2>
        <div class="ka-grid-4">
          {#each [0, 1, 2, 3] as idx (idx)}
            <div class="ka-cut-cell">
              <article class="ka-card ka-card-compact">
                <div class="ka-compact-top">
                  <div class="ka-meta">
                    <h3>{item.title}</h3>
                    <p class="ka-maker">{m.oc_maker()} <strong>{item.maker}</strong>{#if item.communityTitle} · {item.communityTitle}{/if}</p>
                    {#if item.place}<p class="ka-place">{m.oc_origin({ place: item.place })}</p>{/if}
                    <p class="ka-price">{item.priceText}{#if item.unit} · {item.unit}{/if}</p>
                  </div>
                  <div class="ka-qr ka-qr-compact">{@html gridQr}</div>
                </div>
                <p class="ka-hint">{m.oc_scan()}</p>
                <small class="ka-url">{m.oc_kicker()} · {tagUrl}</small>
              </article>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  </div>
</Portal>

<style>
  .kartu-asal-backdrop { position: fixed; inset: 0; z-index: 75; overflow-y: auto; overscroll-behavior: contain; background: var(--page-ground, var(--background)); color: var(--foreground); }
  .ka-bar { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; min-height: 60px; padding: 10px 16px; background: color-mix(in oklab, var(--background) 88%, transparent); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); border-bottom: 1px solid var(--border); }
  .ka-bar > button { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 14px; border: 1px solid var(--border); border-radius: var(--r-pill); background: var(--background); color: var(--foreground); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
  .ka-bar > button:hover { background: color-mix(in oklab, var(--foreground) 4%, var(--background)); }
  .ka-bar .ka-print { border-color: transparent; background: var(--foreground); color: var(--background); }
  .ka-bar .ka-print:hover { background: color-mix(in oklab, var(--foreground) 88%, var(--background)); }
  .ka-layouts { display: inline-flex; padding: 3px; border: 1px solid var(--border); border-radius: var(--r-pill); background: var(--background); }
  .ka-layouts button { min-height: 34px; padding: 0 12px; border: 0; border-radius: var(--r-pill); background: transparent; color: var(--muted-foreground); font: inherit; font-size: 13.5px; font-weight: 600; cursor: pointer; }
  .ka-layouts button.on { background: var(--foreground); color: var(--background); }
  .ka-bar button:focus-visible, .ka-layouts button:focus-visible { outline: 2px solid var(--ring, var(--brand)); outline-offset: 2px; }
  .ka-sheet { max-width: 580px; margin: 24px auto; padding: 16px; }
  .ka-sheet.ka-sheet-four { max-width: 820px; }
  .ka-card { display: flex; gap: 18px; align-items: center; justify-content: space-between; padding: 22px 24px; background: #fff; color: #141414; border: 1.5px solid #141414; border-radius: var(--r-card); }
  .ka-meta { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .ka-meta h2, .ka-meta h3 { margin: 0; font-size: 19px; line-height: 1.2; font-weight: 800; overflow-wrap: anywhere; }
  .ka-maker, .ka-place, .ka-price, .ka-hint { margin: 2px 0 0; font-size: 13px; line-height: 1.4; }
  .ka-price { font-weight: 700; font-variant-numeric: tabular-nums; }
  .ka-hint { color: #444; font-size: 11.5px; margin-top: 6px; }
  .ka-url { font-size: 10.5px; color: #555; word-break: break-all; margin-top: 2px; }
  .ka-qr { flex: none; border: 1px solid #e5e5e5; border-radius: var(--r-field); padding: 4px; background: #fff; }
  .ka-qr :global(svg) { display: block; }
  .ka-grid-4 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); background: #fff; border: 1px dashed #999; border-radius: var(--r-card); overflow: hidden; }
  .ka-cut-cell { padding: 16px; border: 1px dashed #999; margin: -1px 0 0 -1px; display: flex; }
  .ka-card-compact { flex-direction: column; align-items: stretch; gap: 8px; width: 100%; padding: 14px 16px; border-radius: var(--r-field); }
  .ka-compact-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
  .ka-card-compact h3 { font-size: 15.5px; }
  .ka-card-compact .ka-maker, .ka-card-compact .ka-place, .ka-card-compact .ka-price { font-size: 12px; }
  .ka-card-compact .ka-hint { font-size: 11px; margin-top: 2px; }
  .ka-card-compact .ka-url { font-size: 9.5px; }
  .ka-qr-compact { padding: 3px; }
  @media screen and (max-width: 640px) {
    .ka-bar { padding: 8px 10px; }
    .ka-bar > button span { display: none; }
    .ka-bar > button { padding: 0 12px; }
    .ka-card:not(.ka-card-compact) { flex-direction: column; text-align: center; }
    .ka-grid-4 { grid-template-columns: 1fr; }
  }
  @media print {
    :global(html.kartu-asal-open body > :not(.kartu-asal-backdrop)) { display: none !important; }
    :global(html.kartu-asal-open), :global(html.kartu-asal-open body) { color-scheme: light !important; background: #fff !important; color: #111 !important; margin: 0 !important; padding: 0 !important; }
    .kartu-asal-backdrop { position: static; inset: auto; overflow: visible; background: #fff !important; color: #111 !important; }
    .ka-bar { display: none !important; }
    .ka-sheet, .ka-sheet.ka-sheet-four { margin: 0; padding: 0; max-width: none; background: #fff !important; }
    .ka-grid-4 { display: grid !important; grid-template-columns: repeat(2, minmax(0, 1fr)) !important; border: 0; border-radius: 0; background: #fff; }
    .ka-cut-cell { padding: 6mm; border: 0.75pt dashed #888; break-inside: avoid; }
    .ka-card { break-inside: avoid; }
  }
</style>
