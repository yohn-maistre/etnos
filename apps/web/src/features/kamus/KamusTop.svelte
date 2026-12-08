<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  // The top of a community page with a Kamus, for its members: the notice card once ten or more questions are open,
  // Kata hari ini (a concept of the Leipzig-Jakarta list asked in Indonesian), a picture question from the Penampil,
  // and the Mode belajar switch. It also carries the community's other Periksa claims, so the page has one notice. Every answer becomes a Periksa claim; nothing is published from one answer.
  import { onMount } from 'svelte'
  import { ListChecks, Send } from '@lucide/svelte'
  import { Switch } from '$lib/components/ui/switch/index.js'
  import { request } from '../../lib/api'
  import { kamus, setLearn, refreshAnnotations } from './kamus-posts.svelte.ts'
  import PeriksaDeck from '../knowledge/PeriksaDeck.svelte'

  type Answer = { claimId: string; form: string; state: string; yes: number; mine: string | null; proposedByMe: boolean }
  type Today = {
    language: string; publicNames: boolean
    concept: { n: number; prompt: string; english: string; source: string; answers: Answer[] } | null
    picture: { slug: string; title: string; scientific: string | null; thumb: string; entry: string; kind: string; answers: Answer[] } | null
  }
  let { communityId }: { communityId: string } = $props()
  let notice = $state<{ open: number; week: number; quorum: number } | null>(null),
    today = $state<Today | null>(null),
    deck = $state<PeriksaDeck | null>(null),
    checks = $state<PeriksaDeck | null>(null),
    waiting = $state(0),
    word = $state(''),
    name = $state(''),
    busy = $state(''),
    status = $state('')
  const base = $derived('/v1/communities/' + encodeURIComponent(communityId) + '/kamus')

  async function load() {
    request<{ open: number; week: number; quorum: number }>(base + '/questions', undefined, undefined, true).then((r) => (notice = r)).catch(() => (notice = null))
    request<Today>(base + '/today', undefined, undefined, true).then((r) => (today = r)).catch(() => (today = null))
  }
  onMount(load)
  async function answerToday(body: Record<string, unknown>, label: string) {
    if (busy) return
    busy = label; status = ''
    try {
      today = await request<Today>(base + '/today', body)
      status = m.kt_recorded({ count: notice?.quorum ?? 2 })
      if (label === 'concept') word = ''
      if (label === 'picture') name = ''
    } catch (e) { status = e instanceof Error ? e.message : m.kt_answer_failed() } finally { busy = '' }
  }
  const agreed = (a: Answer) => a.mine === 'yes' || a.proposedByMe
  const words = $derived(!!notice && notice.open >= 10)
</script>

{#snippet answers(list: Answer[], send: (form: string) => void)}
  {#if list.length}<ul class="kt-answers" aria-label={m.kt_answers()}>
      {#each list as a (a.claimId)}<li>
          <span class="kt-answer-word">{a.form}</span>
          <span class="kt-answer-n">{a.state === 'checked' ? m.kamus_state_checked() : a.yes ? m.kt_agree_count({ count: a.yes }) : m.kt_just_proposed()}</span>
          {#if a.state !== 'checked'}{#if agreed(a)}<span class="kt-mine">{m.kt_your_answer()}</span>{:else}<button type="button" disabled={!!busy} onclick={() => send(a.form)}>{m.kt_agree()}</button>{/if}{/if}
        </li>{/each}
    </ul>{/if}
{/snippet}

<section class="kamus-top" aria-label={m.kamus_community()}>
  <!-- One notice for both queues: the Kamus questions (from ten) and the other Periksa claims. One button opens the
       Kamus deck first, and its last card offers the other claims. -->
  {#if words || waiting}
    <div class="kt-notice">
      <ListChecks size={20} aria-hidden="true" />
      <p>
        {#if words}{#if notice?.week}<strong>{m.kt_week_words({ count: notice.week })}</strong> {m.kt_this_week()}{:else}<strong>{m.kt_open_words({ count: notice?.open ?? 0 })}</strong> {m.kt_awaiting_answers()}{/if}{#if waiting}{m.kt_and()} <strong>{m.kt_other_items({ count: waiting })}</strong> {m.kt_awaiting_check()}{/if}{m.kt_help_check()}
        {:else}<strong>{m.kt_items({ count: waiting })}</strong> {m.kt_awaiting_members()}{/if}
      </p>
      <button type="button" onclick={() => (words ? deck?.begin() : checks?.begin())}>{m.kt_check()}</button>
    </div>
  {/if}

  {#if today && (today.concept || today.picture)}
    <div class="kt-row">
      {#if today.concept}{@const c = today.concept}
        <article class="kt-card" aria-labelledby="kt-today">
          <h3 id="kt-today">{m.kt_word_today()}</h3>
          <p class="kt-ask">{m.kt_ask_word({ language: today.language || m.kt_local() })} <strong>{c.prompt}</strong>?</p>
          {@render answers(c.answers, (form) => answerToday({ concept: c.n, text: form }, 'concept'))}
          <form class="kt-form" onsubmit={(e) => { e.preventDefault(); if (word.trim()) void answerToday({ concept: c.n, text: word }, 'concept') }}>
            <label class="sr-only" for="kt-word">{m.kt_word_label({ language: today.language, prompt: c.prompt })}</label>
            <input id="kt-word" bind:value={word} maxlength="40" autocomplete="off" placeholder={m.kt_write_word()} />
            <button type="submit" aria-label={m.common_send()} disabled={!!busy || !word.trim()}><Send size={17} aria-hidden="true" /></button>
          </form>
          <p class="kt-source">{m.kt_concepts_source()}</p>
        </article>
      {/if}
      {#if today.picture}{@const p = today.picture}
        <article class="kt-card kt-pic" aria-labelledby="kt-pic">
          <a class="kt-photo" href={'/wiki/' + encodeURIComponent(p.entry)}><img src={p.thumb} alt={p.title} loading="lazy" width="96" height="96" /></a>
          <div class="kt-pic-body">
            <h3 id="kt-pic">{m.kt_ask_name({ kind: p.kind, language: today.language || m.kt_local_language() })}</h3>
            <p class="kt-sub">{p.title}{#if p.scientific}, <i>{p.scientific}</i>{/if}</p>
          </div>
          {@render answers(p.answers, (form) => answerToday({ species: p.slug, text: form }, 'picture'))}
          <form class="kt-form" onsubmit={(e) => { e.preventDefault(); if (name.trim()) void answerToday({ species: p.slug, text: name }, 'picture') }}>
            <label class="sr-only" for="kt-name">{m.kt_name_label({ title: p.title, language: today.language })}</label>
            <input id="kt-name" bind:value={name} maxlength="40" autocomplete="off" placeholder={m.kt_write_name()} />
            <button type="submit" aria-label={m.common_send()} disabled={!!busy || !name.trim()}><Send size={17} aria-hidden="true" /></button>
          </form>
          <p class="kt-source">{today.publicNames ? m.kt_public_names() : m.kt_closed_names()}</p>
        </article>
      {/if}
    </div>
  {/if}
  {#if status}<p class="kt-status" role="status">{status}</p>{/if}

  <div class="kt-learn">
    <label class="kt-switch"><Switch checked={kamus.learn} onCheckedChange={(v) => setLearn(v)} /><span><strong>{m.kt_learn()}</strong><small>{m.kt_learn_hint()}</small></span></label>
    {#if kamus.learn}<ul class="kt-legend" aria-label={m.kt_legend()}>
        <li data-c="benda"><span>b</span>{m.kt_noun()}</li><li data-c="kerja"><span>k</span>{m.kt_verb()}</li><li data-c="sifat"><span>s</span>{m.kt_adjective()}</li><li data-c="lainnya"><span>l</span>{m.kt_other()}</li>
      </ul>{/if}
  </div>
</section>

<PeriksaDeck bind:this={deck} {communityId} source="kamus" strip={false} then={waiting ? { label: m.kt_continue_check({ count: waiting }), run: () => checks?.begin() } : null} onChanged={() => { refreshAnnotations(); void load() }} />
<PeriksaDeck bind:this={checks} {communityId} strip={false} onQueue={(n) => (waiting = n)} />

<style>
  .kamus-top { display: grid; gap: 12px; margin: 0 0 14px; padding: 0 var(--gutter, 24px); --kc-benda: #067132; --kc-kerja: #305eb7; --kc-sifat: #b54d98; --kc-lainnya: #857d0b; }
  :global(.dark) .kamus-top { --kc-benda: #1d7d3e; --kc-kerja: #4777d2; --kc-sifat: #c664a8; --kc-lainnya: #918112; }
  .kt-notice { display: flex; align-items: center; gap: 12px; padding: 14px 14px 14px 16px; border-radius: var(--r-card); background: var(--brand); color: var(--brand-foreground, #fff); }
  .kt-notice p { flex: 1; margin: 0; font-size: 15px; line-height: 1.4; }
  .kt-notice strong { font-weight: 800; }
  .kt-notice button { min-height: 44px; padding: 0 20px; border: 0; border-radius: var(--r-pill); background: var(--brand-foreground, #fff); color: var(--brand); font: inherit; font-size: 14.5px; font-weight: 700; cursor: pointer; }
  .kt-notice button:focus-visible { outline: 2px solid var(--brand-foreground, #fff); outline-offset: 2px; }
  .kt-row { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 10px; }
  @media (max-width: 639px) {
    .kamus-top { padding: 0 16px; }
    .kt-row { grid-auto-columns: 86%; overflow-x: auto; scroll-snap-type: x mandatory; scroll-padding-inline: 16px; margin: 0 -16px; padding: 0 16px 4px; scrollbar-width: none; }
    .kt-row > * { scroll-snap-align: start; }
  }
  .kt-card { display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; align-content: start; gap: 10px; padding: 14px; border: 1px solid var(--border); border-radius: var(--r-card); background: color-mix(in oklab, var(--foreground) 2.5%, transparent); }
  .kt-card h3 { margin: 0; font-size: 13.5px; font-weight: 650; color: var(--muted-foreground); }
  .kt-pic h3 { font-size: 16px; font-weight: 700; color: var(--foreground); line-height: 1.3; }
  .kt-ask { margin: 0; font-size: 19px; line-height: 1.3; font-weight: 500; }
  .kt-ask strong { font-weight: 800; }
  .kt-pic { grid-template-columns: 72px minmax(0, 1fr); }
  .kt-pic > :not(.kt-photo):not(.kt-pic-body) { grid-column: 1 / -1; }
  .kt-photo img { display: block; width: 72px; height: 72px; object-fit: cover; border-radius: 14px; box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--foreground) 8%, transparent); }
  .kt-pic-body { display: grid; align-content: center; gap: 4px; }
  .kt-sub { margin: 0; font-size: 13.5px; color: var(--muted-foreground); }
  .kt-form { display: flex; gap: 6px; }
  .kt-form input { flex: 1; min-width: 0; min-height: 44px; padding: 0 12px; border: 1px solid var(--border); border-radius: var(--r-field); background: var(--background); color: var(--foreground); font: inherit; font-size: 16px; }
  .kt-form button { display: inline-grid; place-items: center; width: 44px; height: 44px; border: 0; border-radius: var(--r-pill); background: var(--foreground); color: var(--background); cursor: pointer; }
  .kt-form button:disabled { opacity: 0.4; cursor: default; }
  .kt-form input:focus-visible, .kt-form button:focus-visible, .kt-answers button:focus-visible { outline: 2px solid var(--ring, var(--brand)); outline-offset: 2px; }
  .kt-answers { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
  .kt-answers li { display: flex; align-items: center; gap: 8px; min-height: 40px; font-size: 14.5px; }
  .kt-answer-word { font-weight: 700; }
  .kt-answer-n, .kt-mine { color: var(--muted-foreground); font-size: 13px; font-variant-numeric: tabular-nums; }
  .kt-answers button, .kt-mine { margin-left: auto; }
  .kt-answers button { min-height: 36px; padding: 0 14px; border: 1px solid var(--border); border-radius: 999px; background: var(--background); color: var(--foreground); font: inherit; font-size: 13.5px; font-weight: 600; cursor: pointer; }
  @media (pointer: coarse) { .kt-answers button { min-height: 44px; } }
  .kt-source { margin: 0; font-size: 12.5px; line-height: 1.4; color: var(--muted-foreground); }
  .kt-status { margin: 0; font-size: 14px; }
  .kt-learn { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; }
  .kt-switch { display: flex; align-items: center; gap: 10px; cursor: pointer; }
  .kt-switch span { display: grid; }
  .kt-switch strong { font-size: 14.5px; }
  .kt-switch small { font-size: 13px; color: var(--muted-foreground); }
  .kt-legend { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
  .kt-legend li { --kc: var(--muted-foreground); display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px 3px 5px; border-radius: 999px; background: color-mix(in oklab, var(--kc) 15%, transparent); font-size: 13px; font-weight: 600; }
  .kt-legend li span { display: inline-grid; place-items: center; width: 18px; height: 18px; border-radius: 999px; background: color-mix(in oklab, var(--kc) 75%, var(--foreground)); color: var(--background); font-size: 11px; font-weight: 800; }
  .kt-legend li[data-c='benda'] { --kc: var(--kc-benda); }
  .kt-legend li[data-c='kerja'] { --kc: var(--kc-kerja); }
  .kt-legend li[data-c='sifat'] { --kc: var(--kc-sifat); }
  .kt-legend li[data-c='lainnya'] { --kc: var(--kc-lainnya); }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
