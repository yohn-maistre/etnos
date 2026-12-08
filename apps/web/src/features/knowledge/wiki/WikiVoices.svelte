<script lang="ts">
  import '../../../styles/screens/wiki.css'
  import { m } from '../../../paraglide/messages.js'
  // Voice bar: what this page rests on, from counts we actually hold. Every
  // segment carries a text label; widths follow those counts.
  import type { Voices } from './wiki-sources'
  let {
    voices,
    reviewer,
    reviewed,
    invite,
    current,
  }: {
    voices: Voices
    reviewer?: string
    reviewed?: string
    invite: { href?: string; onclick?: () => void }
    /** Review state of the version on screen. */
    current?: string
  } = $props()
  const segments = $derived(
    [
      { key: 'source', n: voices.sources, label: m.wv_sources({ count: voices.sources }) },
      { key: 'people', n: voices.people, label: m.wv_people({ count: voices.people }) },
      { key: 'agent', n: voices.agentRevisions, label: m.wv_agent({ count: voices.agentRevisions }) },
      { key: 'unreviewed', n: voices.unreviewedAgent, label: m.wv_unreviewed({ count: voices.unreviewedAgent }) },
      { key: 'pending', n: voices.pendingAgent, label: m.wv_pending({ count: voices.pendingAgent }) },
    ].filter((s) => s.n > 0),
  )
  const summary = $derived(segments.map((s) => s.label).join('; ') + (voices.people ? '' : '; ' + m.wv_no_people()))
</script>

<div class="wiki-voices">
  {#if segments.length}
    <div class="voice-bar" role="img" aria-label={m.wv_label({ summary })}>
      {#each segments as s (s.key)}<span class={'voice-' + s.key} style:flex-grow={s.n}></span>{/each}
    </div>
  {/if}
  <ul class="voice-key">
    {#each segments as s (s.key)}<li><span class={'voice-swatch voice-' + s.key} aria-hidden="true"></span>{s.label}</li>{/each}
  </ul>
  <p class="voice-line">
    {#if current === 'unreviewed'}<span>{m.wv_current_unreviewed()}</span>{/if}
    {#if !voices.people}{m.wv_no_people_line()}
      {#if invite.onclick}<button type="button" onclick={invite.onclick}>{m.wv_add()}</button>{:else if invite.href}<a href={invite.href}>{m.wv_add()}</a>{/if}
    {/if}
    {#if reviewer}<span>{m.wv_reviewed({ who: reviewer, when: reviewed ? ', ' + reviewed : '' })}</span>{/if}
  </p>
</div>
