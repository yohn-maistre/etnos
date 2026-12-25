<script lang="ts">
  import {
    ArrowLeft,
    ArrowRight,
    BookOpen,
    CalendarDays,
    Languages,
    MessageSquareText,
    Printer,
    Sparkle,
    ShieldCheck,
  } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import { intlLocale } from '../../lib/i18n.ts'
  import { m } from '../../paraglide/messages.js'

  type ContestedTopic = {
    topic?: string
    title?: string
    versions?: Array<{ label?: string; summary?: string; perspective?: string; text?: string }>
  }
  type ChronicleDay = {
    day: string
    timezone?: string
    scope: 'node' | 'community' | 'group'
    id: string
    summary: string
    aiUsed: boolean
    counts: { posts: number; wiki: number; kamus: number; periksa: number }
    posts: Array<{ id: string; text: string; communityId: string; authorName: string; created: number }>
    wikiUpdates: Array<{ id: string; title: string; communityId: string; created: number }>
    kamusUpdates: Array<{ id: string; lemma: string; gloss: string; communityId: string; updated: number }>
    contested: ContestedTopic[]
    citations: string[]
  }

  let {
    day,
    search = '',
  }: {
    day: string
    search?: string
  } = $props()

  let data = $state<ChronicleDay | null>(null)
  let capTimezone = $state<string>('')
  let pending = $state(true)
  let error = $state('')

  const params = $derived(new URLSearchParams(search))
  const scope = $derived((params.get('scope') as 'node' | 'community' | 'group') || 'node')
  const scopeId = $derived(params.get('id') || '')
  const activeTimezone = $derived(data?.timezone || capTimezone || 'Asia/Jayapura')

  function shiftDay(iso: string, delta: number): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
    if (!match) return iso
    const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + delta))
    return dt.toISOString().slice(0, 10)
  }

  function dayUrl(targetDay: string): string {
    const base = '/hari/' + encodeURIComponent(targetDay)
    if (scope !== 'node' && scopeId) {
      const q = new URLSearchParams({ scope, id: scopeId })
      return base + '?' + q.toString()
    }
    return base
  }

  const prevDay = $derived(shiftDay(day, -1))
  const nextDay = $derived(shiftDay(day, 1))

  const formattedDate = $derived.by(() => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
    if (!match) return day
    const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0))
    try {
      return new Intl.DateTimeFormat(intlLocale(), {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: activeTimezone,
      }).format(dt)
    } catch {
      return day
    }
  })

  const shortTzLabel = $derived.by(() => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
    const dt = match
      ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0))
      : new Date()
    try {
      const parts = new Intl.DateTimeFormat(intlLocale(), {
        timeZone: activeTimezone,
        timeZoneName: 'short',
      }).formatToParts(dt)
      return parts.find((p) => p.type === 'timeZoneName')?.value ?? activeTimezone
    } catch {
      return activeTimezone
    }
  })

  const scopeLabel = $derived(
    scope === 'community'
      ? m.chronicle_scope_community()
      : scope === 'group'
        ? m.chronicle_scope_group()
        : m.chronicle_scope_node(),
  )

  $effect(() => {
    const ctrl = new AbortController()
    fetch('/v1/capabilities', { credentials: 'same-origin', signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((cap: { timezone?: string } | null) => {
        if (!ctrl.signal.aborted && typeof cap?.timezone === 'string' && cap.timezone) {
          capTimezone = cap.timezone
        }
      })
      .catch(() => {})
    return () => ctrl.abort()
  })

  $effect(() => {
    const ctrl = new AbortController()
    pending = true
    error = ''
    const q = new URLSearchParams()
    if (scope !== 'node' && scopeId) {
      q.set('scope', scope)
      q.set('id', scopeId)
    }
    const qs = q.toString()
    fetch(`/v1/chronicles/day/${encodeURIComponent(day)}${qs ? '?' + qs : ''}`, {
      credentials: 'same-origin',
      signal: ctrl.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error(m.app_load_failed())
        return (await r.json()) as ChronicleDay
      })
      .then((res) => {
        if (!ctrl.signal.aborted) data = res
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) error = e instanceof Error ? e.message : m.app_load_failed()
      })
      .finally(() => {
        if (!ctrl.signal.aborted) pending = false
      })
    return () => ctrl.abort()
  })

  function printBulletin() {
    window.print()
  }
</script>

<article class="chronicle-page" aria-busy={pending}>
  <header class="chronicle-head">
    <div class="chronicle-kicker">
      <CalendarDays size={15} strokeWidth={2.1} aria-hidden="true" />
      <span>{m.chronicle_title()} · {scopeLabel}</span>
    </div>
    <h1>{formattedDate} <span class="chronicle-tz">{shortTzLabel}</span></h1>
    <div class="chronicle-nav-bar no-print">
      <div class="chronicle-day-switch">
        <Button href={dayUrl(prevDay)} variant="outline" size="sm">
          <ArrowLeft size={15} aria-hidden="true" />
          <span>{m.chronicle_prev_day()}</span>
        </Button>
        <Button href={dayUrl(nextDay)} variant="outline" size="sm">
          <span>{m.chronicle_next_day()}</span>
          <ArrowRight size={15} aria-hidden="true" />
        </Button>
      </div>
      <Button type="button" variant="outline" size="sm" onclick={printBulletin}>
        <Printer size={15} aria-hidden="true" />
        <span>{m.chronicle_print()}</span>
      </Button>
    </div>
  </header>

  {#if pending}
    <ContentSkeleton rows={3} />
  {:else if error}
    <div class="chronicle-empty" role="alert">{error}</div>
  {:else if data}
    <section class="chronicle-summary-card">
      <div class="chronicle-badge-row">
        <span class="chronicle-source-badge" class:is-ai={data.aiUsed}>
          {#if data.aiUsed}
            <Sparkle size={12} aria-hidden="true" />
            <span>{m.chronicle_ai_badge()}</span>
          {:else}
            <ShieldCheck size={12} aria-hidden="true" />
            <span>{m.chronicle_no_ai_badge()}</span>
          {/if}
        </span>
        <span class="chronicle-day-code tabular-nums">{data.day}</span>
      </div>
      <p class="chronicle-summary-text">{data.summary || m.jejak_empty_day()}</p>
    </section>

    <section class="chronicle-counts" aria-label={m.chronicle_title()}>
      <div class="chronicle-stat">
        <strong class="tabular-nums">{data.counts.posts}</strong>
        <span>{m.chronicle_counts_posts()}</span>
      </div>
      <div class="chronicle-stat">
        <strong class="tabular-nums">{data.counts.wiki}</strong>
        <span>{m.chronicle_counts_wiki()}</span>
      </div>
      <div class="chronicle-stat">
        <strong class="tabular-nums">{data.counts.kamus}</strong>
        <span>{m.chronicle_counts_kamus()}</span>
      </div>
      <div class="chronicle-stat">
        <strong class="tabular-nums">{data.counts.periksa}</strong>
        <span>{m.chronicle_counts_periksa()}</span>
      </div>
    </section>

    {#if data.contested?.length}
      <section class="chronicle-section">
        <h2>{m.chronicle_contested()}</h2>
        {#each data.contested as item, idx (idx)}
          <div class="chronicle-contested-card">
            <h3>{item.topic || item.title || m.chronicle_contested()}</h3>
            {#if item.versions?.length}
              <div class="chronicle-contested-grid">
                {#each item.versions as ver, vIdx (vIdx)}
                  <div class="chronicle-version-box">
                    <strong>{ver.label || ver.perspective || `Versi ${vIdx + 1}`}</strong>
                    <p>{ver.summary || ver.text || ''}</p>
                  </div>
                {/each}
              </div>
            {/if}
          </div>
        {/each}
      </section>
    {/if}

    {#if data.posts.length}
      <section class="chronicle-section">
        <h2>
          <MessageSquareText size={16} aria-hidden="true" />
          <span>{m.chronicle_posts()}</span>
        </h2>
        <ul class="chronicle-list">
          {#each data.posts as post (post.id)}
            <li>
              <a href={'/square/' + post.id} class="chronicle-row">
                <strong>{post.authorName}</strong>
                <p>{post.text}</p>
              </a>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if data.wikiUpdates.length}
      <section class="chronicle-section">
        <h2>
          <BookOpen size={16} aria-hidden="true" />
          <span>{m.chronicle_wiki()}</span>
        </h2>
        <ul class="chronicle-list">
          {#each data.wikiUpdates as item (item.id)}
            <li>
              <a href={'/wiki/' + item.id} class="chronicle-row">
                <strong>{item.title}</strong>
              </a>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if data.kamusUpdates.length}
      <section class="chronicle-section">
        <h2>
          <Languages size={16} aria-hidden="true" />
          <span>{m.chronicle_kamus()}</span>
        </h2>
        <ul class="chronicle-list">
          {#each data.kamusUpdates as word (word.lemma + word.updated)}
            <li class="chronicle-row">
              <strong>{word.lemma}</strong>
              <p>{word.gloss}</p>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if data.citations?.length}
      <section class="chronicle-section">
        <h2>{m.chronicle_citations()}</h2>
        <ol class="chronicle-citations">
          {#each data.citations as cite, idx (idx)}
            <li>{cite}</li>
          {/each}
        </ol>
      </section>
    {/if}
  {/if}
</article>

<style>
  .chronicle-page {
    max-width: 640px;
    margin-inline: auto;
    padding: 20px 20px 48px;
    display: grid;
    gap: 20px;
  }
  .chronicle-head {
    display: grid;
    gap: 10px;
    padding-bottom: 16px;
    border-bottom: 1px solid var(--surface-hairline, var(--border));
  }
  .chronicle-kicker {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--muted-foreground);
  }
  .chronicle-head h1 {
    margin: 0;
    font-size: 24px;
    font-weight: 750;
    letter-spacing: -0.025em;
  }
  .chronicle-tz {
    font-size: 13px;
    font-weight: 600;
    color: var(--muted-foreground);
    vertical-align: middle;
  }
  .chronicle-nav-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-top: 4px;
  }
  .chronicle-day-switch {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .chronicle-summary-card {
    padding: 4px 0 4px 14px;
    border-left: 2px solid var(--brand);
    display: grid;
    gap: 8px;
  }
  .chronicle-badge-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }
  .chronicle-source-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    font-weight: 600;
    color: var(--muted-foreground);
  }
  .chronicle-source-badge.is-ai {
    color: var(--brand);
  }
  .chronicle-day-code {
    font-size: 12px;
    color: var(--muted-foreground);
  }
  .chronicle-summary-text {
    margin: 0;
    font-size: 15px;
    line-height: 1.65;
  }
  .chronicle-counts {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    padding: 14px 0;
    border-top: 1px solid var(--surface-hairline, var(--border));
    border-bottom: 1px solid var(--surface-hairline, var(--border));
  }
  .chronicle-stat {
    padding: 2px 12px;
    border-left: 1px solid var(--surface-hairline, var(--border));
    display: grid;
    gap: 2px;
  }
  .chronicle-stat:first-child {
    border-left: 0;
    padding-left: 0;
  }
  .chronicle-stat strong {
    font-size: 20px;
    font-weight: 700;
    line-height: 1.15;
    letter-spacing: -0.02em;
  }
  .chronicle-stat span {
    font-size: 12px;
    color: var(--muted-foreground);
  }
  .chronicle-section {
    display: grid;
    gap: 6px;
  }
  .chronicle-section h2 {
    margin: 0;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 13px;
    font-weight: 650;
    color: var(--muted-foreground);
    padding-bottom: 4px;
  }
  .chronicle-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
  }
  .chronicle-row {
    display: block;
    padding: 12px 0;
    border-bottom: 1px solid var(--surface-hairline, var(--border));
    transition: color 140ms ease;
  }
  .chronicle-list li:last-child .chronicle-row {
    border-bottom: 0;
  }
  a.chronicle-row:hover strong {
    color: var(--brand);
  }
  .chronicle-row strong {
    display: block;
    font-size: 14px;
    font-weight: 650;
  }
  .chronicle-row p {
    margin: 4px 0 0;
    font-size: 14px;
    color: var(--muted-foreground);
    display: -webkit-box;
    line-clamp: 3;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .chronicle-contested-card {
    padding: 12px 0;
    border-bottom: 1px solid var(--surface-hairline, var(--border));
    display: grid;
    gap: 10px;
  }
  .chronicle-contested-card h3 {
    margin: 0;
    font-size: 15px;
    font-weight: 650;
  }
  .chronicle-contested-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 12px;
  }
  .chronicle-version-box {
    padding: 2px 0 2px 12px;
    border-left: 2px solid var(--surface-hairline, var(--border));
  }
  .chronicle-version-box strong {
    display: block;
    font-size: 13px;
    margin-bottom: 4px;
  }
  .chronicle-version-box p {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--muted-foreground);
  }
  .chronicle-citations {
    margin: 0;
    padding-left: 20px;
    display: grid;
    gap: 6px;
    font-size: 13px;
    color: var(--muted-foreground);
  }
  .chronicle-empty {
    padding: 20px;
    border: 1px solid var(--border);
    border-radius: var(--r-field);
    color: var(--muted-foreground);
  }
  @media (max-width: 520px) {
    .chronicle-counts {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      row-gap: 12px;
    }
    .chronicle-stat:nth-child(odd) {
      border-left: 0;
      padding-left: 0;
    }
  }
  @media print {
    .chronicle-page {
      max-width: none;
      padding: 0;
    }
    .no-print {
      display: none !important;
    }
    .chronicle-summary-card,
    .chronicle-stat,
    .chronicle-row,
    .chronicle-contested-card {
      border-color: #000 !important;
      background: #fff !important;
      color: #000 !important;
      break-inside: avoid;
    }
  }
</style>
