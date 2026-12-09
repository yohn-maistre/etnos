<script lang="ts">
  import '../../styles/screens/studio.css'
  import { m } from '../../paraglide/messages.js'
  // Dasbor, Moderasi: every report on the node for its operator (src/community/reports.ts). Post reports also stay with
  // the community's moderators; a decision here closes them there too. Reporters are not named.
  import { Flag } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import { request, relativeDate, type Auth } from '../../lib/api'
  import { notify } from '../../lib/notifications.svelte'

  type Item = { id: string; source: 'post' | 'operator' | 'problem'; kind: 'post' | 'profile' | 'community' | 'problem'; label: string; href: string; reason: string; state: 'open' | 'resolved' | 'dismissed'; created: number; decision: string | null }
  let { auth }: { auth: Auth } = $props()
  let items = $state<Item[] | null>(null),
    error = $state(''),
    busy = $state(false)
  async function load() {
    error = ''
    try {
      items = (await request<{ reports: Item[] }>('/v1/operator/reports')).reports
    } catch (e) {
      error = e instanceof Error ? e.message : m.sr_load_failed()
    }
  }
  $effect(() => {
    if (auth.steward) void load()
  })
  async function decide(item: Item, state: 'resolved' | 'dismissed') {
    if (busy) return
    busy = true
    try {
      await request('/v1/operator/reports/' + item.id + '/decide', { source: item.source, state, decision: '' })
      await load()
    } catch (e) {
      notify(e instanceof Error ? e.message : m.sr_not_saved())
    } finally {
      busy = false
    }
  }
  const open = $derived((items ?? []).filter((i) => i.state === 'open'))
  const closed = $derived((items ?? []).filter((i) => i.state !== 'open').slice(0, 30))
</script>

{#snippet row(i: Item)}
  <article class="sr-row">
    <div class="sr-main">
      <a href={i.href}><Flag size={14} />{i.label}{#if i.kind === 'problem' && i.href && i.href !== '/'}<span class="sr-path">· {i.href}</span>{/if}</a>
      <p>{i.reason}</p>
      <small>{relativeDate(i.created)}{i.state === 'resolved' ? ' · ' + m.sr_handled() : i.state === 'dismissed' ? ' · ' + m.sr_dismissed() : ''}</small>
    </div>
    {#if i.state === 'open'}
      <div class="sr-actions">
        <Button variant="outline" size="sm" disabled={busy} onclick={() => decide(i, 'resolved')}>{m.sr_resolve()}</Button>
        <Button variant="ghost" size="sm" disabled={busy} onclick={() => decide(i, 'dismissed')}>{m.sr_dismiss()}</Button>
      </div>
    {/if}
  </article>
{/snippet}

<div class="studio-page studio-reports">
  {#if !auth.steward}
    <section class="etnos-nodata"><h1>{m.sr_title()}</h1><p>{m.sr_operator_only()}</p></section>
  {:else if error}
    <section class="etnos-nodata"><h1>{m.sr_title()}</h1><p>{error}</p><Button variant="outline" onclick={load}>{m.common_retry()}</Button></section>
  {:else if !items}
    <ContentSkeleton />
  {:else}
    <div class="commons-page-head">
      <div>
        <h1>{m.db_tab_moderation()}</h1>
        <p class="cx-hint">{m.sr_lede()}</p>
      </div>
    </div>
    <section class="sr-section" aria-labelledby="sr-open">
      <h2 id="sr-open">{m.sr_open()}{open.length ? ' (' + open.length + ')' : ''}</h2>
      {#if !open.length}<p class="sr-empty">{m.sr_none_open()}</p>{/if}
      {#each open as i (i.source + i.id)}{@render row(i)}{/each}
    </section>
    {#if closed.length}
      <section class="sr-section" aria-labelledby="sr-closed">
        <h2 id="sr-closed">{m.sr_decided()}</h2>
        {#each closed as i (i.source + i.id)}{@render row(i)}{/each}
      </section>
    {/if}
  {/if}
</div>

<style>
  .studio-reports { padding-bottom: 48px; }
  .sr-section { padding: 20px var(--studio-gutter, 24px) 8px; display: grid; gap: 4px; max-width: 880px; }
  .sr-section h2 { font-size: 1.05rem; font-weight: 650; margin: 0 0 8px; }
  .sr-row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; padding: 14px 0; border-bottom: 1px solid var(--border); }
  .sr-main { display: grid; gap: 4px; min-width: 0; flex: 1 1 280px; }
  .sr-main a { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 6px; font-weight: 650; font-size: 15.5px; color: var(--foreground); }
  .sr-path { font-size: 13px; font-weight: 450; color: var(--muted-foreground); }
  .sr-main p { margin: 0; font-size: 14.5px; line-height: 1.5; overflow-wrap: anywhere; }
  .sr-main small { color: var(--muted-foreground); font-size: 13px; }
  .sr-actions { display: flex; gap: 8px; align-items: start; }
  .sr-empty { margin: 0; color: var(--muted-foreground); font-size: 14.5px; }
  @media (max-width: 767px) { .sr-section { padding-inline: 16px; } }
</style>
