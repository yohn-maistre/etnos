<script lang="ts">
  // 45-second 3-step full-canvas onboarding (/mulai):
  // Step 1: Wilayah & bahasa (optional place + language pills)
  // Step 2: Pilih ruang minat (16 day-one interest rooms + Abstraksi / Alumni AS showcases)
  // Step 3: Siap masuk (summary preview + quiet recovery key note -> Buka Beranda)
  import {
    ArrowLeft,
    ArrowRight,
    Bike,
    BookOpen,
    Building2,
    Calendar,
    Camera,
    Check,
    Code2,
    Coffee,
    Compass,
    Globe2,
    GraduationCap,
    HeartPulse,
    KeyRound,
    LoaderCircle,
    MapPin,
    MessageCircle,
    Music,
    Search,
    ShoppingBag,
    Sparkles,
    Trees,
    Trophy,
    Users,
  } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import BrandWordmark from '../../components/BrandWordmark.svelte'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import { request, type Auth } from '../../lib/api'
  import type { ContextNode } from './context-tree'
  import { setPlaceScope } from '../maps/place-scope.svelte'
  import { notify } from '../../lib/notifications.svelte'
  import { m } from '../../paraglide/messages.js'

  type Suggestion = {
    id: string
    title: string
    description: string
    admission: string
    because: string[]
    joined: boolean
    slug?: string | null
    groupTitle?: string | null
    groupSlug?: string | null
    memberCount?: number
  }
  type FilterKey = 'all' | 'flagship' | 'hobby' | 'study'

  let { auth, onDone, navigate }: { auth: Auth; onDone: () => void; navigate: (href: string) => void } = $props()

  let step = $state<1 | 2 | 3>(1)
  let contexts = $state<ContextNode[] | null>(null)
  let chosen = $state<ContextNode[]>([])
  let query = $state('')
  let matched = $state<Suggestion[]>([])
  let general = $state<Suggestion[]>([])
  let selectedRoomIds = $state<string[]>([])
  let roomFilter = $state<FilterKey>('all')
  let finishing = $state(false)

  const placeKinds = new Set(['region', 'place'])
  const byTitle = (a: ContextNode, b: ContextNode) => a.title.localeCompare(b.title, 'id')
  const regions = $derived((contexts ?? []).filter((c) => c.kind === 'region').sort(byTitle))
  const languages = $derived((contexts ?? []).filter((c) => c.kind === 'language' && (c.indexed ?? 0) > 0).sort(byTitle))
  const found = $derived.by(() => {
    const q = query.trim().toLowerCase()
    if (q.length < 2 || !contexts) return []
    return contexts
      .filter(
        (c) =>
          (placeKinds.has(c.kind) || c.kind === 'language') &&
          (c.title.toLowerCase().includes(q) || (c.aliases ?? []).some((a) => a.toLowerCase().includes(q))),
      )
      .sort(byTitle)
      .slice(0, 12)
  })
  const isChosen = (c: ContextNode) => chosen.some((x) => x.id === c.id)
  function toggleContext(c: ContextNode) {
    chosen = isChosen(c) ? chosen.filter((x) => x.id !== c.id) : chosen.length >= 8 ? chosen : [...chosen, c]
  }

  $effect(() => {
    void request<ContextNode[]>('/v1/contexts', undefined, undefined, true)
      .then((list) => (contexts = list))
      .catch(() => (contexts = []))
  })

  let generation = 0
  $effect(() => {
    const slugs = chosen.map((c) => c.slug).join(',')
    const mine = ++generation
    void request<{ matched: Suggestion[]; general: Suggestion[] }>(
      '/v1/communities/suggest?contexts=' + encodeURIComponent(slugs),
      undefined,
      undefined,
      true,
    )
      .then((r) => {
        if (mine !== generation) return
        matched = r.matched
        general = r.general
      })
      .catch(() => {})
  })

  const allRooms = $derived.by(() => {
    const seen = new Set<string>()
    const out: Suggestion[] = []
    for (const s of [...matched, ...general]) {
      if (seen.has(s.id)) continue
      seen.add(s.id)
      out.push(s)
    }
    return out
  })

  const HOBBY_SLUGS = new Set(['motor-touring', 'kopi-pangan', 'musik-papua', 'foto-video', 'sepak-bola', 'market', 'creative', 'natal-dari-kampung'])
  const STUDY_SLUGS = new Set(['opportunities', 'teknologi-kode', 'bahasa-kampung', 'buku-bacaan', 'perjalanan-jalur', 'kesehatan-gizi', 'alam-pesisir', 'diaspora-perantauan', 'acara-komunitas', 'questions', 'notices'])

  const visibleRooms = $derived.by(() => {
    if (roomFilter === 'all') return allRooms
    if (roomFilter === 'flagship') {
      return allRooms.filter((r) => !!r.groupTitle || (r.slug ?? '').startsWith('flagship-'))
    }
    if (roomFilter === 'hobby') {
      return allRooms.filter((r) => HOBBY_SLUGS.has(r.slug ?? ''))
    }
    return allRooms.filter((r) => STUDY_SLUGS.has(r.slug ?? '') || r.because.length > 0)
  })

  const isRoomSelected = (s: Suggestion) => s.joined || selectedRoomIds.includes(s.id)
  function toggleRoom(s: Suggestion) {
    if (s.joined || s.admission !== 'open') return
    selectedRoomIds = selectedRoomIds.includes(s.id)
      ? selectedRoomIds.filter((id) => id !== s.id)
      : [...selectedRoomIds, s.id]
  }

  const chosenRooms = $derived(allRooms.filter((r) => selectedRoomIds.includes(r.id) || r.joined))
  const selectedPlace = $derived(chosen.find((c) => placeKinds.has(c.kind)))
  const firstName = $derived((auth.actor?.name ?? '').split(/\s+/)[0])
  const progressPct = $derived(step === 1 ? 33.33 : step === 2 ? 66.66 : 100)
  const ridgeShift = $derived(step === 1 ? '0%' : step === 2 ? '-8%' : '-16%')

  function iconForRoom(s: Suggestion) {
    const slug = s.slug ?? ''
    if (slug.startsWith('flagship-') || s.groupTitle) return Building2
    if (slug === 'motor-touring') return Bike
    if (slug === 'opportunities') return GraduationCap
    if (slug === 'kopi-pangan') return Coffee
    if (slug === 'teknologi-kode') return Code2
    if (slug === 'musik-papua') return Music
    if (slug === 'foto-video') return Camera
    if (slug === 'sepak-bola') return Trophy
    if (slug === 'bahasa-kampung') return MessageCircle
    if (slug === 'buku-bacaan') return BookOpen
    if (slug === 'market') return ShoppingBag
    if (slug === 'perjalanan-jalur') return Compass
    if (slug === 'kesehatan-gizi') return HeartPulse
    if (slug === 'alam-pesisir') return Trees
    if (slug === 'diaspora-perantauan') return Globe2
    if (slug === 'acara-komunitas') return Calendar
    if (slug === 'natal-dari-kampung') return Sparkles
    return Users
  }

  async function finish(applyChoices: boolean) {
    if (finishing) return
    finishing = true
    try {
      if (applyChoices && selectedRoomIds.length) {
        const results = await Promise.allSettled(
          selectedRoomIds.map((id) => request(`/v1/communities/${id}/join`, {})),
        )
        const failedCount = results.filter((r) => r.status === 'rejected').length
        if (failedCount === selectedRoomIds.length) {
          notify(m.jf_failed())
        }
      }
      await request('/auth/first-run', {}).catch(() => {
        /* First-run flag is best-effort. */
      })
      if (applyChoices && selectedPlace) {
        setPlaceScope({ slug: selectedPlace.slug, title: selectedPlace.title })
      }
      onDone()
      navigate('/')
    } finally {
      finishing = false
    }
  }
</script>

<div class="mulai-canvas" data-step={step}>
  <div class="mulai-progress-track" role="progressbar" aria-valuemin={1} aria-valuemax={3} aria-valuenow={step} aria-label={m.frun_step_label({ step, total: 3 })}>
    <div class="mulai-progress-fill" style={`width:${progressPct}%`}></div>
  </div>

  <header class="mulai-top">
    <a class="mulai-wordmark" href="/" aria-label="etnos">
      <BrandWordmark />
    </a>
    <div class="mulai-top-right">
      <div class="mulai-dots" aria-hidden="true">
        <span class:is-active={step === 1} class:is-done={step > 1}></span>
        <span class:is-active={step === 2} class:is-done={step > 2}></span>
        <span class:is-active={step === 3}></span>
      </div>
      <Button variant="ghost" size="sm" class="mulai-skip" disabled={finishing} onclick={() => finish(false)}>
        {m.pk_skip()}
      </Button>
    </div>
  </header>

  <main class="mulai-stage">
    {#if !auth.actor}
      <section class="mulai-center">
        <h1>{m.frun_start()}</h1>
        <p class="mulai-sub">{m.frun_sign_in()}</p>
        <div class="mulai-nav">
          <Button class="mulai-pill-btn" href="/login">{m.shell_login()}</Button>
        </div>
      </section>
    {:else if !contexts}
      <div class="mulai-loading">
        <ContentSkeleton />
      </div>
    {:else if step === 1}
      <section class="mulai-center">
        <h1>{firstName ? m.frun_step1_title_named({ name: firstName }) : m.frun_step1_title()}</h1>
        <p class="mulai-sub">{m.frun_step1_sub()}</p>

        <div class="mulai-search-wrap">
          <Search size={16} aria-hidden="true" />
          <Input bind:value={query} placeholder={m.frun_search_placeholder()} autocomplete="off" aria-label={m.frun_search()} />
        </div>

        {#if found.length}
          <div class="mulai-pills">
            {#each found as c (c.id)}
              <button type="button" class="mulai-pill" aria-pressed={isChosen(c)} onclick={() => toggleContext(c)}>
                {#if isChosen(c)}<Check size={14} aria-hidden="true" />{/if}
                <span>{c.title}</span>
              </button>
            {/each}
          </div>
        {/if}

        <div class="mulai-group">
          <div class="mulai-pills">
            {#each regions as c (c.id)}
              <button type="button" class="mulai-pill" aria-pressed={isChosen(c)} onclick={() => toggleContext(c)}>
                {#if isChosen(c)}<Check size={14} aria-hidden="true" />{/if}
                <span>{c.title}</span>
              </button>
            {/each}
            {#each languages as c (c.id)}
              <button type="button" class="mulai-pill is-lang" aria-pressed={isChosen(c)} onclick={() => toggleContext(c)}>
                {#if isChosen(c)}<Check size={14} aria-hidden="true" />{/if}
                <span>{c.title}</span>
              </button>
            {/each}
          </div>
        </div>

        {#if chosen.some((c) => !regions.includes(c) && !languages.includes(c))}
          <div class="mulai-pills">
            {#each chosen.filter((c) => !regions.includes(c) && !languages.includes(c)) as c (c.id)}
              <button type="button" class="mulai-pill" aria-pressed="true" onclick={() => toggleContext(c)}>
                <Check size={14} aria-hidden="true" />
                <span>{c.title}</span>
              </button>
            {/each}
          </div>
        {/if}
      </section>
    {:else if step === 2}
      <section class="mulai-center is-wide">
        <h1>{m.frun_step2_title()}</h1>
        <p class="mulai-sub">{m.frun_step2_sub()}</p>

        <div class="mulai-toolbar">
          <div class="mulai-filter-row" role="tablist" aria-label={m.frun_filter_label()}>
            {#each [
              ['all', m.frun_filter_all()],
              ['flagship', m.frun_filter_flagship()],
              ['hobby', m.frun_filter_hobby()],
              ['study', m.frun_filter_study()],
            ] as [key, label]}
              <button
                type="button"
                role="tab"
                class="mulai-filter-pill"
                aria-selected={roomFilter === key}
                onclick={() => (roomFilter = key as FilterKey)}
              >
                {label}
              </button>
            {/each}
          </div>
          <span class="mulai-count-badge" aria-live="polite">
            {m.frun_selected_count({ count: chosenRooms.length })}
          </span>
        </div>

        <div class="mulai-room-grid">
          {#each visibleRooms as room (room.id)}
            {@const Icon = iconForRoom(room)}
            {@const active = isRoomSelected(room)}
            <button
              type="button"
              class="mulai-room-card"
              aria-pressed={active}
              disabled={room.admission !== 'open' && !room.joined}
              onclick={() => toggleRoom(room)}
            >
              <div class="mulai-room-head">
                <span class="mulai-room-icon" aria-hidden="true"><Icon size={17} /></span>
                {#if room.groupTitle}
                  <span class="mulai-room-tag">{room.groupTitle}</span>
                {:else if room.because.length}
                  <span class="mulai-room-tag">{room.because[0]}</span>
                {/if}
                <span class="mulai-room-check" aria-hidden="true">
                  {#if active}<Check size={14} />{/if}
                </span>
              </div>
              <strong>{room.title}</strong>
              <p>{room.description}</p>
            </button>
          {/each}
        </div>
      </section>
    {:else}
      <section class="mulai-center">
        <h1>{m.frun_step3_title()}</h1>
        <p class="mulai-sub">{m.frun_step3_sub()}</p>

        <div class="mulai-summary">
          <div class="mulai-summary-row">
            <span class="mulai-summary-label"><MapPin size={15} aria-hidden="true" /> {m.frun_summary_place()}</span>
            <span class="mulai-summary-value">
              {selectedPlace ? selectedPlace.title : m.frun_summary_place_all()}
            </span>
          </div>

          <div class="mulai-summary-row is-stack">
            <span class="mulai-summary-label"><Users size={15} aria-hidden="true" /> {m.frun_summary_rooms()}</span>
            <div class="mulai-summary-pills">
              {#if chosenRooms.length}
                {#each chosenRooms as room (room.id)}
                  <span class="mulai-summary-chip">{room.title}</span>
                {/each}
              {:else}
                <span class="mulai-summary-chip">{m.frun_summary_rooms_default()}</span>
              {/if}
            </div>
          </div>

          <div class="mulai-recovery">
            <KeyRound size={15} aria-hidden="true" />
            <div>
              <strong>{m.frun_recovery_title()}</strong>
              <p>{m.frun_recovery_note()}</p>
            </div>
          </div>
        </div>
      </section>
    {/if}
  </main>

  {#if auth.actor && contexts}
    <footer class="mulai-footer">
      <div class="mulai-nav">
        {#if step > 1}
          <Button variant="ghost" class="mulai-back-btn" disabled={finishing} onclick={() => (step = (step - 1) as 1 | 2)}>
            <ArrowLeft size={16} />
            <span>{m.frun_back()}</span>
          </Button>
        {/if}
        {#if step < 3}
          <Button class="mulai-pill-btn" onclick={() => (step = (step + 1) as 2 | 3)}>
            <span>{m.frun_next()}</span>
            <ArrowRight size={16} />
          </Button>
        {:else}
          <Button class="mulai-pill-btn" disabled={finishing} onclick={() => finish(true)}>
            {#if finishing}<LoaderCircle size={16} class="animate-spin" />{/if}
            <span>{finishing ? m.frun_opening_home() : m.frun_open_home()}</span>
            {#if !finishing}<ArrowRight size={16} />{/if}
          </Button>
        {/if}
      </div>
    </footer>
  {/if}

  <div class="mulai-horizon" aria-hidden="true">
    <svg viewBox="0 0 1440 120" preserveAspectRatio="none" style={`transform:translateX(${ridgeShift})`}>
      <path
        class="ridge-far"
        d="M0,96 C140,70 250,42 380,68 C510,94 610,36 770,56 C930,76 1050,30 1210,58 C1310,75 1380,64 1440,56 L1440,120 L0,120 Z"
      />
      <path
        class="ridge-line"
        d="M0,98 C160,78 290,54 430,78 C570,102 680,48 840,68 C1000,88 1130,44 1280,72 C1360,86 1405,78 1440,72"
      />
    </svg>
  </div>
</div>

<style>
  .mulai-canvas {
    position: fixed;
    inset: 0;
    z-index: 40;
    display: flex;
    flex-direction: column;
    background: var(--background);
    color: var(--foreground);
    overflow-y: auto;
    overflow-x: hidden;
  }

  .mulai-progress-track {
    position: sticky;
    top: 0;
    z-index: 5;
    width: 100%;
    height: 3px;
    background: var(--border);
    flex: none;
  }
  .mulai-progress-fill {
    height: 100%;
    background: var(--brand);
    transition: width 320ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .mulai-top {
    position: relative;
    z-index: 3;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 20px 32px 12px;
    flex: none;
  }
  .mulai-wordmark {
    font-size: 28px;
    font-weight: 850;
    letter-spacing: -0.06em;
    line-height: 1;
    color: var(--foreground);
    text-decoration: none;
  }
  .mulai-wordmark :global(span) {
    color: var(--brand);
  }
  .mulai-top-right {
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .mulai-dots {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .mulai-dots span {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--foreground) 20%, transparent);
    transition: width 240ms ease-out, background-color 240ms ease-out;
  }
  .mulai-dots span.is-active {
    width: 22px;
    background: var(--brand);
  }
  .mulai-dots span.is-done {
    background: color-mix(in srgb, var(--brand) 55%, transparent);
  }
  .mulai-top-right :global(.mulai-skip) {
    color: var(--muted-foreground);
    border-radius: 999px;
  }

  .mulai-stage {
    position: relative;
    z-index: 2;
    flex: 1 0 auto;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px 24px 84px;
  }
  .mulai-loading {
    width: 100%;
    max-width: 680px;
  }
  .mulai-center {
    width: 100%;
    max-width: 680px;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 20px;
  }
  .mulai-center.is-wide {
    max-width: 960px;
  }
  .mulai-center h1 {
    margin: 0;
    font-size: clamp(28px, 3.6vw, 42px);
    font-weight: 780;
    line-height: 1.13;
    letter-spacing: -0.04em;
    text-wrap: balance;
    max-width: 20ch;
  }
  .mulai-sub {
    margin: -8px 0 4px;
    font-size: 15.5px;
    line-height: 1.55;
    color: var(--muted-foreground);
    max-width: 50ch;
  }

  .mulai-search-wrap {
    width: 100%;
    max-width: 440px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 14px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--card);
    color: var(--muted-foreground);
  }
  .mulai-search-wrap :global(input) {
    border: 0;
    background: transparent;
    box-shadow: none;
    min-height: 44px;
    padding-inline: 0;
  }
  .mulai-search-wrap :global(input:focus-visible) {
    outline: none;
    box-shadow: none;
  }
  .mulai-search-wrap:focus-within {
    border-color: var(--brand);
  }

  .mulai-group {
    width: 100%;
  }
  .mulai-pills {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 9px;
  }
  .mulai-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 40px;
    padding: 8px 16px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--card);
    color: var(--foreground);
    font: inherit;
    font-size: 14px;
    font-weight: 520;
    cursor: pointer;
    transition: background-color 160ms ease, border-color 160ms ease, color 160ms ease;
  }
  .mulai-pill:hover {
    background: var(--muted);
  }
  .mulai-pill[aria-pressed='true'] {
    background: var(--foreground);
    border-color: var(--foreground);
    color: var(--background);
  }
  .mulai-pill:focus-visible {
    outline: 2px solid var(--brand);
    outline-offset: 2px;
  }

  .mulai-toolbar {
    width: 100%;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .mulai-filter-row {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
  }
  .mulai-filter-pill {
    min-height: 34px;
    padding: 5px 13px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: transparent;
    color: var(--muted-foreground);
    font: inherit;
    font-size: 13px;
    font-weight: 550;
    cursor: pointer;
  }
  .mulai-filter-pill[aria-selected='true'] {
    background: var(--foreground);
    border-color: var(--foreground);
    color: var(--background);
  }
  .mulai-count-badge {
    font-size: 13px;
    font-weight: 600;
    color: var(--foreground);
    padding: 5px 12px;
    border-radius: 999px;
    background: var(--muted);
  }

  .mulai-room-grid {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 12px;
    text-align: left;
  }
  .mulai-room-card {
    display: grid;
    align-content: start;
    gap: 8px;
    padding: 15px 16px;
    border-radius: 16px;
    border: 1px solid var(--border);
    background: var(--card);
    color: var(--foreground);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: border-color 160ms ease, background-color 160ms ease;
  }
  .mulai-room-card:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--foreground) 32%, transparent);
    background: color-mix(in srgb, var(--muted) 45%, var(--card));
  }
  .mulai-room-card[aria-pressed='true'] {
    border-color: var(--foreground);
    background: color-mix(in srgb, var(--foreground) 7%, var(--card));
  }
  .mulai-room-card:focus-visible {
    outline: 2px solid var(--brand);
    outline-offset: 2px;
  }
  .mulai-room-head {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .mulai-room-icon {
    width: 32px;
    height: 32px;
    border-radius: 10px;
    display: grid;
    place-items: center;
    background: var(--muted);
    color: var(--foreground);
    flex: none;
  }
  .mulai-room-tag {
    font-size: 11.5px;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--muted);
    color: var(--muted-foreground);
    max-width: 110px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .mulai-room-check {
    margin-left: auto;
    width: 22px;
    height: 22px;
    border-radius: 999px;
    border: 1px solid var(--border);
    display: grid;
    place-items: center;
    flex: none;
  }
  .mulai-room-card[aria-pressed='true'] .mulai-room-check {
    background: var(--foreground);
    border-color: var(--foreground);
    color: var(--background);
  }
  .mulai-room-card strong {
    font-size: 14.5px;
    font-weight: 680;
    line-height: 1.3;
  }
  .mulai-room-card p {
    margin: 0;
    font-size: 13px;
    line-height: 1.45;
    color: var(--muted-foreground);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .mulai-summary {
    width: 100%;
    max-width: 520px;
    display: grid;
    gap: 16px;
    padding: 22px;
    border-radius: 20px;
    border: 1px solid var(--border);
    background: var(--card);
    text-align: left;
  }
  .mulai-summary-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--border);
  }
  .mulai-summary-row.is-stack {
    flex-direction: column;
    align-items: flex-start;
  }
  .mulai-summary-label {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 13px;
    font-weight: 600;
    color: var(--muted-foreground);
  }
  .mulai-summary-value {
    font-size: 14.5px;
    font-weight: 650;
  }
  .mulai-summary-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
  }
  .mulai-summary-chip {
    font-size: 13px;
    font-weight: 560;
    padding: 4px 11px;
    border-radius: 999px;
    background: var(--muted);
    color: var(--foreground);
  }
  .mulai-recovery {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    font-size: 13px;
    line-height: 1.5;
    color: var(--muted-foreground);
  }
  .mulai-recovery :global(svg) {
    flex: none;
    margin-top: 2px;
    color: var(--brand);
  }
  .mulai-recovery strong {
    display: block;
    font-size: 13.5px;
    color: var(--foreground);
    margin-bottom: 2px;
  }
  .mulai-recovery p {
    margin: 0;
  }

  .mulai-footer {
    position: sticky;
    bottom: 0;
    z-index: 4;
    display: flex;
    justify-content: center;
    padding: 18px 24px 28px;
    background: linear-gradient(to top, var(--background) 62%, transparent);
    flex: none;
  }
  .mulai-nav {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
  }
  .mulai-nav :global(.mulai-pill-btn) {
    min-height: 46px;
    border-radius: 999px;
    padding-inline: 26px;
    font-size: 15px;
    font-weight: 620;
  }
  .mulai-nav :global(.mulai-back-btn) {
    min-height: 46px;
    border-radius: 999px;
    padding-inline: 18px;
    color: var(--muted-foreground);
  }

  .mulai-horizon {
    position: fixed;
    inset: auto 0 0 0;
    height: 92px;
    z-index: 1;
    pointer-events: none;
    overflow: hidden;
  }
  .mulai-horizon svg {
    width: 120%;
    height: 100%;
    display: block;
    transition: transform 520ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .mulai-horizon .ridge-far {
    fill: color-mix(in srgb, var(--foreground) 4%, transparent);
  }
  .mulai-horizon .ridge-line {
    fill: none;
    stroke: color-mix(in srgb, var(--brand) 32%, transparent);
    stroke-width: 1.5;
  }

  @media (max-width: 767px) {
    .mulai-top {
      padding: 16px 18px 8px;
    }
    .mulai-wordmark {
      font-size: 24px;
    }
    .mulai-stage {
      padding: 16px 16px 28px;
      align-items: flex-start;
    }
    .mulai-center h1 {
      font-size: 26px;
    }
    .mulai-room-grid {
      grid-template-columns: 1fr;
    }
    .mulai-toolbar {
      justify-content: center;
    }
    .mulai-footer {
      padding: 14px 16px 22px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .mulai-progress-fill,
    .mulai-dots span,
    .mulai-horizon svg {
      transition: none;
    }
  }
</style>
