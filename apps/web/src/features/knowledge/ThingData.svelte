<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  // Datasets and linked community poll aggregates under Riset dan data on an entry page:
  // public datasets and consensual poll totals about this place, language, topic or thing.
  import DatasetRow from './DatasetRow.svelte'
  import { KIND, listDatasets, type Dataset } from './datasets.ts'
  import { request, relativeDate, type PollView } from '../../lib/api'

  type LinkedPoll = {
    postId: string
    path: string
    question: string
    communityTitle: string
    created: number
    poll: PollView
  }

  let { slug = '', entrySlug = '', title, thing = '' }: { slug?: string; entrySlug?: string; title: string; thing?: string } = $props()
  let rows = $state<Dataset[] | null>(null),
    polls = $state<LinkedPoll[]>([]),
    failed = $state(false)
  $effect(() => {
    const abort = new AbortController()
    rows = null
    polls = []
    failed = false
    if (thing || slug) {
      listDatasets(thing ? { thing } : { context: slug }, abort.signal)
        .then((r) => { if (!abort.signal.aborted) rows = r })
        .catch(() => { if (!abort.signal.aborted) failed = true })
    } else {
      rows = []
    }
    const pollSlugs = [...new Set([entrySlug, slug].map((s) => s.trim()).filter(Boolean))]
    if (pollSlugs.length) {
      Promise.all(
        pollSlugs.map((s) =>
          request<{ items?: LinkedPoll[] }>('/v1/entri/' + encodeURIComponent(s) + '/polls', undefined, abort.signal, true)
            .then((r) => r.items ?? [])
            .catch(() => [] as LinkedPoll[]),
        ),
      ).then((lists) => {
        if (abort.signal.aborted) return
        const seen = new Set<string>()
        const merged: LinkedPoll[] = []
        for (const list of lists) {
          for (const item of list) {
            if (seen.has(item.postId)) continue
            seen.add(item.postId)
            merged.push(item)
          }
        }
        polls = merged
      })
    }
    return () => abort.abort()
  })
  const groups = $derived.by(() => {
    const out = new Map<string, Dataset[]>()
    for (const d of rows ?? []) out.set(d.kind, [...(out.get(d.kind) ?? []), d])
    return [...out.entries()].sort((a, b) => (KIND[a[0]] ?? a[0]).localeCompare(KIND[b[0]] ?? b[0], 'id'))
  })
</script>

<div class="td">
  {#if polls.length}
    <section class="td-group td-polls" aria-label={m.td_polls_heading()}>
      <h2>{m.td_polls_heading()} <span>{polls.length}</span></h2>
      <ul class="td-poll-list">
        {#each polls as item (item.postId)}
          <li class="td-poll-item">
            <div class="td-poll-top">
              <a class="td-poll-q" href={item.path}>{item.question}</a>
              <span class="td-poll-meta">
                {#if item.poll.mode === 'pilih-satu'}{m.poll_mode_pairwise()} · {:else if item.poll.mode === 'tebak-dulu'}{m.poll_mode_guess()} · {/if}
                {item.communityTitle} · {relativeDate(item.created)}
              </span>
            </div>
            <div class="td-poll-bars">
              {#each item.poll.options as opt, idx (idx)}
                {@const pct = item.poll.total && opt.votes !== null ? Math.round((opt.votes / item.poll.total) * 100) : null}
                <div class="td-poll-opt">
                  <span class="td-poll-opt-fill" style={`width:${pct ?? 0}%`}></span>
                  <span class="td-poll-opt-label">{opt.label}</span>
                  {#if pct !== null}<span class="td-poll-opt-val">{opt.votes} ({pct}%)</span>{/if}
                </div>
              {/each}
            </div>
            {#if item.poll.reveal}
              <p class="td-poll-reveal"><strong>{m.poll_reveal_heading()}:</strong> {item.poll.reveal.stat} ({item.poll.reveal.source})</p>
            {/if}
            <p class="td-poll-foot">
              {#if item.poll.results === 'shown'}{m.rich_poll_results({ count: item.poll.total ?? 0 })}{:else}{m.rich_poll_hidden()}{/if}
              {#if item.poll.diversity && (item.poll.diversity.communities > 1 || item.poll.diversity.places > 1)}
                · {m.poll_diversity({ communities: item.poll.diversity.communities, places: Math.max(1, item.poll.diversity.places) })}
              {/if}
              · <a href={item.path}>{m.td_polls_open()}</a>
            </p>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if rows === null && !failed}<p class="td-note" role="status">{m.td_loading()}</p>
  {:else if failed}<p class="td-note">{m.td_failed({ title })} <a href="/wiki/data">{m.td_open_catalogue()}</a></p>
  {:else if rows?.length}
    <p class="td-lede">{m.td_lede({ title })}</p>
    {#each groups as [kind, list] (kind)}<section class="td-group" aria-label={KIND[kind] ?? kind}>
        <h2>{KIND[kind] ?? kind} <span>{list.length}</span></h2>
        <div>{#each list as d (d.id)}<DatasetRow dataset={d} kind={false} />{/each}</div>
      </section>{/each}
  {:else if !polls.length}<p class="td-note">{m.td_none({ title })} <a href="/wiki/data">{m.td_all()}</a></p>{/if}
</div>

<style>
  .td { --gutter: 24px; padding: 6px 24px 24px; }
  @media (max-width: 767px) { .td { --gutter: 16px; padding-inline: 16px; } }
  .td-lede { margin: 12px 0 4px; max-width: 62ch; font-size: 14.5px; line-height: 1.5; color: var(--muted-foreground); }
  .td-group { display: grid; padding-top: 18px; }
  .td-group h2 { margin: 0 0 8px; font-size: 15px; font-weight: 650; }
  .td-group h2 span { margin-left: 4px; font-weight: 500; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
  .td-note { margin: 0; padding: 26px 0 8px; font-size: 14px; color: var(--muted-foreground); }
  .td-note a { color: inherit; text-decoration: underline; text-underline-offset: 3px; }
  .td-poll-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0; }
  .td-poll-item { display: grid; gap: 8px; padding: 14px 0; border-top: 1px solid var(--border); }
  .td-poll-top { display: grid; gap: 3px; }
  .td-poll-q { font-size: 15.5px; font-weight: 700; color: var(--foreground); text-decoration: none; line-height: 1.35; }
  .td-poll-q:hover { text-decoration: underline; text-underline-offset: 3px; }
  .td-poll-meta { font-size: 13px; color: var(--muted-foreground); }
  .td-poll-bars { display: grid; gap: 6px; }
  .td-poll-opt { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 12px; border: 1px solid var(--border); border-radius: var(--r-field, 12px); overflow: hidden; font-size: 14px; }
  .td-poll-opt-fill { position: absolute; inset: 0 auto 0 0; background: color-mix(in oklab, var(--brand) 12%, transparent); pointer-events: none; }
  .td-poll-opt-label, .td-poll-opt-val { position: relative; z-index: 1; }
  .td-poll-opt-val { font-size: 13px; color: var(--muted-foreground); font-variant-numeric: tabular-nums; flex: none; }
  .td-poll-reveal { margin: 0; font-size: 13.5px; line-height: 1.45; padding: 8px 12px; border-radius: var(--r-field, 12px); background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .td-poll-foot { margin: 0; font-size: 12.5px; color: var(--muted-foreground); }
  .td-poll-foot a { color: var(--foreground); text-decoration: underline; text-underline-offset: 3px; }
</style>
