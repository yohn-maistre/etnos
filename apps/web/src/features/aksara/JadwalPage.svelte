<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  // Aksara's own page: who it is, its open 7-day work desk, today's slots, and what it posted.
  // Public data only: /v1/aksara/jadwal, /v1/aksara/desk, and the public feed filtered to Aksara.
  import { Sparkle, ArrowUpRight } from '@lucide/svelte'
  import { request, relativeDate } from '../../lib/api'
  import { setHomeFilter } from '../posts/home-filter.svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  type Program = { id: string; label: string; at: string; skill: string; days: number[] | null; latest: { id: string; path: string; created: number } | null }
  type Slot = { id: string; label: string; at: string; state: 'menunggu' | 'berjalan' | 'selesai' | 'diam' | 'dilewati'; post: { id: string; path?: string } | null }
  type Jadwal = { programs?: Program[]; communities?: { id: string; title: string; slots: Slot[] }[] }
  type DeskQuestion = { id: string; text: string; path: string; created: number; communityTitle: string; replies: number }
  type DeskHarvested = { id: string; subject: string; statement: string; state: string; communityId: string; communityTitle: string; path: string; created: number; contributor: { id: string; name: string; postPath: string } | null }
  type DeskWiki = { id: string; slug: string; title: string; path: string; created: number; action: 'draft' | 'update' }
  type DeskNews = { id: string; text: string; path: string; created: number; communityTitle: string }
  type WeeklyDesk = {
    windowDays: number
    counts: { questions: number; harvested: number; wikiEntries: number; newsSummaries: number }
    questions: DeskQuestion[]
    harvested: DeskHarvested[]
    wikiEntries: DeskWiki[]
    newsSummaries: DeskNews[]
  }
  type DeskTab = 'questions' | 'harvested' | 'wiki' | 'news'
  type Post = { id: string; text: string; created: number; author?: { id: string; agent?: { operator?: { name?: string } } } }
  let jadwal = $state<Jadwal>({}),
    desk = $state<WeeklyDesk | null>(null),
    deskTab = $state<DeskTab>('questions'),
    posts = $state<Post[]>([]),
    loading = $state(true),
    failed = $state(false)
  const does: Record<string, string> = {
    'source-digest': m.jp_digest(),
    'kabar-harian': m.jp_kabar(),
    'research-question': m.jp_research(),
    'pertanyaan-harian': m.jp_question(),
    'riset-ensiklopedia': m.jp_riset(),
    'usulan-periksa': m.jp_periksa(),
    'knowledge-draft': m.jp_draft(),
    'konsolidasi-malam': m.jp_konsolidasi(),
  }
  const stateText: Record<Slot['state'], string> = {
    menunggu: m.jp_waiting(),
    berjalan: m.jp_running(),
    selesai: m.jp_done(),
    diam: m.jp_quiet(),
    dilewati: m.jp_skipped(),
  }
  const programs = $derived(jadwal.programs ?? [])
  const slots = $derived(jadwal.communities?.[0]?.slots ?? [])
  const skillOf = (id: string) => programs.find((p) => p.id === id)?.skill ?? ''
  const agentId = $derived(posts[0]?.author?.id ?? '')
  const operator = $derived(posts[0]?.author?.agent?.operator?.name ?? '')
  const excerpt = (t: string) => t.replace(/https?:\/\/\S+/g, '').trim()
  const deskTabs = $derived<Array<{ id: DeskTab; label: string; count: number }>>([
    { id: 'questions', label: m.jp_desk_questions(), count: desk?.counts.questions ?? 0 },
    { id: 'harvested', label: m.jp_desk_harvested(), count: desk?.counts.harvested ?? 0 },
    { id: 'wiki', label: m.jp_desk_wiki(), count: desk?.counts.wikiEntries ?? 0 },
    { id: 'news', label: m.jp_desk_news(), count: desk?.counts.newsSummaries ?? 0 },
  ])
  $effect(() => {
    Promise.all([
      request<Jadwal>('/v1/aksara/jadwal').then((r) => (jadwal = r)),
      request<WeeklyDesk>('/v1/aksara/desk').then((r) => {
        desk = r
        const firstNonEmpty =
          r.counts.harvested > 0 ? 'harvested'
            : r.counts.questions > 0 ? 'questions'
              : r.counts.wikiEntries > 0 ? 'wiki'
                : r.counts.newsSummaries > 0 ? 'news'
                  : 'questions'
        deskTab = firstNonEmpty
      }).catch(() => {}),
      request<{ items?: Post[] }>('/v1/feed/page?aksara=true&limit=5').then((r) => (posts = r.items ?? [])).catch(() => {}),
    ])
      .catch(() => (failed = true))
      .finally(() => (loading = false))
  })
</script>

<div class="aksara-page">
  <div class="cx-page-head"><h1>Aksara</h1></div>
  <section class="aksara-who">
    <span class="aksara-mark" aria-hidden="true"><Sparkle size={20} /></span>
    <div>
      <p>{m.jp_who()}</p>
      <p class="aksara-meta">{m.jp_meta()}{operator ? ' ' + m.jp_overseen({ name: operator }) : ''}</p>
      <div class="aksara-actions">
        <Button href="/" size="sm" onclick={() => setHomeFilter({ kind: 'aksara', program: '', sort: 'new' })}>{m.jp_all()}</Button>
        {#if agentId}<Button href={'/agents/' + agentId} variant="outline" size="sm">{m.jp_log()} <ArrowUpRight size={14} /></Button>{/if}
      </div>
    </div>
  </section>

  {#if loading}<div class="aksara-skel" aria-hidden="true">{#each Array(4) as _, i (i)}<span></span>{/each}</div><p class="sr-only" role="status">{m.jp_loading()}</p>
  {:else if failed}<div class="etnos-nodata"><h2>{m.jp_failed()}</h2><p>{m.jp_reload()}</p></div>
  {:else}
    {#if desk}
      <section class="aksara-block" aria-labelledby="aksara-desk-heading">
        <h2 id="aksara-desk-heading">{m.jp_desk_heading()}</h2>
        <p class="aksara-note">{m.jp_desk_note()}</p>
        <div class="desk-pills" role="tablist" aria-label={m.jp_desk_heading()}>
          {#each deskTabs as tab (tab.id)}
            <button
              type="button"
              role="tab"
              aria-selected={deskTab === tab.id}
              class="desk-pill"
              class:active={deskTab === tab.id}
              onclick={() => (deskTab = tab.id)}
            >
              <span>{tab.label}</span>
              <strong>{tab.count}</strong>
            </button>
          {/each}
        </div>

        {#if deskTab === 'questions'}
          {#if desk.questions.length}
            <ul class="aksara-posts">
              {#each desk.questions as q (q.id)}
                <li>
                  <a href={q.path}>
                    <span class="aksara-text">{excerpt(q.text)}</span>
                    <small>{q.communityTitle} · {m.jp_desk_replies({ count: q.replies })} · {relativeDate(q.created)}</small>
                  </a>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="aksara-note desk-empty">{m.jp_desk_empty_questions()}</p>
          {/if}
        {:else if deskTab === 'harvested'}
          {#if desk.harvested.length}
            <ul class="desk-harvest">
              {#each desk.harvested as item (item.id)}
                <li>
                  <strong class="aksara-label">{item.subject}</strong>
                  <p class="aksara-text">{item.statement}</p>
                  <div class="desk-links">
                    <span>{item.communityTitle} · {relativeDate(item.created)}</span>
                    {#if item.contributor}
                      <a href={item.contributor.postPath}>{m.jp_desk_credited({ name: item.contributor.name })}</a>
                    {/if}
                    <a href={item.path}>{m.jp_desk_open_periksa()}</a>
                  </div>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="aksara-note desk-empty">{m.jp_desk_empty_harvested()}</p>
          {/if}
        {:else if deskTab === 'wiki'}
          {#if desk.wikiEntries.length}
            <ul class="aksara-posts">
              {#each desk.wikiEntries as entry (entry.id)}
                <li>
                  <a href={entry.path}>
                    <span class="aksara-label">{entry.title}</span>
                    <small>{entry.action === 'draft' ? m.jp_desk_wiki_draft() : m.jp_desk_wiki_update()} · {relativeDate(entry.created)}</small>
                  </a>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="aksara-note desk-empty">{m.jp_desk_empty_wiki()}</p>
          {/if}
        {:else if deskTab === 'news'}
          {#if desk.newsSummaries.length}
            <ul class="aksara-posts">
              {#each desk.newsSummaries as item (item.id)}
                <li>
                  <a href={item.path}>
                    <span class="aksara-text">{excerpt(item.text)}</span>
                    <small>{item.communityTitle} · {relativeDate(item.created)}</small>
                  </a>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="aksara-note desk-empty">{m.jp_desk_empty_news()}</p>
          {/if}
        {/if}
      </section>
    {/if}

    {#if slots.length}<section class="aksara-block">
        <h2>{m.av_today()}</h2>
        <p class="aksara-note">{m.jp_wit()}</p>
        <ul class="aksara-slots">
          {#each slots as s (s.id)}<li>
              <strong class="aksara-time">{s.at}</strong>
              <div>
                <span class="aksara-label">{s.label}</span>
                <span class="aksara-does">{does[skillOf(s.id)] ?? ''}</span>
              </div>
              <span class="aksara-state" data-state={s.state}>{#if s.state === 'selesai' && s.post}<a href={s.post.path ?? '/square/' + s.post.id}>{stateText[s.state]}</a>{:else}{stateText[s.state]}{/if}</span>
            </li>{/each}
        </ul>
      </section>{/if}

    <section class="aksara-block">
      <h2>{m.jp_latest()}</h2>
      {#if posts.length}<ul class="aksara-posts">
          {#each posts as p (p.id)}<li>
              <a href={'/square/' + p.id}><span class="aksara-text">{excerpt(p.text)}</span><small>{relativeDate(p.created)}</small></a>
            </li>{/each}
        </ul>
      {:else}<p class="aksara-note">{m.jp_none()}</p>{/if}
    </section>
  {/if}
</div>

<style>
  .aksara-page { --gutter: 16px; padding-inline: var(--gutter); padding-bottom: 32px; max-width: 720px; }
  @media (min-width: 768px) { .aksara-page { --gutter: 24px; } }
  .aksara-page :global(.cx-page-head) { padding-inline: 0; padding-top: 26px; }
  .aksara-page :global(.cx-page-head h1) { font-size: 26px; font-weight: 800; letter-spacing: -0.02em; }
  @media (max-width: 767px) { .aksara-page :global(.cx-page-head h1) { font-size: 22px; } }
  .aksara-who { display: grid; grid-template-columns: 44px minmax(0, 1fr); gap: 14px; padding-bottom: 24px; }
  .aksara-mark { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; background: var(--muted); color: var(--foreground); }
  .aksara-who p { margin: 0; font-size: 16px; line-height: 1.55; max-width: 60ch; }
  .aksara-who .aksara-meta { margin-top: 8px; font-size: 14.5px; line-height: 1.5; color: var(--muted-foreground); }
  .aksara-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
  @media (max-width: 767px) { .aksara-actions :global(a) { min-height: 44px; } }
  .aksara-block { margin: 0 calc(var(--gutter) * -1); padding: 28px var(--gutter) 8px; border-top: 1px solid var(--border); }
  .aksara-block h2 { margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.015em; }
  .aksara-note { margin: 6px 0 0; font-size: 13.5px; color: var(--muted-foreground); }
  .desk-pills { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
  .desk-pill {
    display: inline-flex; align-items: center; gap: 8px; min-height: 36px; padding: 0 14px;
    border-radius: var(--r-pill, 999px); border: 1px solid var(--border); background: transparent;
    color: var(--foreground); font-size: 13.5px; font-weight: 550; cursor: pointer;
    transition: background-color 0.16s ease, border-color 0.16s ease;
  }
  .desk-pill strong { font-variant-numeric: tabular-nums; font-weight: 700; opacity: 0.78; }
  .desk-pill:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .desk-pill.active { background: var(--foreground); color: var(--background); border-color: var(--foreground); }
  .desk-pill.active strong { opacity: 1; }
  .desk-pill:focus-visible { outline: 2px solid var(--ring, var(--brand)); outline-offset: 2px; }
  .desk-empty { margin-top: 14px; padding-bottom: 12px; }
  .desk-harvest { list-style: none; margin: 12px 0 0; padding: 0; }
  .desk-harvest li { display: grid; gap: 6px; padding: 14px 0; border-top: 1px solid var(--border); }
  .desk-harvest p { margin: 0; }
  .desk-links { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; font-size: 13.5px; color: var(--muted-foreground); }
  .desk-links a { color: var(--foreground); text-decoration: underline; text-underline-offset: 3px; }
  .desk-links a:focus-visible { outline: 2px solid var(--ring, var(--brand)); outline-offset: 2px; border-radius: 4px; }
  .aksara-slots, .aksara-posts { list-style: none; margin: 12px 0 0; padding: 0; }
  .aksara-slots li { display: grid; grid-template-columns: 56px minmax(0, 1fr); gap: 4px 12px; padding: 14px 0; border-top: 1px solid var(--border); }
  .aksara-time { font-size: 17px; font-weight: 800; font-variant-numeric: tabular-nums; line-height: 1.3; }
  .aksara-label { display: block; font-weight: 700; font-size: 16px; letter-spacing: -0.012em; }
  .aksara-does { display: block; margin-top: 2px; font-size: 14.5px; color: var(--muted-foreground); line-height: 1.45; }
  .aksara-state { grid-column: 2; font-size: 13.5px; color: var(--muted-foreground); }
  .aksara-state[data-state='selesai'], .aksara-state[data-state='berjalan'] { color: var(--foreground); font-weight: 600; }
  .aksara-state a { display: inline-flex; align-items: center; min-height: 44px; margin-block: -12px; color: inherit; text-decoration: underline; text-underline-offset: 3px; }
  .aksara-posts li { border-top: 1px solid var(--border); }
  .aksara-posts a { display: grid; gap: 4px; margin: 0 calc(var(--gutter) * -1); padding: 14px var(--gutter); color: inherit; text-decoration: none; transition: background-color 0.2s cubic-bezier(0.16, 1, 0.3, 1); }
  .aksara-posts a:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .aksara-posts a:focus-visible, .aksara-state a:focus-visible { outline: 2px solid var(--ring, var(--brand)); outline-offset: -2px; }
  .aksara-text { font-size: 15px; line-height: 1.5; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; overflow: hidden; }
  .aksara-posts small { font-size: 13.5px; color: var(--muted-foreground); }
  .aksara-skel { display: grid; gap: 0; margin: 0 calc(var(--gutter) * -1); padding: 28px var(--gutter); border-top: 1px solid var(--border); }
  .aksara-skel span { height: 64px; margin-top: 12px; border-radius: 12px; background: color-mix(in oklab, var(--foreground) 5%, var(--background)); }
  @keyframes aksara-pulse { to { opacity: 0.55; } }
  @media (prefers-reduced-motion: no-preference) { .aksara-skel span { animation: aksara-pulse 1.4s ease-in-out infinite alternate; } }
</style>
