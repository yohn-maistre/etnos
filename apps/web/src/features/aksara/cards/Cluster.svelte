<script lang="ts">
  import { m } from '../../../paraglide/messages.js'
  import type { ComponentRenderProps } from '@openuidev/svelte-lang'
  import Frame from './Frame.svelte'
  import type { CardSource } from './Sources.svelte'
  let { props }: ComponentRenderProps<{ title: string; summary: string; threads?: { title: string; url: string; replies?: number }[]; sources: CardSource[] }> = $props()
  // Thread links stay inside ETNOS.
  const local = (u: string) => (u.startsWith('/') && !u.startsWith('//') ? u : undefined)
</script>

<Frame kind={m.cd_cluster()} title={props.title} sources={props.sources}>
  <div class="part"><h4>{m.cd_sources_say()}</h4><p>{props.summary}</p></div>
  {#if props.threads?.length}<div class="part"><h4>{m.cd_on_etnos()}</h4>
      <ul>{#each props.threads.slice(0, 3) as t, i (i)}<li>{#if local(t.url)}<a href={local(t.url)}>{t.title}</a>{:else}{t.title}{/if}{#if t.replies}<span> · {m.cd_replies({ count: t.replies })}</span>{/if}</li>{/each}</ul>
    </div>{/if}
</Frame>

<style>
  .part { display: grid; gap: 4px; }
  h4 { margin: 0; font-size: 13px; font-weight: 600; color: var(--muted-foreground); }
  p { margin: 0; }
  ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 2px; }
  a { color: var(--foreground); text-underline-offset: 3px; display: inline-block; min-height: 28px; }
  span { color: var(--muted-foreground); font-size: 13px; }
</style>
