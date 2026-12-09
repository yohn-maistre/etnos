<script lang="ts">
  // The full-screen frame around a book: a bar with Tutup, the paper size, the takeout and the print button, and
  // the book under it. On paper only the book remains (the print rules hide the app behind it).
  import type { Snippet } from 'svelte'
  import { onMount } from 'svelte'
  import { Portal } from 'bits-ui'
  import { X, Printer, Download } from '@lucide/svelte'
  import * as Dropdown from '$lib/components/ui/dropdown-menu/index.js'
  import { m } from '../../paraglide/messages.js'
  import type { PageSize } from './book.ts'

  let { label, size = $bindable('A4'), downloads = [], canPrint = true, onClose, tools, children }: {
    label: string
    size?: PageSize
    downloads?: { href: string; label: string }[]
    canPrint?: boolean
    onClose: () => void
    tools?: Snippet
    children: Snippet
  } = $props()
  let close = $state<HTMLButtonElement | null>(null)
  onMount(() => {
    close?.focus()
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[data-dropdown-menu-content]')) onClose() }
    addEventListener('keydown', esc)
    document.documentElement.classList.add('cetak-open')
    return () => { removeEventListener('keydown', esc); document.documentElement.classList.remove('cetak-open') }
  })
</script>

<Portal>
  <div class="cetak-root" role="dialog" aria-modal="true" aria-label={label}>
    <div class="ck-bar">
      <button type="button" bind:this={close} class="ck-btn" aria-label={m.common_close()} onclick={onClose}><X size={18} aria-hidden="true" /><span class="ck-hide-sm">{m.common_close()}</span></button>
      <div class="ck-bar-mid">
        {@render tools?.()}
        <div class="ck-sizes" role="radiogroup" aria-label={m.cetak_size()}>
          {#each ['A4', 'A5'] as const as s (s)}<button type="button" role="radio" aria-checked={size === s} class:on={size === s} onclick={() => (size = s)}>{s}</button>{/each}
        </div>
      </div>
      <div class="ck-bar-end">
        {#if downloads.length}
          <Dropdown.Root>
            <Dropdown.Trigger class="ck-btn" aria-label={m.cetak_download()}><Download size={17} aria-hidden="true" /><span class="ck-hide-sm">{m.cetak_download()}</span></Dropdown.Trigger>
            <Dropdown.Content align="end">
              {#each downloads as d (d.href)}<Dropdown.Item onSelect={() => { location.href = d.href }}>{d.label}</Dropdown.Item>{/each}
            </Dropdown.Content>
          </Dropdown.Root>
        {/if}
        <button type="button" class="ck-btn ck-primary" disabled={!canPrint} onclick={() => print()}><Printer size={17} aria-hidden="true" /><span class="ck-hide-sm">{m.cetak_print()}</span><span class="ck-show-sm">{m.cetak_print_short()}</span></button>
      </div>
    </div>
    <div class="ck-stage">{@render children()}</div>
  </div>
</Portal>

<style>
  .cetak-root { position: fixed; inset: 0; z-index: 70; overflow-y: auto; overscroll-behavior: contain; background: var(--page-ground, var(--background)); color: var(--foreground); }
  .ck-bar { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 60px; padding: 10px 16px; background: color-mix(in oklab, var(--background) 86%, transparent); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); border-bottom: 1px solid var(--border); }
  .ck-bar-mid, .ck-bar-end { display: flex; align-items: center; gap: 8px; }
  .ck-bar-mid { flex: 1; justify-content: center; min-width: 0; }
  .ck-bar > :global(*) { flex-shrink: 0; }
  .ck-bar > .ck-bar-mid { flex-shrink: 1; }
  .ck-bar :global(.ck-btn) { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 40px; min-width: 40px; padding: 0 14px; border: 1px solid var(--border); border-radius: var(--r-pill); background: var(--background); color: var(--foreground); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; transition: background-color 160ms ease; }
  .ck-bar :global(.ck-btn:hover) { background: color-mix(in oklab, var(--foreground) 4%, var(--background)); }
  .ck-bar :global(.ck-btn:focus-visible), .ck-sizes button:focus-visible { outline: 2px solid var(--ring, var(--brand)); outline-offset: 2px; }
  .ck-bar .ck-primary { border-color: transparent; background: var(--foreground); color: var(--background); }
  .ck-bar .ck-primary:hover { background: color-mix(in oklab, var(--foreground) 88%, var(--background)); }
  .ck-bar .ck-primary:disabled { opacity: 0.5; cursor: default; }
  .ck-sizes { display: inline-flex; padding: 3px; border: 1px solid var(--border); border-radius: var(--r-pill); }
  .ck-sizes button { min-height: 34px; min-width: 44px; padding: 0 10px; border: 0; border-radius: var(--r-pill); background: transparent; color: var(--muted-foreground); font: inherit; font-size: 13.5px; font-weight: 650; font-variant-numeric: tabular-nums; cursor: pointer; }
  .ck-sizes button.on { background: var(--foreground); color: var(--background); }
  .ck-stage { padding: 20px 16px 56px; }
  .ck-show-sm { display: none; }
  @media (max-width: 560px) {
    .ck-bar { padding: 8px 10px; gap: 6px; }
    .ck-hide-sm { display: none; }
    .ck-show-sm { display: inline; }
    .ck-bar-mid { justify-content: flex-start; }
    .ck-bar :global(.ck-btn) { padding: 0 12px; }
    .ck-stage { padding: 12px 10px 40px; }
  }
  @media print {
    :global(html.cetak-open body > :not(.cetak-root)) { display: none !important; }
    :global(html.cetak-open), :global(html.cetak-open body) { color-scheme: light !important; background: #fff !important; }
    .cetak-root { position: static; overflow: visible; background: #fff; color: #111; }
    .ck-bar { display: none; }
    .ck-stage { padding: 0; }
  }
</style>
