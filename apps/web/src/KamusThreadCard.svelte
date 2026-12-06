<script lang="ts">
  // The Kamus card under one post of a thread (src/kamus-card.ts). It swipes through the words that a written
  // source holds and asks whether the source's meaning is still used: Ya, Bukan (with today's meaning written here)
  // or Tidak tahu. Answers go to the community's Periksa; the node writes Aksara's lines, no model is involved.
  import emblaCarouselSvelte from 'embla-carousel-svelte'
  import type { EmblaCarouselType } from 'embla-carousel'
  import { Sparkle, ChevronLeft, ChevronRight, LoaderCircle, Check } from '@lucide/svelte'
  import { Badge } from '$lib/components/ui/badge/index.js'
  import { Button } from '$lib/components/ui/button/index.js'
  import { request, type KamusCardWord } from './api'

  let { communityId, postId, text, words, lines }: {
    communityId: string
    postId: string
    text: string
    words: KamusCardWord[]
    lines: { yes: string; sent: string; skip: string }
  } = $props()

  type Done = 'yes' | 'sent' | 'skip'
  let done = $state<Record<string, Done>>({}),
    writing = $state(''),
    meaning = $state(''),
    busy = $state(''),
    error = $state(''),
    rail = $state<EmblaCarouselType | null>(null),
    at = $state(0)

  const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  function onRail(event: CustomEvent<EmblaCarouselType>) {
    const e = event.detail
    rail = e
    const sync = () => { at = e.selectedScrollSnap() }
    sync()
    e.on('select', sync).on('reInit', sync)
  }
  function go(i: number) {
    rail?.scrollTo(i, reduced())
  }
  // A swipe never starts on a field or a button, so typing and tapping stay steady.
  const watchDrag = (_: EmblaCarouselType, evt: MouseEvent | TouchEvent) => !(evt.target as Element | null)?.closest('input,textarea,button,a')

  async function send(w: KamusCardWord, answer: 'yes' | 'no' | 'skip') {
    if (busy) return
    const note = answer === 'no' ? meaning.trim() : ''
    if (answer === 'no' && !note) return
    busy = w.key
    error = ''
    try {
      await request(`/v1/communities/${communityId}/kamus/card`, { key: w.key, answer, text: note || undefined, postId })
      done = { ...done, [w.key]: answer === 'yes' ? 'yes' : answer === 'no' ? 'sent' : 'skip' }
      writing = ''
      meaning = ''
      const next = words.findIndex((x, i) => i > at && !done[x.key])
      if (answer !== 'no' && next >= 0) setTimeout(() => go(next), reduced() ? 0 : 450)
    } catch (e) {
      error = e instanceof Error ? e.message : 'Jawaban belum terkirim. Coba lagi.'
    } finally {
      busy = ''
    }
  }
  function openWriting(w: KamusCardWord) {
    writing = w.key
    meaning = ''
    error = ''
  }
  function focusOnMount(node: HTMLInputElement) {
    node.focus({ preventScroll: true })
  }
  const cite = (w: KamusCardWord) => w.citation + (w.page ? ', hlm. ' + w.page : '')
</script>

<article class="kamus-thread-card" aria-label="Kamus dari Aksara">
  <header class="ktc-head">
    <span class="ktc-mark" aria-hidden="true"><Sparkle size={15} /></span>
    <strong>Aksara</strong>
    <Badge variant="secondary" class="post-agent-badge">AI</Badge>
    {#if words.length > 1}
      <div class="ktc-nav">
        <span class="ktc-count" aria-live="polite">{at + 1} / {words.length}</span>
        <button type="button" aria-label="Kata sebelumnya" disabled={at === 0} onclick={() => go(at - 1)}><ChevronLeft size={17} /></button>
        <button type="button" aria-label="Kata berikutnya" disabled={at === words.length - 1} onclick={() => go(at + 1)}><ChevronRight size={17} /></button>
      </div>
    {/if}
  </header>
  <p class="ktc-text">{text}</p>

  <div class="ktc-rail" use:emblaCarouselSvelte={{ options: { align: 'start', containScroll: 'trimSnaps', watchDrag, duration: 22 }, plugins: [] }} onemblaInit={onRail}>
    <ul class="ktc-slides">
      {#each words as w, i (w.key)}
        <li class="ktc-slide" aria-roledescription="kata" aria-label={`${i + 1} dari ${words.length}: ${w.lemma}`} inert={i !== at ? true : undefined}><div class="ktc-word">
          <p class="ktc-lemma">{w.lemma}{#if w.form.toLowerCase() !== w.lemma.toLowerCase()}<span class="ktc-form">ditulis “{w.form}”</span>{/if}</p>
          <p class="ktc-gloss">“{w.gloss}”</p>
          <p class="ktc-source">{cite(w)}{#if w.licence}{' · ' + w.licence}{/if}{#if w.nonCommercial}{' · tidak untuk penggunaan komersial'}{/if}</p>

          {#if done[w.key]}
            <p class="ktc-done" role="status"><Check size={16} />{done[w.key] === 'yes' ? lines.yes : done[w.key] === 'sent' ? lines.sent : lines.skip}</p>
          {:else if writing === w.key}
            <form class="ktc-write" onsubmit={(e) => { e.preventDefault(); void send(w, 'no') }}>
              <label class="sr-only" for={'ktc-' + postId + '-' + i}>Arti yang dipakai sekarang untuk {w.lemma}</label>
              <input id={'ktc-' + postId + '-' + i} class="ktc-input" bind:value={meaning} maxlength={160} placeholder="Tulis arti yang dipakai sekarang" autocomplete="off" use:focusOnMount />
              <div class="ktc-write-actions">
                <Button type="submit" size="sm" disabled={!meaning.trim() || busy === w.key}>{#if busy === w.key}<LoaderCircle size={15} class="animate-spin" />{/if}Kirim</Button>
                <Button type="button" variant="ghost" size="sm" disabled={busy === w.key} onclick={() => (writing = '')}>Batal</Button>
              </div>
            </form>
          {:else}
            <div class="ktc-answers" role="group" aria-label={`Arti ${w.lemma} masih dipakai?`}>
              <button type="button" class="ktc-pill yes" disabled={!!busy} onclick={() => send(w, 'yes')}>{#if busy === w.key}<LoaderCircle size={15} class="animate-spin" />{/if}Ya</button>
              <button type="button" class="ktc-pill" disabled={!!busy} onclick={() => openWriting(w)}>Bukan</button>
              <button type="button" class="ktc-pill ghost" disabled={!!busy} onclick={() => send(w, 'skip')}>Tidak tahu</button>
            </div>
          {/if}
        </div></li>
      {/each}
    </ul>
  </div>
  {#if error}<p class="ktc-error" role="alert">{error}</p>{/if}
</article>

<style>
  .kamus-thread-card { display: grid; gap: 10px; margin: 4px 16px 14px; padding: 14px 16px 16px; border: 1px solid var(--border); border-radius: 16px; background: var(--card, var(--background)); min-width: 0; }
  @media (min-width: 768px) { .kamus-thread-card { margin-inline: 24px; } }
  .ktc-head { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 14.5px; }
  .ktc-head strong { font-weight: 700; }
  .ktc-mark { display: inline-grid; place-items: center; width: 28px; height: 28px; border-radius: 999px; background: var(--secondary); color: var(--foreground); flex: none; }
  .ktc-nav { display: flex; align-items: center; gap: 2px; margin-left: auto; }
  .ktc-count { margin-right: 6px; font-size: 13.5px; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
  .ktc-nav button { display: inline-grid; place-items: center; width: 36px; height: 36px; border: 0; border-radius: 999px; background: none; color: var(--foreground); cursor: pointer; }
  .ktc-nav button:hover:not(:disabled) { background: color-mix(in oklab, var(--foreground) 6%, transparent); }
  .ktc-nav button:disabled { color: color-mix(in oklab, var(--foreground) 28%, transparent); cursor: default; }
  .ktc-text { margin: 0; font-size: 15px; line-height: 1.55; text-wrap: pretty; }
  .ktc-rail { overflow: hidden; }
  .ktc-slides { display: flex; align-items: flex-start; margin: 0 0 0 -12px; padding: 0; list-style: none; touch-action: pan-y pinch-zoom; }
  .ktc-slide { flex: 0 0 100%; min-width: 0; padding-left: 12px; }
  .ktc-word { display: grid; align-content: start; gap: 4px; padding: 12px 14px 14px; border-radius: 14px; background: color-mix(in oklab, var(--foreground) 3.5%, transparent); }
  .ktc-lemma { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; margin: 0; font-size: 22px; font-weight: 800; line-height: 1.15; letter-spacing: -0.015em; overflow-wrap: anywhere; }
  .ktc-form { font-size: 13.5px; font-weight: 400; letter-spacing: 0; color: var(--muted-foreground); }
  .ktc-gloss { margin: 2px 0 0; font-size: 16px; font-weight: 650; line-height: 1.35; overflow-wrap: anywhere; }
  .ktc-source { margin: 0; font-size: 12.5px; line-height: 1.4; color: var(--muted-foreground); }
  .ktc-answers { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .ktc-pill { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 16px; border: 1px solid var(--border); border-radius: 999px; background: var(--background); color: var(--foreground); font: inherit; font-size: 14px; font-weight: 550; cursor: pointer; }
  .ktc-pill:hover:not(:disabled) { background: color-mix(in oklab, var(--foreground) 4%, var(--background)); }
  .ktc-pill.yes { background: var(--foreground); border-color: var(--foreground); color: var(--background); min-width: 64px; justify-content: center; }
  .ktc-pill.yes:hover:not(:disabled) { background: color-mix(in oklab, var(--foreground) 88%, var(--background)); }
  .ktc-pill.ghost { border-color: transparent; background: none; color: var(--muted-foreground); }
  .ktc-pill.ghost:hover:not(:disabled) { color: var(--foreground); background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .ktc-pill:disabled { opacity: 0.6; cursor: default; }
  .ktc-pill:focus-visible, .ktc-nav button:focus-visible, .ktc-input:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
  .ktc-write { display: grid; gap: 8px; margin-top: 10px; }
  .ktc-input { width: 100%; min-height: 44px; padding: 0 14px; border: 1px solid var(--border); border-radius: 12px; background: var(--background); color: var(--foreground); font: inherit; font-size: 15px; }
  .ktc-input::placeholder { color: var(--muted-foreground); }
  .ktc-write-actions { display: flex; gap: 6px; }
  .ktc-done { display: flex; align-items: flex-start; gap: 8px; margin: 10px 0 0; font-size: 14.5px; line-height: 1.4; }
  .ktc-done :global(svg) { flex: none; margin-top: 1px; color: var(--brand); }
  .ktc-error { margin: 0; font-size: 13.5px; color: var(--destructive); }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
</style>
