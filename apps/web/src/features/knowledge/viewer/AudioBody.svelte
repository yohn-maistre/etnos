<script lang="ts">
  import { m } from '../../../paraglide/messages.js'
  // A sound recording: one Grafit waveform player with play/pause, mute/unmute,
  // pointer and keyboard seek, and transcript shown only when present.
  import { onMount } from 'svelte'
  import { Pause, Play, Volume2, VolumeX } from '@lucide/svelte'
  import type { ViewerObject } from './viewer-data.ts'

  let { object }: { object: ViewerObject } = $props()
  const spec = $derived(object.audio!)
  let audio = $state<HTMLAudioElement>(),
    canvas = $state<HTMLCanvasElement>()
  let peaks = $state<number[]>([]),
    playing = $state(false),
    muted = $state(false),
    now = $state(0),
    duration = $state(0)
  let raf = 0

  const totalDuration = $derived(duration || spec.seconds || 0)

  onMount(() => {
    let dead = false
    void (async () => {
      try {
        const buf = await (await fetch(spec.src)).arrayBuffer()
        const ctx = new AudioContext(),
          data = await ctx.decodeAudioData(buf)
        void ctx.close()
        const ch = data.getChannelData(0),
          n = 160,
          step = Math.floor(ch.length / n),
          out: number[] = []
        for (let i = 0; i < n; i++) {
          let peak = 0
          for (let j = i * step; j < (i + 1) * step; j += 16) peak = Math.max(peak, Math.abs(ch[j]))
          out.push(peak)
        }
        const top = Math.max(0.01, ...out)
        if (!dead) peaks = out.map((v) => v / top)
      } catch { /* The player still works without the waveform. */ }
    })()
    return () => {
      dead = true
      cancelAnimationFrame(raf)
    }
  })

  function draw() {
    if (!canvas || !peaks.length) return
    const r = canvas.getBoundingClientRect(),
      dpr = Math.min(2, devicePixelRatio || 1)
    canvas.width = r.width * dpr
    canvas.height = r.height * dpr
    const c = canvas.getContext('2d')!,
      fg = getComputedStyle(canvas).getPropertyValue('--foreground').trim(),
      w = r.width / peaks.length
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    c.clearRect(0, 0, r.width, r.height)
    const done = totalDuration ? now / totalDuration : 0
    peaks.forEach((p, i) => {
      const h = Math.max(2, p * (r.height - 8))
      c.globalAlpha = i / peaks.length <= done ? 0.9 : 0.25
      c.fillStyle = fg
      c.fillRect(i * w + w * 0.2, (r.height - h) / 2, Math.max(1, w * 0.6), h)
    })
  }
  $effect(() => {
    void [peaks, now, totalDuration]
    draw()
  })
  function tick() {
    if (audio) now = audio.currentTime
    if (playing) raf = requestAnimationFrame(tick)
  }
  function toggle() {
    if (!audio) return
    if (audio.paused) void audio.play()
    else audio.pause()
  }
  function toggleMute() {
    if (!audio) return
    muted = !muted
    audio.muted = muted
  }
  function jumpTo(seconds: number) {
    if (!audio || !totalDuration) return
    const clamped = Math.max(0, Math.min(totalDuration, seconds))
    audio.currentTime = clamped
    now = clamped
  }
  function seek(e: PointerEvent) {
    if (!audio || !totalDuration || !canvas) return
    const r = canvas.getBoundingClientRect()
    jumpTo(((e.clientX - r.left) / r.width) * totalDuration)
  }
  function onWaveKey(e: KeyboardEvent) {
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      jumpTo(now - 5)
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      jumpTo(now + 5)
    } else if (e.key === 'Home') {
      e.preventDefault()
      jumpTo(0)
    } else if (e.key === 'End') {
      e.preventDefault()
      jumpTo(totalDuration)
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      toggle()
    }
  }
  const clock = (s: number) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0')
</script>

<div class="ab">
  <div class="ab-card">
    {#if spec.place || spec.recorded}
      <p class="ab-what">{spec.place ?? ''}{spec.place && spec.recorded ? ' · ' : ''}{spec.recorded ?? ''}</p>
    {/if}
    <div class="ab-row">
      <button type="button" class="ab-play" onclick={toggle} aria-label={playing ? m.vw_pause() : m.vw_play()}>
        {#if playing}<Pause size={22} />{:else}<Play size={22} />{/if}
      </button>
      <canvas
        bind:this={canvas}
        class="ab-wave"
        role="slider"
        tabindex="0"
        aria-label={m.vw_seek()}
        aria-valuemin={0}
        aria-valuemax={Math.round(totalDuration)}
        aria-valuenow={Math.round(now)}
        aria-valuetext={`${clock(now)} / ${clock(totalDuration)}`}
        onpointerdown={seek}
        onkeydown={onWaveKey}
      ></canvas>
      <span class="ab-time">{clock(now)} / {clock(totalDuration)}</span>
      <button
        type="button"
        class="ab-mute"
        onclick={toggleMute}
        aria-pressed={muted}
        aria-label={muted ? m.vw_unmute() : m.vw_mute()}
      >
        {#if muted}<VolumeX size={18} />{:else}<Volume2 size={18} />{/if}
      </button>
    </div>
    <audio
      bind:this={audio}
      src={spec.src}
      preload="metadata"
      class="sr-only"
      onplay={() => {
        playing = true
        tick()
      }}
      onpause={() => (playing = false)}
      onended={() => (playing = false)}
      onloadedmetadata={() => (duration = audio?.duration ?? 0)}
      ontimeupdate={() => (now = audio?.currentTime ?? 0)}
    ></audio>
    {#if spec.transcript}
      <div class="ab-text">
        <h3>{m.vw_transcript()}</h3>
        <p>{spec.transcript}</p>
      </div>
    {/if}
  </div>
</div>

<style>
  .ab { display: grid; place-items: center; width: 100%; height: 100%; min-height: 320px; padding: 24px; background: color-mix(in oklab, var(--foreground) 4%, var(--background)); }
  .ab-card { display: grid; gap: 16px; width: min(640px, 100%); }
  .ab-what { margin: 0; font-size: 13.5px; color: var(--muted-foreground); }
  .ab-row { display: flex; align-items: center; gap: 12px; }
  .ab-play { flex: none; display: grid; place-items: center; width: 52px; height: 52px; border: 0; border-radius: var(--r-pill); background: var(--foreground); color: var(--background); cursor: pointer; }
  .ab-mute { flex: none; display: grid; place-items: center; width: 40px; height: 40px; border: 1px solid var(--border); border-radius: var(--r-pill); background: transparent; color: var(--foreground); cursor: pointer; }
  .ab-mute:hover { background: color-mix(in oklab, var(--foreground) 5%, transparent); }
  .ab-play:focus-visible,
  .ab-mute:focus-visible,
  .ab-wave:focus-visible { outline: 2px solid var(--ring, var(--brand)); outline-offset: 3px; border-radius: var(--r-field); }
  .ab-play:focus-visible,
  .ab-mute:focus-visible { border-radius: var(--r-pill); }
  .ab-wave { flex: 1; min-width: 0; height: 64px; cursor: pointer; }
  .ab-time { flex: none; font-size: 13.5px; font-variant-numeric: tabular-nums; color: var(--muted-foreground); }
  .ab-text { display: grid; gap: 6px; padding-top: 14px; border-top: 1px solid var(--border); }
  .ab-text h3 { margin: 0; font-size: 13px; font-weight: 650; color: var(--muted-foreground); }
  .ab-text p { margin: 0; font-size: 15px; line-height: 1.55; }
</style>
