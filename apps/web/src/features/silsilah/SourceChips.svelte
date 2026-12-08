<script lang="ts">
  // Compact provenance row for every Silsilah claim: source chips (with locator and optional link), basis,
  // Periksa state, and signing lembaga adat badges.
  import { ExternalLink, ShieldCheck } from '@lucide/svelte'
  import { m } from '../../paraglide/messages.js'
  import {
    basisLabel,
    formatSourceChip,
    stateLabel,
    uniqueSources,
    type Basis,
    type ClaimState,
    type MessageLookup,
    type SourceRef,
  } from './silsilah.ts'

  let {
    sources = [],
    bases = [],
    state,
    attested = [],
  }: {
    sources?: SourceRef[]
    bases?: Basis[]
    state?: ClaimState
    attested?: string[]
  } = $props()

  const msgs = m as unknown as MessageLookup
  const deduped = $derived(uniqueSources(sources))
</script>

<div class="sl-prov">
  {#each deduped as src (src.id + '\u0000' + src.at)}
    {#if src.url}
      <a class="sl-chip sl-src" href={src.url} target="_blank" rel="noreferrer">
        <span>{formatSourceChip(src)}</span>
        <ExternalLink size={11} aria-hidden="true" />
      </a>
    {:else}
      <span class="sl-chip sl-src">{formatSourceChip(src)}</span>
    {/if}
  {/each}
  {#each bases as b (b)}
    <span class="sl-chip sl-basis">{basisLabel(b, msgs)}</span>
  {/each}
  {#if state}
    <span class="sl-chip sl-state" data-state={state}>{stateLabel(state, msgs)}</span>
  {/if}
  {#if attested.length}
    <span class="sl-chip sl-attested">
      <ShieldCheck size={12} aria-hidden="true" />
      <span>{m.silsilah_attested_by({ names: attested.join(', ') })}</span>
    </span>
  {/if}
</div>

<style>
  .sl-prov { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px; }
  .sl-chip { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; padding: 3px 10px; border-radius: var(--r-pill); font-size: 12.5px; line-height: 1.35; overflow-wrap: anywhere; }
  .sl-src { border: 1px solid var(--border); background: var(--background); color: var(--foreground); text-decoration: none; font-weight: 500; }
  a.sl-src:hover { border-color: color-mix(in oklab, var(--foreground) 35%, transparent); }
  .sl-basis { background: color-mix(in oklab, var(--foreground) 6%, transparent); color: var(--muted-foreground); font-weight: 550; }
  .sl-state { background: color-mix(in oklab, var(--foreground) 4%, transparent); color: var(--muted-foreground); }
  .sl-state[data-state='diperiksa'] { background: color-mix(in oklab, var(--brand) 14%, transparent); color: var(--foreground); font-weight: 600; }
  .sl-state[data-state='dipersoalkan'] { background: color-mix(in oklab, var(--destructive) 12%, transparent); color: var(--foreground); font-weight: 600; }
  .sl-attested { background: color-mix(in oklab, var(--brand) 12%, transparent); color: var(--foreground); font-weight: 600; }
</style>
