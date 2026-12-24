<script lang="ts">
  import { CalendarDays, ChevronDown, ChevronUp, ShieldCheck, Sparkle, X } from '@lucide/svelte'
  import { m } from '../../paraglide/messages.js'

  type CatatanData = {
    communityId: string
    day: string
    summary: string
    aiUsed: boolean
    citations: string[]
    counts: { posts: number; wiki: number; kamus: number; periksa: number }
  }
  type MentalModelData = {
    groupId: string
    summary: string
    openQuestions: string[]
    priorities: string[]
    citations: string[]
    model: string
    updated: number
  }

  let {
    communityId = '',
    groupId = '',
  }: {
    communityId?: string
    groupId?: string
  } = $props()

  let catatan = $state<CatatanData | null>(null)
  let mental = $state<MentalModelData | null>(null)
  let expanded = $state(true)
  let dismissed = $state(false)

  const aiUsed = $derived(
    catatan
      ? catatan.aiUsed
      : mental
        ? !mental.model.startsWith('model-free:')
        : false,
  )
  const summaryText = $derived(catatan?.summary || mental?.summary || '')
  const dayLink = $derived.by(() => {
    if (!catatan?.day) return ''
    const q = new URLSearchParams({ scope: 'community', id: catatan.communityId })
    return '/hari/' + encodeURIComponent(catatan.day) + '?' + q.toString()
  })

  $effect(() => {
    dismissed = false
    catatan = null
    mental = null
    const ctrl = new AbortController()
    if (communityId) {
      fetch('/v1/communities/' + encodeURIComponent(communityId) + '/catatan', {
        credentials: 'same-origin',
        signal: ctrl.signal,
      })
        .then((r) => (r.ok ? (r.json() as Promise<CatatanData>) : null))
        .then((data) => {
          if (!ctrl.signal.aborted && data && data.summary) catatan = data
        })
        .catch(() => {})
    } else if (groupId) {
      fetch('/v1/groups/' + encodeURIComponent(groupId) + '/mental-model', {
        credentials: 'same-origin',
        signal: ctrl.signal,
      })
        .then((r) => (r.ok ? (r.json() as Promise<MentalModelData>) : null))
        .then((data) => {
          if (!ctrl.signal.aborted && data && data.summary) mental = data
        })
        .catch(() => {})
    }
    return () => ctrl.abort()
  })
</script>

{#if !dismissed && summaryText}
  <section class="catatan-strip" aria-label={m.catatan_title()}>
    <div class="catatan-head">
      <div class="catatan-title-row">
        <strong class="catatan-title">
          {#if aiUsed}
            <Sparkle size={14} strokeWidth={2.1} aria-hidden="true" />
          {:else}
            <ShieldCheck size={14} strokeWidth={2.1} aria-hidden="true" />
          {/if}
          <span>{m.catatan_title()}</span>
        </strong>
        <span class="catatan-badge" class:is-ai={aiUsed}>
          {aiUsed ? m.chronicle_ai_badge() : m.chronicle_no_ai_badge()}
        </span>
      </div>
      <div class="catatan-controls">
        <button
          type="button"
          class="catatan-icon-btn"
          aria-expanded={expanded}
          aria-label={expanded ? m.catatan_collapse() : m.catatan_expand()}
          onclick={() => (expanded = !expanded)}
        >
          {#if expanded}<ChevronUp size={15} aria-hidden="true" />{:else}<ChevronDown size={15} aria-hidden="true" />{/if}
        </button>
        <button
          type="button"
          class="catatan-icon-btn"
          aria-label={m.catatan_dismiss()}
          onclick={() => (dismissed = true)}
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>
    </div>

    {#if expanded}
      <p class="catatan-summary">{summaryText}</p>
      {#if catatan}
        <div class="catatan-meta-row">
          <span class="tabular-nums">{catatan.counts.posts} {m.chronicle_counts_posts()}</span>
          <span aria-hidden="true">·</span>
          <span class="tabular-nums">{catatan.counts.wiki} {m.chronicle_counts_wiki()}</span>
          <span aria-hidden="true">·</span>
          <span class="tabular-nums">{catatan.counts.kamus} {m.chronicle_counts_kamus()}</span>
          {#if dayLink}
            <a class="catatan-day-link" href={dayLink}>
              <CalendarDays size={13} aria-hidden="true" />
              <span>{m.catatan_open_day()}</span>
            </a>
          {/if}
        </div>
      {/if}
      {#if mental && (mental.openQuestions.length || mental.priorities.length)}
        <div class="catatan-mental-lists">
          {#if mental.priorities.length}
            <div class="catatan-subblock">
              <small>{m.catatan_priorities()}</small>
              <ul>
                {#each mental.priorities.slice(0, 3) as item (item)}
                  <li>{item}</li>
                {/each}
              </ul>
            </div>
          {/if}
          {#if mental.openQuestions.length}
            <div class="catatan-subblock">
              <small>{m.catatan_open_questions()}</small>
              <ul>
                {#each mental.openQuestions.slice(0, 3) as q (q)}
                  <li>{q}</li>
                {/each}
              </ul>
            </div>
          {/if}
        </div>
      {/if}
    {/if}
  </section>
{/if}

<style>
  .catatan-strip {
    margin: 10px 18px 2px;
    padding: 9px 0 9px 14px;
    border: 0;
    border-left: 2px solid var(--brand);
    border-block: 1px solid var(--surface-hairline, var(--border));
    background: transparent;
    display: grid;
    gap: 5px;
    animation: vibe-enter 220ms var(--ease-swing, ease) both;
  }
  .catatan-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .catatan-title-row {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
  }
  .catatan-title {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 13px;
    font-weight: 650;
  }
  .catatan-badge {
    font-size: 12px;
    font-weight: 500;
    color: var(--muted-foreground);
  }
  .catatan-badge::before {
    content: '· ';
    opacity: 0.65;
  }
  .catatan-badge.is-ai {
    color: var(--brand);
  }
  .catatan-controls {
    display: inline-flex;
    align-items: center;
    gap: 0;
    flex-shrink: 0;
  }
  .catatan-icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: var(--r-pill);
    background: transparent;
    color: var(--muted-foreground);
  }
  .catatan-icon-btn:hover {
    background: var(--secondary);
    color: var(--foreground);
  }
  .catatan-summary {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.48;
    color: var(--foreground);
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
  }
  .catatan-meta-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
    font-size: 12px;
    color: var(--muted-foreground);
  }
  .catatan-day-link {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-weight: 600;
    color: var(--brand);
  }
  .catatan-day-link:hover {
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .catatan-mental-lists {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 8px;
    padding-top: 2px;
  }
  .catatan-subblock small {
    display: block;
    font-size: 12px;
    font-weight: 650;
    color: var(--muted-foreground);
    margin-bottom: 3px;
  }
  .catatan-subblock ul {
    margin: 0;
    padding-left: 16px;
    font-size: 12.5px;
    line-height: 1.45;
  }
  @media (max-width: 767px) {
    .catatan-strip {
      margin-inline: 14px;
    }
  }
</style>
