<script lang="ts">
  import '../../styles/screens/studio.css'
  import { m } from '../../paraglide/messages.js'
  import { intlLocale } from '../../lib/i18n.ts'
  // The Dasbor (the internal note "dasbor"): home for anyone who looks after something. The operator sees the
  // whole node in sections; every steward sees one card per community they look after. The server checks access on
  // every request (src/ops/angka.ts); this page only decides what to ask for.
  import { CircleAlert, ChevronRight, LockKeyhole, ArrowUpRight, LayoutDashboard } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import DasborTabs from './DasborTabs.svelte'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import AngkaView from './AngkaView.svelte'
  import { request, relativeDate, type Auth } from '../../lib/api'
  import { num, percent, range, LIMIT_LABELS, type DasborSection, type NodeNumbers, type StewardCard } from './dasbor'

  let { auth, section = 'ringkasan' }: { auth: Auth; section?: DasborSection } = $props()
  const LOAD_TIMEOUT_MS = 15_000
  let home = $state<{ operator: boolean; communities: StewardCard[] } | null>(null),
    homeState = $state<'loading' | 'ready' | 'error'>('loading'),
    homeError = $state(''),
    homeAttempt = $state(0),
    node = $state<NodeNumbers | null>(null),
    nodeState = $state<'idle' | 'loading' | 'ready' | 'error'>('idle'),
    nodeError = $state(''),
    nodeAttempt = $state(0)
  const operator = $derived(auth.steward)
  const needsNode = $derived(operator && ['ringkasan', 'angka', 'sistem'].includes(section))

  function retryHome() { homeAttempt += 1 }
  function retryNode() { nodeAttempt += 1 }

  $effect(() => {
    void homeAttempt
    if (!auth.actor) return
    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; controller.abort() }, LOAD_TIMEOUT_MS)
    homeState = 'loading'
    homeError = ''
    request<{ operator: boolean; communities: StewardCard[] }>('/v1/dashboard', undefined, controller.signal)
      .then((h) => {
        home = h
        homeState = 'ready'
      })
      .catch((e) => {
        if (timedOut) {
          homeState = 'error'
          homeError = m.dp_load_timeout()
        } else if (!controller.signal.aborted) {
          homeState = 'error'
          homeError = e instanceof Error ? e.message : m.dp_load_failed()
        }
      })
      .finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  })
  $effect(() => {
    void nodeAttempt
    if (!auth.actor || !needsNode) return
    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; controller.abort() }, LOAD_TIMEOUT_MS)
    nodeState = 'loading'
    nodeError = ''
    request<NodeNumbers>('/v1/dashboard/node', undefined, controller.signal)
      .then((n) => {
        node = n
        nodeState = 'ready'
      })
      .catch((e) => {
        if (timedOut) {
          nodeState = 'error'
          nodeError = m.dp_node_timeout()
        } else if (!controller.signal.aborted) {
          nodeState = 'error'
          nodeError = e instanceof Error ? e.message : m.dp_node_failed()
        }
      })
      .finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  })

  // The free plan's fullest limit today, for the summary line.
  const fullest = $derived.by(() => {
    const day = node?.cost?.days[0]
    if (!day) return null
    const entries = Object.entries(day.percent) as [keyof typeof LIMIT_LABELS, number][]
    return entries.sort((a, b) => b[1] - a[1])[0]
  })
  const role = (r: StewardCard['role']) => (r === 'owner' ? m.community_role_owner() : m.community_role_moderator())
  const when = (t: number) => new Date(t).toLocaleString(intlLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const version = (() => {
    const src = [...document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')].map((s) => s.src).find((s) => s.includes('/assets/'))
    return src ? src.split('/').pop()!.replace(/\.js$/, '') : m.dp_local()
  })()
</script>

{#snippet loadError(message: string, onRetry: () => void)}
  <div class="dasbor-retry" role="alert">
    <CircleAlert size={18} />
    <div class="dasbor-retry-body">
      <p>{message}</p>
      <Button variant="outline" size="sm" onclick={onRetry}>{m.common_retry()}</Button>
    </div>
  </div>
{/snippet}

{#snippet broken(n: NodeNumbers)}
  {#if n.system?.broken.length}
    <div class="dasbor-broken" role="alert">
      <CircleAlert size={18} />
      <div>
        {#each n.system.broken as b (b.kind)}<p>{b.message}</p>{/each}
        {#if section !== 'sistem'}<a href="/dashboard/sistem">{m.dp_open_system()}<ChevronRight size={14} /></a>{/if}
      </div>
    </div>
  {/if}
{/snippet}

{#snippet cards()}
  <section class="dasbor-section" aria-labelledby="dasbor-mine">
    <h2 id="dasbor-mine">{m.dp_mine()}</h2>
    {#if !home && homeState === 'error'}
      {@render loadError(homeError || m.dp_load_failed(), retryHome)}
    {:else if !home}
      <ContentSkeleton />
    {:else if !home.communities.length}
      <p class="dasbor-muted">{m.dp_mine_none()}</p>
    {:else}
      <ul class="dasbor-cards">
        {#each home.communities as c (c.id)}
          <li>
            <a href={'/communities/' + c.id + '?tab=kelola'}>
              <span class="dasbor-card-head">
                <strong>{c.title}</strong>
                <span class="dasbor-card-meta">{role(c.role)}{#if c.visibility !== 'public'}{' · '}<LockKeyhole size={12} />{' ' + m.av_members_only()}{/if}</span>
              </span>
              <dl>
                <div><dt>{m.av_active_7()}</dt><dd>{range(c.activeWeek)}</dd></div>
                <div><dt>{m.db_m_members()}</dt><dd>{num(c.newMembersWeek)}</dd></div>
                <div class:waiting={c.waiting.reports > 0}><dt>{m.sr_title()}</dt><dd>{c.waiting.reports}</dd></div>
                <div class:waiting={(c.waiting.joinRequests ?? 0) > 0}><dt>{m.dp_want_join()}</dt><dd>{c.waiting.joinRequests ?? 0}</dd></div>
              </dl>
              <span class="dasbor-card-go">{m.community_manage()}<ChevronRight size={15} /></span>
            </a>
          </li>
        {/each}
      </ul>
      <p class="dasbor-muted">{m.dp_cards_note()}</p>
    {/if}
  </section>
{/snippet}

{#snippet status()}
  {#if node?.system}
    {@const sys = node.system}
    <section class="dasbor-section" aria-labelledby="dasbor-health">
      <h2 id="dasbor-health">{m.dp_health()}</h2>
      {@render broken(node)}
      <dl class="dasbor-facts">
        <div><dt>{m.dp_backups()}</dt><dd>{!sys.backups.configured ? m.dp_no_storage() : sys.backups.error ? m.dp_backup_failed({ error: sys.backups.error }) : sys.backups.last ? m.dp_backup_ok({ when: relativeDate(sys.backups.last.created) }) : m.dp_no_backup()}</dd></div>
        <div><dt>Model</dt><dd>{sys.model.keyFailing ? m.dp_key_refused({ when: when(sys.model.keyFailing.at) }) : sys.model.keyed ? m.dp_keyed() : m.dp_workers_ai()}</dd></div>
        <div><dt>{m.dp_errors_today()}</dt><dd>{node.cost?.days[0] ? m.dp_errors_n({ n: num(node.cost.days[0].errors) }) : m.dp_not_measured()}</dd></div>
        <div><dt>{m.dp_version()}</dt><dd class="dasbor-code">{version}</dd></div>
      </dl>
      <p class="dasbor-muted">{m.dp_keys_note_a()} <a href="/dashboard/aksara">Aksara</a>{m.dp_keys_note_b()}</p>
    </section>
  {:else if node === null && nodeState === 'error'}
    <section class="dasbor-section" aria-labelledby="dasbor-health">
      <h2 id="dasbor-health">{m.dp_health()}</h2>
      {@render loadError(nodeError || m.dp_node_failed(), retryNode)}
    </section>
  {:else if node === null}
    <ContentSkeleton />
  {/if}
{/snippet}

<div class="studio-page dasbor">
  {#if !auth.actor}
    <section class="etnos-nodata"><LayoutDashboard size={28} /><h1>{m.page_dashboard()}</h1><p>{m.dp_sign_in_hint()}</p><Button href="/login">{m.shell_login()}</Button></section>
  {:else}
    <DasborTabs current={section} {operator} />
    {#if !operator && !['ringkasan', 'konten'].includes(section)}
      <section class="etnos-nodata"><h1>{m.page_dashboard()}</h1><p>{m.dp_node_only()}</p><Button variant="outline" href="/dashboard">{m.dp_back()}</Button></section>
    {:else if section === 'ringkasan'}
      <div class="commons-page-head"><div><h1>{m.page_dashboard()}</h1><p class="cx-hint">{operator ? m.dp_lede_operator() : m.dp_lede_steward()}</p></div></div>
      {#if operator}
        <section class="dasbor-section" aria-labelledby="dasbor-node">
          <h2 id="dasbor-node">{m.dp_whole()}</h2>
          {#if !node && nodeState === 'error'}
            {@render loadError(nodeError || m.dp_node_failed(), retryNode)}
          {:else if !node}
            <ContentSkeleton />
          {:else}
            {@render broken(node)}
            <dl class="dasbor-stats">
              <div><dt>{m.dp_active_today()}</dt><dd>{range(node.active.day)}</dd></div>
              <div><dt>{m.av_active_7()}</dt><dd>{range(node.active.week)}</dd></div>
              <div><dt>{m.dp_active_30()}</dt><dd>{range(node.active.month)}</dd></div>
              <div><dt>{m.dp_new_7()}</dt><dd>{num(node.week.people ?? 0)}</dd></div>
            </dl>
            {#if node.active.week.low !== node.active.week.high || node.active.month.low !== node.active.month.high}<p class="dasbor-muted">{m.dp_range_note()}</p>{/if}
            <ul class="dasbor-rows">
              <li><a href="/dashboard/undangan"><span>{m.dp_invites_waiting()}</span><strong class:waiting={(node.waiting.inviteRequests ?? 0) > 0}>{node.waiting.inviteRequests ?? 0}</strong><ChevronRight size={16} /></a></li>
              <li><a href="/dashboard/moderasi"><span>{m.dp_reports_open()}</span><strong class:waiting={node.waiting.reports > 0}>{node.waiting.reports}</strong><ChevronRight size={16} /></a></li>
              <li><a href="/dashboard/angka"><span>{m.av_free_today()}{fullest ? ', ' + LIMIT_LABELS[fullest[0]] : ''}</span><strong class:waiting={(fullest?.[1] ?? 0) >= 80}>{fullest ? percent(fullest[1]) : m.dp_unmeasured()}</strong><ChevronRight size={16} /></a></li>
            </ul>
          {/if}
        </section>
      {/if}
      {@render cards()}
    {:else if section === 'angka'}
      <div class="commons-page-head"><div><h1>{m.db_tab_numbers()}</h1><p class="cx-hint">{m.dp_numbers_lede()}</p></div></div>
      {#if node}
        <AngkaView data={node} node />
      {:else if nodeState === 'error'}
        <section class="dasbor-section">{@render loadError(nodeError || m.dp_node_failed(), retryNode)}</section>
      {:else}
        <ContentSkeleton />
      {/if}
    {:else if section === 'undangan'}
      {#await import('./StudioInvites.svelte')}<ContentSkeleton />{:then module}<module.default {auth} />{/await}
    {:else if section === 'moderasi'}
      {#await import('./StudioReports.svelte')}<ContentSkeleton />{:then module}<module.default {auth} />{/await}
    {:else if section === 'aksara'}
      <div class="commons-page-head"><div><h1>Aksara</h1><p class="cx-hint">{m.dp_aksara_lede()}</p></div><a class="commons-quiet-link" href="/agents">{m.db_tab_agents()}<ArrowUpRight size={14} /></a></div>
      <div class="dasbor-aksara">
        {#await import('../aksara/AksaraSwitch.svelte') then module}<module.default />{/await}
        {#await import('./ServiceKeys.svelte') then module}<module.default />{/await}
        {#await import('../knowledge/KnowledgeSeed.svelte') then module}<module.default />{/await}
      </div>
    {:else if section === 'konten'}
      {#await import('./StudioPage.svelte')}<ContentSkeleton />{:then module}<module.default {auth} />{/await}
    {:else if section === 'sistem'}
      {#await import('./DeploymentSettings.svelte')}<ContentSkeleton />{:then module}<module.default {auth} {status} />{/await}
    {/if}
  {/if}
</div>

<style>
  .dasbor { padding-bottom: 48px; }
  .dasbor-section { padding: 24px var(--studio-gutter, 24px) 20px; border-bottom: 1px solid var(--border); display: grid; gap: 14px; }
  .dasbor-section:last-child { border-bottom: 0; }
  .dasbor-section h2 { margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.015em; line-height: 1.15; }
  .dasbor-muted { margin: 0; font-size: 13.5px; color: var(--muted-foreground); line-height: 1.45; max-width: 68ch; }
  .dasbor-muted a { color: var(--foreground); text-underline-offset: 3px; }
  .dasbor-retry { display: flex; gap: 12px; align-items: flex-start; padding: 14px 16px; border: 1px solid var(--border); border-radius: var(--r-card); background: color-mix(in oklab, var(--foreground) 3%, transparent); }
  .dasbor-retry :global(svg) { flex: none; margin-top: 2px; color: var(--muted-foreground); }
  .dasbor-retry-body { display: grid; gap: 10px; justify-items: start; }
  .dasbor-retry-body p { margin: 0; font-size: 14.5px; line-height: 1.45; color: var(--foreground); }
  .dasbor-broken { display: flex; gap: 10px; align-items: flex-start; padding: 12px 14px; border-radius: var(--r-field); color: var(--destructive); background: color-mix(in oklab, var(--destructive) 9%, transparent); }
  .dasbor-broken :global(svg) { flex: none; margin-top: 2px; }
  .dasbor-broken div { display: grid; gap: 4px; }
  .dasbor-broken p { margin: 0; font-size: 14.5px; font-weight: 600; line-height: 1.4; }
  .dasbor-broken a { display: inline-flex; align-items: center; gap: 2px; font-size: 13.5px; color: inherit; width: fit-content; text-underline-offset: 3px; }
  .dasbor-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin: 0; border: 1px solid var(--border); border-radius: var(--r-card); overflow: hidden; }
  .dasbor-stats div { padding: 12px 16px 14px; display: grid; gap: 2px; }
  .dasbor-stats div + div { border-left: 1px solid var(--border); }
  .dasbor-stats dt, .dasbor-cards dt { font-size: 13.5px; color: var(--muted-foreground); }
  .dasbor-stats dd { margin: 0; font-size: 26px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.15; font-variant-numeric: tabular-nums; }
  .dasbor-rows { list-style: none; margin: 0 calc(var(--studio-gutter, 24px) * -1); padding: 0; }
  .dasbor-rows a { display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 0 var(--studio-gutter, 24px); color: var(--foreground); text-decoration: none; border-bottom: 1px solid var(--border); font-size: 15px; }
  .dasbor-rows li:first-child a { border-top: 1px solid var(--border); }
  .dasbor-rows li:last-child a { border-bottom: 0; }
  .dasbor-section:has(> .dasbor-rows:last-child) { padding-bottom: 0; }
  .dasbor-rows a:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .dasbor-rows a:focus-visible, .dasbor-cards a:focus-visible { outline: 2px solid var(--brand, var(--foreground)); outline-offset: -2px; }
  .dasbor-rows span { flex: 1; min-width: 0; }
  .dasbor-rows strong { font-size: 16px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .dasbor-rows :global(svg) { color: var(--muted-foreground); flex: none; }
  strong.waiting, .waiting dd { color: var(--brand, var(--foreground)); }
  .dasbor-cards { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
  .dasbor-cards a { display: grid; gap: 14px; padding: 16px; border: 1px solid var(--border); border-radius: var(--r-card); color: var(--foreground); text-decoration: none; height: 100%; }
  .dasbor-cards a:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .dasbor-card-head { display: grid; gap: 2px; }
  .dasbor-card-head strong { font-size: 16px; font-weight: 700; letter-spacing: -0.012em; line-height: 1.3; }
  .dasbor-card-meta { font-size: 13.5px; color: var(--muted-foreground); display: inline-flex; align-items: center; gap: 4px; }
  .dasbor-cards dl { margin: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 12px; }
  .dasbor-cards dl div { display: grid; gap: 0; }
  .dasbor-cards dd { margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.015em; font-variant-numeric: tabular-nums; }
  .dasbor-card-go { display: inline-flex; align-items: center; gap: 2px; font-size: 14px; font-weight: 600; color: var(--muted-foreground); }
  .dasbor-facts { margin: 0; display: grid; }
  .dasbor-facts div { display: grid; grid-template-columns: 12em minmax(0, 1fr); gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 14.5px; }
  .dasbor-facts dt { color: var(--muted-foreground); }
  .dasbor-facts dd { margin: 0; overflow-wrap: anywhere; }
  .dasbor-code { font-family: ui-monospace, monospace; font-size: 13px; }
  .dasbor-aksara { display: grid; }
  @media (max-width: 767px) {
    .dasbor-section { padding: 20px 16px 18px; }
    .dasbor-section h2 { font-size: 20px; }
    .dasbor-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .dasbor-stats div:nth-child(3) { border-left: 0; }
    .dasbor-stats div:nth-child(n + 3) { border-top: 1px solid var(--border); }
    .dasbor-stats dd { font-size: 22px; }
    .dasbor-rows { margin-inline: -16px; }
    .dasbor-rows a { padding-inline: 16px; }
    .dasbor-facts div { grid-template-columns: 1fr; gap: 2px; }
  }
</style>
