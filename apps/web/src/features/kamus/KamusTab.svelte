<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import { m } from '../../paraglide/messages.js'
  import { intlLocale } from '../../lib/i18n.ts'
  // Kamus komunitas: the words a community uses, from written sources and from its own conversations. Words found
  // in conversation become Periksa cards once Aksara suggests a meaning; members decide, and the entry follows the
  // card. Stewards turn machine reading on, pick the language and start each step by hand.
  import { licenceLabel } from '../knowledge/licence.ts'
  import { Search, BookOpen, ChevronDown, Volume2, Square, Mic, LockKeyhole } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Switch } from '$lib/components/ui/switch/index.js'
  import { request, type VoiceAttachment } from '../../lib/api'
  import type { VoiceDraft } from '../posts/voice'
  import KamusMine from './KamusMine.svelte'
  import KamusPrint from './KamusPrint.svelte'

  type Example = { postId: string; text: string }
  type Entry = { id: string; lemma: string; gloss: string; pos: string; context: string; source: string; licence: string; page: number | null; state: string; uses: number; speakers: number; examples: Example[]; claimId: string | null; variants?: { form: string; dialect: string }[]; dialect?: string; sensitive?: boolean }
  type Language = { id: string; name: string; sources: Record<string, { citation: string; licence: string; url: string | null }> }
  type View = { settings: { machineReading: boolean; language: string; languageName: string; languageSlug?: string; languageSource: '' | 'label' | 'operator'; seeded: boolean }; contexts: string[]; languages: Language[]; counts: Record<string, number>; entries: Entry[] }
  let { communityId, title = '', steward = false, operator = false, member = false, visibility = 'public', publication = 'local', initialQuery = '', onChanged }: { communityId: string; title?: string; steward?: boolean; operator?: boolean; member?: boolean; visibility?: string; publication?: string; initialQuery?: string; onChanged?: () => void } = $props()

  const normWord = (w: string) => w.toLowerCase().normalize('NFC').replace(/^[-']+|[-']+$/g, '')
  const readUrlQuery = () => (typeof location !== 'undefined' ? new URLSearchParams(location.search).get('q') ?? '' : '')
  const formatSec = (ms: number) => {
    const sec = Math.max(0, Math.round(ms / 1000))
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
  }

  // Kata saya (a member's own words), Cetak kamus and, for stewards, the suffix list and the export.
  let mode = $state<'kamus' | 'mine'>('kamus'),
    printing = $state(false),
    suffixes = $state<{ list: string[]; custom: boolean; learned: { suffix: string; checked: number }[] } | null>(null),
    suffixDraft = $state(''),
    suffixNote = $state('')
  const kamusBase = $derived('/v1/communities/' + encodeURIComponent(communityId) + '/kamus')
  async function loadSuffixes() { try { suffixes = await request(kamusBase + '/suffixes', undefined, undefined, true); suffixDraft = suffixes!.list.map((x) => '-' + x).join(' ') } catch { suffixes = null } }
  $effect(() => { if (steward && (settingsOpen || !total) && view?.settings.language && !suffixes) void loadSuffixes() })
  async function saveSuffixes(list: string[]) {
    suffixNote = ''
    try { suffixes = await request(kamusBase + '/suffixes', { suffixes: list }); suffixDraft = suffixes!.list.map((x) => '-' + x).join(' '); suffixNote = m.kamus_suffix_saved() } catch (e) { suffixNote = e instanceof Error ? e.message : m.kamus_suffix_failed() }
  }
  async function setSensitive(e: Entry, sensitive: boolean) {
    try { await request(kamusBase + '/' + encodeURIComponent(e.id) + '/sensitive', { sensitive }); e.sensitive = sensitive } catch (err) { error = err instanceof Error ? err.message : m.common_not_saved() }
  }

  const seedQuery = untrack(() => (initialQuery || readUrlQuery()).trim())
  let view = $state<View | null>(null),
    q = $state(seedQuery),
    stateFilter = $state(''),
    context = $state(''),
    busy = $state(''),
    note = $state(''),
    error = $state(''),
    failed = $state(false),
    openId = $state<string | null>(null),
    settingsOpen = $state(false),
    limit = $state(80),
    writingId = $state<string | null>(null),
    draft = $state({ gloss: '', context: 'Lainnya' }),
    writeError = $state(''),
    voicesByWord = $state<Record<string, VoiceAttachment[]>>({}),
    voiceStatus = $state<Record<string, 'loading' | 'loaded' | 'error'>>({}),
    playingClipId = $state<string | null>(null),
    recordingEntryId = $state<string | null>(null),
    voiceDraft = $state<VoiceDraft | null>(null),
    voiceBusy = $state(false),
    voiceNote = $state(''),
    voiceError = $state('')
  let timer: ReturnType<typeof setTimeout> | undefined
  let audioEl: HTMLAudioElement | null = null
  let loadGen = 0
  let pendingDeepWord = seedQuery ? normWord(seedQuery) : ''
  let lastDeepKey = untrack(() => communityId + ':' + seedQuery)

  onDestroy(() => {
    clearTimeout(timer)
    if (audioEl) { audioEl.pause(); audioEl = null }
    if (voiceDraft) URL.revokeObjectURL(voiceDraft.previewUrl)
  })

  const FILTERS: [string, string][] = [['', m.kamus_filter_all()], ['candidate', m.kamus_state_candidate()], ['proposed', m.kamus_state_proposed()], ['checked', m.kamus_state_checked()], ['seed', m.kamus_state_seed()]]
  const BADGE: Record<string, string> = { candidate: m.kamus_state_candidate(), proposed: m.kamus_state_proposed(), checked: m.kamus_state_checked(), rejected: m.kamus_state_rejected(), split: m.kamus_state_split() }
  const language = $derived(view?.languages.find((l) => l.id === view?.settings.language) ?? null)
  const fmt = (n: number) => n.toLocaleString(intlLocale())

  function sourceLabel(e: Entry) {
    if (e.source === 'room') return m.kamus_source_room()
    const key = e.source.replace(/^seed:/, '')
    const short = key === 'steltenpool1969' ? 'Steltenpool 1969' : key === 'tng' ? 'TransNewGuinea.org' : key === 'abvd' ? 'ABVD' : key === 'berry1987' ? 'Berry & Berry 1987' : key
    return e.page ? `${short}, hlm. ${e.page}` : short
  }

  async function loadVoices(lemma: string, force = false) {
    const key = normWord(lemma)
    if (!key) return
    if (!force && (voiceStatus[key] === 'loading' || voiceStatus[key] === 'loaded')) return
    voiceStatus[key] = 'loading'
    try {
      const r = await request<{ voices: VoiceAttachment[] }>(kamusBase + '/voice?w=' + encodeURIComponent(lemma), undefined, undefined, true)
      voicesByWord[key] = r.voices ?? []
      voiceStatus[key] = 'loaded'
    } catch {
      voiceStatus[key] = 'error'
    }
  }

  function stopPlayback() {
    if (audioEl) { audioEl.pause(); audioEl = null }
    playingClipId = null
  }

  function togglePlay(clip: VoiceAttachment) {
    if (playingClipId === clip.id && audioEl) {
      stopPlayback()
      return
    }
    stopPlayback()
    const a = new Audio(clip.url)
    audioEl = a
    playingClipId = clip.id
    a.onended = a.onerror = () => {
      if (playingClipId === clip.id) {
        playingClipId = null
        audioEl = null
      }
    }
    void a.play().catch(() => {
      if (playingClipId === clip.id) {
        playingClipId = null
        audioEl = null
      }
    })
  }

  function toggleEntry(e: Entry) {
    if (openId === e.id) {
      openId = null
      if (recordingEntryId === e.id) closeRecorder()
      return
    }
    openId = e.id
    voiceNote = ''
    voiceError = ''
    void loadVoices(e.lemma)
  }

  function closeRecorder() {
    if (voiceDraft) {
      URL.revokeObjectURL(voiceDraft.previewUrl)
      voiceDraft = null
    }
    recordingEntryId = null
    voiceError = ''
  }

  function toggleRecorder(e: Entry) {
    if (recordingEntryId === e.id) {
      closeRecorder()
      return
    }
    closeRecorder()
    recordingEntryId = e.id
    voiceNote = ''
  }

  async function saveVoice(e: Entry) {
    if (!voiceDraft || voiceBusy) return
    voiceBusy = true
    voiceError = ''
    voiceNote = ''
    try {
      if (visibility !== 'public' && voiceDraft.protocol === 'public') voiceDraft.protocol = 'community'
      const { uploadVoiceDraft } = await import('../posts/voice')
      const uploaded = await uploadVoiceDraft(communityId, voiceDraft)
      const attached = await request<VoiceAttachment>(kamusBase + '/voice', { word: e.lemma, clipId: uploaded.id })
      const key = normWord(e.lemma)
      voicesByWord[key] = [attached, ...(voicesByWord[key] ?? [])]
      voiceStatus[key] = 'loaded'
      closeRecorder()
      voiceNote = m.kamus_voice_saved()
    } catch (err) {
      voiceError = err instanceof Error ? err.message : m.kw_voice_failed()
    } finally {
      voiceBusy = false
    }
  }

  async function load() {
    const mine = ++loadGen
    const p = new URLSearchParams()
    if (q.trim()) p.set('q', q.trim())
    if (stateFilter) p.set('state', stateFilter)
    if (context) p.set('context', context)
    p.set('limit', String(limit))
    try {
      const res = await request<View>(`/v1/communities/${encodeURIComponent(communityId)}/kamus${p.size ? '?' + p : ''}`, undefined, undefined, true)
      if (mine !== loadGen) return
      const qNorm = normWord(q.trim())
      const entries = qNorm
        ? [...res.entries].sort((a, b) => {
            const na = normWord(a.lemma), nb = normWord(b.lemma)
            const ra = na === qNorm ? 0 : na.startsWith(qNorm) ? 1 : 2
            const rb = nb === qNorm ? 0 : nb.startsWith(qNorm) ? 1 : 2
            return ra - rb
          })
        : res.entries
      view = { ...res, entries }
      failed = false
      if (pendingDeepWord) {
        const target = pendingDeepWord
        pendingDeepWord = ''
        const match = entries.find((e) => normWord(e.lemma) === target)
        if (match) {
          openId = match.id
          void loadVoices(match.lemma)
          if (typeof requestAnimationFrame !== 'undefined') {
            requestAnimationFrame(() => document.getElementById('kamus-entry-' + match.id)?.scrollIntoView({ block: 'nearest' }))
          }
        }
      }
    } catch {
      if (mine === loadGen) failed = true
    }
  }

  $effect(() => {
    const deep = (initialQuery || readUrlQuery()).trim()
    const key = communityId + ':' + deep
    if (key === lastDeepKey) return
    lastDeepKey = key
    if (deep) {
      q = deep
      pendingDeepWord = normWord(deep)
      stateFilter = ''
      context = ''
      limit = 80
      void load()
    }
  })

  $effect(() => { void communityId; void stateFilter; void context; limit = 80; void load() })
  function typed() { pendingDeepWord = ''; clearTimeout(timer); timer = setTimeout(() => { limit = 80; void load() }, 250) }
  function more() { limit = Math.min(400, limit + 80); void load() }
  const meta = (e: Entry) => [e.pos, e.context, sourceLabel(e), e.uses ? m.kamus_uses({ uses: fmt(e.uses), speakers: fmt(e.speakers) }) : ''].filter(Boolean).join(' · ')

  async function act(step: 'settings' | 'seed' | 'scan' | 'describe', body: Record<string, unknown> = {}) {
    if (busy) return
    busy = step; note = ''; error = ''
    try {
      const r = await request<Record<string, number | boolean | string>>(`/v1/communities/${encodeURIComponent(communityId)}/kamus/${step}`, body)
      if (step === 'seed') note = r.added ? m.kamus_seeded({ count: fmt(Number(r.added)) }) : m.kamus_seed_none()
      if (step === 'scan') note = m.kamus_scanned({ posts: fmt(Number(r.posts)), candidates: fmt(Number(r.candidates)), matched: fmt(Number(r.matched)) })
      if (step === 'describe') note = Number(r.proposed) ? m.kamus_proposed({ count: String(r.proposed) }) : m.kamus_proposed_none()
      await load()
      if (step === 'describe' && Number(r.proposed)) onChanged?.()
    } catch (e) { error = e instanceof Error ? e.message : m.kamus_step_failed() } finally { busy = '' }
  }

  async function sendMeaning(e: Entry) {
    if (busy || !draft.gloss.trim()) return
    busy = 'meaning'; writeError = ''
    try {
      await request(`/v1/communities/${encodeURIComponent(communityId)}/kamus/${encodeURIComponent(e.id)}/meaning`, { gloss: draft.gloss, context: draft.context })
      writingId = null; draft = { gloss: '', context: 'Lainnya' }
      await load(); onChanged?.()
    } catch (err) { writeError = err instanceof Error ? err.message : m.kamus_meaning_failed() } finally { busy = '' }
  }
  const total = $derived(Object.values(view?.counts ?? {}).reduce((a, b) => a + b, 0))
</script>

<section class="kamus" aria-label={m.kamus_community()}>
  {#if failed && !view}
    <p class="kamus-empty">{m.kamus_load_failed()} <button class="kamus-link" type="button" onclick={load}>{m.common_retry()}</button></p>
  {:else if view}
    <header class="kamus-head">
      <div>
        <h2>{view.settings.languageName ? m.kamus_title_lang({ language: view.settings.languageName }) : m.kamus_title()}</h2>
        <p class="kamus-sum">
          {#if total}
            {m.kamus_summary({ seed: fmt(view.counts.seed ?? 0), candidate: fmt(view.counts.candidate ?? 0), proposed: fmt(view.counts.proposed ?? 0) })}
          {:else}
            {m.kamus_intro()}
          {/if}
        </p>
        {#if view.settings.languageName}<p class="kamus-home">{m.kamus_for_language({ language: view.settings.languageName })} {#if view.settings.languageSlug}{m.kamus_all_words_at()} <a href={'/wiki/' + view.settings.languageSlug + '?tab=kamus'}>{m.kamus_language_page({ language: view.settings.languageName })}</a>.{/if}</p>{/if}
      </div>
      {#if steward || operator}
        <Button variant="outline" size="sm" type="button" aria-expanded={settingsOpen} onclick={() => (settingsOpen = !settingsOpen)}>
          {m.kamus_settings()} <ChevronDown size={14} class={settingsOpen ? 'kamus-flip' : ''} />
        </Button>
      {/if}
    </header>

    {#if member}
      <div class="kamus-modes" role="tablist" aria-label={m.kamus_contents()}>
        <button type="button" role="tab" aria-selected={mode === 'kamus'} onclick={() => (mode = 'kamus')}>{m.kamus_community()}</button>
        <button type="button" role="tab" aria-selected={mode === 'mine'} onclick={() => (mode = 'mine')}>{m.kamus_mine()}</button>
      </div>
    {/if}
    {#if mode === 'mine' && member}<KamusMine {communityId} />{:else}
    {#if total}
      <div class="kamus-actions">
        <Button variant="outline" size="sm" type="button" onclick={() => (printing = true)}>{m.kamus_print()}</Button>
        {#if steward}<Button variant="outline" size="sm" href={kamusBase + '/export'} download>{m.kamus_csv()}</Button><Button variant="outline" size="sm" href={kamusBase + '/export?format=cldf'} download>{m.kamus_cldf()}</Button>{/if}
      </div>
    {/if}
    {#if (steward || operator) && (settingsOpen || !total)}
      <div class="kamus-panel">
        <label class="kamus-row">
          <span>
            <strong>{m.kamus_read_toggle()}</strong>
            <small>{m.kamus_read_hint()}</small>
          </span>
          <Switch checked={view.settings.machineReading} disabled={!!busy} onCheckedChange={(v) => act('settings', { machineReading: v })} />
        </label>
        {#if operator}
          <label class="kamus-row">
            <span><strong>{m.kamus_language()}</strong><small>{view.settings.languageSource === 'label' ? m.kamus_lang_from_label() : m.kamus_lang_operator_only()}</small></span>
            <select class="kamus-select" value={view.settings.languageSource === 'operator' ? view.settings.language : ''} disabled={!!busy} onchange={(e) => act('settings', { language: e.currentTarget.value })}>
              <option value="">{view.settings.languageSource === 'label' ? m.kamus_follow_label({ language: view.settings.languageName }) : m.kamus_no_language()}</option>
              {#each view.languages as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
            </select>
          </label>
        {:else}
          <p class="kamus-row"><span><strong>{m.kamus_language_name({ language: view.settings.languageName })}</strong><small>{view.settings.languageSource === 'label' ? m.kamus_lang_label() : m.kamus_lang_set()} {view.settings.seeded ? '' : m.kamus_no_seed()}</small></span></p>
        {/if}
        <div class="kamus-steps">
          <Button size="sm" variant="outline" type="button" disabled={!!busy || !view.settings.seeded} onclick={() => act('seed')}>{busy === 'seed' ? m.common_loading() : m.kamus_seed()}</Button>
          <Button size="sm" variant="outline" type="button" disabled={!!busy || !view.settings.machineReading} onclick={() => act('scan')}>{busy === 'scan' ? m.kamus_reading() : m.kamus_scan()}</Button>
          <Button size="sm" type="button" disabled={!!busy || !view.settings.machineReading || visibility !== 'public' || !view.counts.candidate} onclick={() => act('describe')}>{busy === 'describe' ? m.kamus_describing() : m.kamus_describe()}</Button>
        </div>
        {#if visibility !== 'public'}<p class="kamus-hint">{m.kamus_closed_no_model()}</p>
        {:else}<p class="kamus-hint">{m.kamus_describe_hint()}</p>{/if}
        {#if steward && suffixes}
          <form class="kamus-suffixes" onsubmit={(e) => { e.preventDefault(); void saveSuffixes(suffixDraft.split(/[\s,]+/).filter(Boolean)) }}>
            <label for="kamus-suffixes"><strong>{m.kamus_suffixes()}</strong><small>{m.kamus_suffixes_hint()}</small></label>
            <div><Input id="kamus-suffixes" bind:value={suffixDraft} autocomplete="off" /><Button size="sm" type="submit">{m.common_save()}</Button></div>
            {#if suffixes.learned.length}<p class="kamus-hint">{m.kamus_from_answers()} {#each suffixes.learned as l (l.suffix)}<button type="button" class="kamus-link" onclick={() => saveSuffixes([...suffixes!.list, l.suffix])}>{m.kamus_add_suffix({ suffix: l.suffix })}</button> {/each}</p>{/if}
            {#if suffixNote}<p class="kamus-note" role="status">{suffixNote}</p>{/if}
          </form>
        {/if}
        {#if note}<p class="kamus-note" role="status">{note}</p>{/if}
        {#if error}<p class="kamus-error" role="alert">{error}</p>{/if}
      </div>
    {/if}

    {#if total}
      <div class="kamus-tools">
        <label class="kamus-search">
          <Search size={15} aria-hidden="true" />
          <Input bind:value={q} oninput={typed} placeholder={m.kamus_search()} aria-label={m.kamus_search()} />
        </label>
        <div class="kamus-chips" role="group" aria-label={m.kamus_filter_state()}>
          {#each FILTERS as [v, label] (v)}<button type="button" class:on={stateFilter === v} aria-pressed={stateFilter === v} onclick={() => (stateFilter = v)}>{label}</button>{/each}
        </div>
        <div class="kamus-chips" role="group" aria-label={m.kamus_filter_context()}>
          <button type="button" class:on={context === ''} aria-pressed={context === ''} onclick={() => (context = '')}>{m.kamus_all_contexts()}</button>
          {#each view.contexts as c (c)}<button type="button" class:on={context === c} aria-pressed={context === c} onclick={() => (context = c)}>{c}</button>{/each}
        </div>
      </div>

      {#if view.entries.length}
        <ol class="kamus-list">
          {#each view.entries as e (e.id)}
            {@const key = normWord(e.lemma)}
            {@const clips = voicesByWord[key] ?? []}
            {@const vState = voiceStatus[key]}
            <li id={'kamus-entry-' + e.id}>
              <div class="kamus-entry">
                <div class="kamus-word">
                  <span class="kamus-lemma">{e.lemma}</span>
                  {#if BADGE[e.state]}<span class="kamus-state" data-state={e.state}>{BADGE[e.state]}</span>{/if}
                  {#if e.sensitive}<span class="kamus-state" data-state="sensitive">{m.kamus_sensitive()}</span>{/if}
                </div>
                <p class="kamus-gloss" class:clamp={openId !== e.id}>{#if e.gloss}{e.gloss}{:else}<span class="muted">{m.kamus_no_meaning()}</span>{/if}</p>
                <p class="kamus-meta">{meta(e)}{#if e.variants?.length} {m.kamus_variants()} {e.variants.map((v) => v.form + (v.dialect ? ' (' + v.dialect + ')' : '')).join(', ')}{/if}</p>
                <div class="kamus-entry-links">
                  <button class="kamus-voice-toggle" type="button" aria-expanded={openId === e.id} onclick={() => toggleEntry(e)}>
                    <Volume2 size={14} aria-hidden="true" />
                    {#if openId === e.id}
                      {m.common_close()}
                    {:else if e.examples.length}
                      {m.kamus_voice_examples({ count: e.examples.length })}
                    {:else}
                      {m.kamus_voice_open()}
                    {/if}
                  </button>
                  {#if steward}<button class="kamus-link" type="button" onclick={() => setSensitive(e, !e.sensitive)}>{e.sensitive ? m.kamus_make_public() : m.kamus_mark_sensitive()}</button>{/if}
                  {#if member && e.state === 'candidate' && writingId !== e.id}<button class="kamus-link" type="button" onclick={() => { writingId = e.id; draft = { gloss: '', context: 'Lainnya' }; writeError = '' }}>{m.kamus_write_meaning()}</button>{/if}
                </div>
                {#if writingId === e.id}
                  <form class="kamus-write" onsubmit={(ev) => { ev.preventDefault(); sendMeaning(e) }}>
                    <Input bind:value={draft.gloss} maxlength={160} placeholder={m.kamus_meaning_placeholder()} aria-label={m.kamus_meaning_of({ word: e.lemma })} />
                    <select class="kamus-select" bind:value={draft.context} aria-label={m.kamus_usage_context()}>{#each view.contexts as c (c)}<option value={c}>{c}</option>{/each}</select>
                    <Button size="sm" type="submit" disabled={!!busy || !draft.gloss.trim()}>{busy === 'meaning' ? m.kamus_sending() : m.kamus_send_check()}</Button>
                    <Button size="sm" variant="ghost" type="button" onclick={() => (writingId = null)}>{m.common_cancel()}</Button>
                    <p class="kamus-hint">{m.kamus_meaning_hint()}</p>
                    {#if writeError}<p class="kamus-error" role="alert">{writeError}</p>{/if}
                  </form>
                {/if}
                {#if openId === e.id}
                  <div class="kamus-detail">
                    <div class="kamus-voice-box">
                      {#if vState === 'loading'}
                        <p class="kamus-hint" role="status">{m.kamus_voice_loading()}</p>
                      {:else if vState === 'error'}
                        <p class="kamus-hint">{m.kamus_voice_failed()} <button class="kamus-link" type="button" onclick={() => void loadVoices(e.lemma, true)}>{m.common_retry()}</button></p>
                      {:else if clips.length}
                        <ul class="kamus-clips">
                          {#each clips as clip (clip.id)}
                            <li class="kamus-clip">
                              <button
                                type="button"
                                class="kamus-play-btn"
                                class:playing={playingClipId === clip.id}
                                aria-label={playingClipId === clip.id ? m.kamus_voice_stop({ word: e.lemma }) : m.kamus_voice_play({ word: e.lemma })}
                                onclick={() => togglePlay(clip)}
                              >
                                {#if playingClipId === clip.id}<Square size={13} aria-hidden="true" /><span>{m.lk_stop()}</span>{:else}<Volume2 size={14} aria-hidden="true" /><span>{m.lk_listen()}</span>{/if}
                              </button>
                              <span class="kamus-clip-meta">
                                {#if clip.speaker}<strong>{clip.speaker}</strong> · {/if}<span>{formatSec(clip.durationMs)}</span>
                                {#if clip.protocol === 'restricted'}<span class="kamus-clip-lock"><LockKeyhole size={11} aria-hidden="true" />{m.community_members_only()}</span>{/if}
                              </span>
                            </li>
                          {/each}
                        </ul>
                      {:else}
                        <p class="kamus-hint">{m.kamus_voice_empty()}</p>
                      {/if}
                      {#if member && publication === 'local'}
                        <div class="kamus-voice-actions">
                          <Button size="sm" variant="outline" type="button" aria-expanded={recordingEntryId === e.id} onclick={() => toggleRecorder(e)}>
                            <Mic size={14} aria-hidden="true" />{recordingEntryId === e.id ? m.common_cancel() : m.kamus_voice_record()}
                          </Button>
                        </div>
                        {#if recordingEntryId === e.id}
                          <div class="kamus-recorder">
                            {#await import('../posts/VoiceRecorder.svelte') then mod}
                              <mod.default bind:draft={voiceDraft} allowProtocol={visibility === 'public'} onError={(msg) => (voiceError = msg)} />
                            {/await}
                            {#if voiceDraft}
                              <div class="kamus-voice-actions">
                                <Button size="sm" type="button" disabled={voiceBusy} onclick={() => void saveVoice(e)}>
                                  {voiceBusy ? m.kw_uploading() : m.kw_save_voice()}
                                </Button>
                              </div>
                            {/if}
                          </div>
                        {/if}
                      {/if}
                      {#if voiceNote}<p class="kamus-note" role="status">{voiceNote}</p>{/if}
                      {#if voiceError}<p class="kamus-error" role="alert">{voiceError}</p>{/if}
                    </div>
                    {#if e.examples.length}<ul class="kamus-examples">{#each e.examples as x (x.postId)}<li>{x.text}</li>{/each}</ul>{/if}
                  </div>
                {/if}
              </div>
            </li>
          {/each}
        </ol>
        {#if view.entries.length >= limit && limit < 400}<Button variant="outline" size="sm" type="button" class="kamus-more" onclick={more}>{m.kamus_show_more()}</Button>
        {:else if view.entries.length >= 400}<p class="kamus-hint">{m.kamus_first_400()}</p>{/if}
      {:else}
        <p class="kamus-empty">{m.kamus_no_match()}</p>
      {/if}

      {#if language}
        <footer class="kamus-sources">
          <BookOpen size={14} aria-hidden="true" />
          <div>
            {#each Object.entries(language.sources) as [k, s] (k)}<p>{#if s.url}<a href={s.url} target="_blank" rel="noopener">{s.citation}</a>{:else}{s.citation}{/if} {m.kamus_licence({ licence: licenceLabel(s.licence) })}</p>{/each}
            {#if language.sources.steltenpool1969}<p>{m.kamus_steltenpool_note()}</p>
            {:else}<p>{m.kamus_seed_note()}</p>{/if}
            <p>{m.kamus_room_note()}</p>
          </div>
        </footer>
      {/if}
    {:else if !steward}
      <p class="kamus-empty">{m.kamus_not_started()}</p>
    {/if}
    {/if}
    {#if visibility !== 'public'}<p class="kamus-hint">{m.kamus_closed_note()}</p>{/if}
  {/if}
</section>
{#if printing}<KamusPrint {communityId} {title} onClose={() => (printing = false)} />{/if}

<style>
  .kamus-modes { display: flex; gap: 6px; }
  .kamus-modes button { min-height: 40px; padding: 0 16px; border: 1px solid var(--border); border-radius: var(--r-pill); background: transparent; color: var(--foreground); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
  .kamus-modes button[aria-selected='true'] { border-color: transparent; background: var(--foreground); color: var(--background); }
  .kamus-modes button:focus-visible { outline: 2px solid var(--ring, var(--brand)); outline-offset: 2px; }
  .kamus-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .kamus-suffixes { display: grid; gap: 8px; }
  .kamus-suffixes label { display: grid; gap: 3px; }
  .kamus-suffixes label small { color: var(--muted-foreground); font-size: 0.85rem; line-height: 1.45; }
  .kamus-suffixes div { display: flex; gap: 8px; }
  .kamus { display: grid; gap: 18px; padding: 12px 20px 28px; }
  @media (max-width: 560px) { .kamus { padding-inline: 16px; } }
  .kamus-home { margin: 6px 0 0; font-size: 14px; line-height: 1.5; color: var(--muted-foreground); }
  .kamus-home a { color: var(--foreground); text-decoration: underline; text-underline-offset: 3px; text-decoration-color: color-mix(in oklab, currentColor 35%, transparent); }
  .kamus-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
  .kamus-head h2 { margin: 0; font-family: var(--cx-serif); font-size: 1.45rem; font-weight: 600; letter-spacing: -0.01em; text-wrap: balance; }
  .kamus-sum { margin: 6px 0 0; color: var(--muted-foreground); font-size: 0.92rem; max-width: 62ch; font-variant-numeric: tabular-nums; }
  :global(.kamus-flip) { transform: rotate(180deg); transition: transform 160ms ease-out; }
  .kamus-panel { display: grid; gap: 14px; padding: 16px; border-radius: var(--r-card); background: color-mix(in oklab, var(--foreground) 4%, var(--background)); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--foreground) 9%, transparent); }
  .kamus-row { display: flex; align-items: center; justify-content: space-between; gap: 12px 16px; }
  .kamus-row span { display: grid; gap: 3px; min-width: 0; }
  .kamus-row strong { font-weight: 600; font-size: 0.95rem; }
  .kamus-row small { color: var(--muted-foreground); font-size: 0.82rem; max-width: 56ch; }
  .kamus-select { min-width: 9rem; height: 38px; padding: 0 12px; border-radius: var(--r-field); border: 1px solid var(--border); background: var(--background); color: var(--foreground); font: inherit; font-size: 0.9rem; }
  @media (max-width: 520px) {
    .kamus-row:has(.kamus-select) { flex-wrap: wrap; }
    .kamus-select { width: 100%; }
  }
  .kamus-steps { display: flex; flex-wrap: wrap; gap: 8px; }
  .kamus-hint { margin: 0; color: var(--muted-foreground); font-size: 0.82rem; max-width: 64ch; }
  .kamus-note { margin: 0; font-size: 0.88rem; }
  .kamus-error { margin: 0; font-size: 0.88rem; color: var(--destructive); }
  .kamus-write { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 6px; }
  .kamus-write :global(input) { flex: 1 1 16rem; max-width: 24rem; }
  .kamus-write .kamus-hint, .kamus-write .kamus-error { flex-basis: 100%; }
  .kamus-tools { display: grid; gap: 10px; }
  .kamus-search { position: relative; display: block; max-width: 28rem; }
  .kamus-search :global(svg) { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); color: var(--muted-foreground); pointer-events: none; }
  .kamus-search :global(input) { padding-left: 33px; }
  .kamus-chips { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
  .kamus-chips button { flex: none; height: 30px; padding: 0 12px; border-radius: var(--r-pill); border: 1px solid var(--border); background: transparent; color: var(--muted-foreground); font: inherit; font-size: 0.84rem; cursor: pointer; transition: background 140ms ease-out, color 140ms ease-out; }
  .kamus-chips button:hover { color: var(--foreground); background: color-mix(in oklab, var(--foreground) 5%, transparent); }
  .kamus-chips button.on { background: var(--foreground); border-color: var(--foreground); color: var(--background); }
  .kamus-chips button:focus-visible, .kamus-link:focus-visible, .kamus-voice-toggle:focus-visible, .kamus-play-btn:focus-visible { outline: 2px solid var(--ring, var(--brand)); outline-offset: 2px; }
  .kamus-list { list-style: none; margin: 0; padding: 0; }
  .kamus-list > li { padding: 14px 0; border-top: 1px solid color-mix(in oklab, var(--foreground) 9%, transparent); }
  .kamus-list > li:last-child { border-bottom: 1px solid color-mix(in oklab, var(--foreground) 9%, transparent); }
  .kamus-entry { display: grid; gap: 4px; }
  .kamus-word { display: flex; align-items: baseline; flex-wrap: wrap; gap: 10px; }
  .kamus-lemma { font-family: var(--cx-serif); font-size: 1.22rem; font-weight: 600; letter-spacing: -0.005em; }
  .kamus-state { font-size: 0.74rem; padding: 2px 8px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--foreground) 7%, transparent); color: var(--muted-foreground); }
  .kamus-state[data-state='checked'] { background: color-mix(in oklab, #2f7d4f 16%, transparent); color: color-mix(in oklab, #2f7d4f 80%, var(--foreground)); }
  .kamus-state[data-state='proposed'] { background: color-mix(in oklab, #1f4e8c 14%, transparent); color: color-mix(in oklab, #1f4e8c 80%, var(--foreground)); }
  .kamus-state[data-state='rejected'] { text-decoration: line-through; }
  .kamus-state[data-state='sensitive'] { background: color-mix(in oklab, #b32228 13%, transparent); color: color-mix(in oklab, #b32228 80%, var(--foreground)); }
  .kamus-gloss { margin: 0; font-size: 0.98rem; max-width: 68ch; }
  .kamus-gloss.clamp { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; overflow: hidden; }
  :global(.kamus-more) { justify-self: start; }
  .kamus-gloss .muted { color: var(--muted-foreground); font-style: italic; }
  .kamus-meta { margin: 0; color: var(--muted-foreground); font-size: 0.82rem; font-variant-numeric: tabular-nums; }
  .kamus-entry-links { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; margin-top: 4px; }
  .kamus-voice-toggle { display: inline-flex; align-items: center; gap: 5px; min-height: 32px; padding: 0 11px; border: 1px solid var(--border); border-radius: var(--r-pill); background: transparent; color: var(--foreground); font: inherit; font-size: 0.82rem; font-weight: 550; cursor: pointer; transition: background 140ms ease-out; }
  .kamus-voice-toggle:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .kamus-voice-toggle[aria-expanded='true'] { background: color-mix(in oklab, var(--foreground) 7%, transparent); }
  .kamus-link { justify-self: start; padding: 0; border: 0; background: none; color: var(--foreground); font: inherit; font-size: 0.84rem; text-decoration: underline; text-underline-offset: 3px; text-decoration-color: color-mix(in oklab, var(--foreground) 35%, transparent); cursor: pointer; }
  .kamus-detail { display: grid; gap: 10px; margin-top: 8px; padding: 12px; border: 1px solid color-mix(in oklab, var(--foreground) 9%, transparent); border-radius: var(--r-card); background: color-mix(in oklab, var(--foreground) 3%, transparent); }
  .kamus-voice-box { display: grid; gap: 8px; }
  .kamus-clips { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
  .kamus-clip { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; }
  .kamus-play-btn { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 13px; border: 1px solid var(--border); border-radius: var(--r-pill); background: var(--background); color: var(--foreground); font: inherit; font-size: 0.84rem; font-weight: 600; cursor: pointer; transition: background 140ms ease-out; }
  .kamus-play-btn:hover { background: color-mix(in oklab, var(--foreground) 4%, var(--background)); }
  .kamus-play-btn.playing { background: var(--brand); border-color: transparent; color: var(--brand-foreground, #fff); }
  .kamus-clip-meta { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 0.82rem; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
  .kamus-clip-meta strong { color: var(--foreground); font-weight: 600; }
  .kamus-clip-lock { display: inline-flex; align-items: center; gap: 3px; color: var(--brand); font-weight: 600; }
  .kamus-voice-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .kamus-recorder { display: grid; gap: 8px; }
  .kamus-examples { margin: 2px 0 0; padding: 0 0 0 14px; display: grid; gap: 6px; border-left: 1px solid var(--border); list-style: none; }
  .kamus-examples li { font-size: 0.9rem; color: color-mix(in oklab, var(--foreground) 85%, var(--muted-foreground)); max-width: 66ch; }
  .kamus-empty { color: var(--muted-foreground); font-size: 0.92rem; }
  .kamus-sources { display: flex; gap: 10px; color: var(--muted-foreground); font-size: 0.8rem; }
  .kamus-sources :global(svg) { flex: none; margin-top: 3px; }
  .kamus-sources p { margin: 0 0 6px; max-width: 72ch; }
  .kamus-sources a { color: inherit; text-underline-offset: 3px; }
  @media (max-width: 560px) { .kamus-row { align-items: flex-start; } .kamus-head h2 { font-size: 1.3rem; } }
</style>
