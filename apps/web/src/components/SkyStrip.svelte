<script lang="ts">
  import { m } from '../paraglide/messages.js'
  // A small window onto the sky over the active Tanah Papua place: the real sun
  // position by day, the real stars by night, subtle engraved weather accents
  // from edge-cached /v1/sky, and a hover/focus/tap WIT clock tooltip.
  import { onMount } from 'svelte'
  import {
    darkness,
    julianDate,
    altAz,
    panorama,
    sunAltAz,
    visibleStars,
  } from '../lib/sky-math.ts'
  import { SKY_STARS } from '../lib/sky-stars.ts'
  import { sitePlace } from '../lib/site-place.ts'
  import { placeScope } from '../features/maps/place-scope.svelte'
  import type { SkyCondition, SkySummary } from '../lib/api'

  const SKY_CLIENT_TTL_MS = 15 * 60 * 1000
  const skyCache = new Map<string, { at: number; data: SkySummary }>()

  let {
    latitude = sitePlace.latitude,
    longitude = sitePlace.longitude,
    label = sitePlace.label,
  }: { latitude?: number; longitude?: number; label?: string } = $props()

  const uid = $props.id()
  let now = $state(Date.now())
  let reduced = $state(true)
  let weather = $state<SkySummary | null>(null)
  let pinned = $state(false)

  const activeLat = $derived(weather?.ok ? weather.place.latitude : latitude)
  const activeLon = $derived(weather?.ok ? weather.place.longitude : longitude)
  const activeLabel = $derived(weather?.ok ? weather.place.label : placeScope.slug ? placeScope.title : label)
  const condition = $derived<SkyCondition | null>(weather?.ok ? weather.condition : null)

  const W = 1000,
    H = 110,
    SKY_TOP = 8,
    SKY_BOTTOM = 66
  const sky = $derived(visibleStars(SKY_STARS, now, activeLat, activeLon))
  const sun = $derived(sunAltAz(julianDate(now), activeLat, activeLon))
  const dark = $derived(darkness(sun.alt))
  // Horizon glow peaks around sunset and sunrise, nothing at noon or midnight.
  const glow = $derived(Math.max(0, 1 - Math.abs(sun.alt + 2) / 8))

  // Engraved ridges: each range is cut as contour lines that follow its own
  // crest, like a woodblock. Fixed seed, so the land never shifts.
  function crest(base: number, amp: number, seed: number, peaks: [number, number, number][]) {
    const pts: [number, number][] = []
    for (let x = -10; x <= W + 10; x += 6) {
      let y =
        base -
        amp *
          (0.5 * Math.sin(x / 113 + seed) +
            0.3 * Math.sin(x / 47 + seed * 2.3) +
            0.12 * Math.sin(x / 19 + seed * 4.1))
      for (const [at, height, width] of peaks)
        y -= height * Math.exp(-(((x - at) / width) ** 2))
      pts.push([x, y])
    }
    return pts
  }
  const line = (pts: [number, number][], dy: number, wobble: number, phase: number) =>
    pts
      .map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${(y + dy + wobble * Math.sin(x / 23 + phase)).toFixed(1)}`)
      .join(' ')
  function range(pts: [number, number][], gap: number, count: number, seed: number) {
    const shape = line(pts, 0, 0, 0) + ` L${W + 10} ${H} L-10 ${H} Z`
    const hatch = Array.from({ length: count }, (_, k) => ({
      d: line(pts, 1.6 + k * gap, 0.35 + k * 0.05, seed + k * 1.9),
      width: Math.max(0.6, 1.6 - k * 0.07),
      dash: `${18 + ((k * 7 + seed * 3) % 23)} ${1.2 + (k % 3) * 0.8}`,
      offset: (k * 13 + seed * 5) % 31,
    }))
    return { shape, crest: line(pts, 0, 0, 0), hatch }
  }
  const ranges = [
    range(crest(74, 6, 1.7, [[170, 26, 70], [520, 36, 95], [860, 22, 60]]), 3.1, 14, 1),
    range(crest(96, 5, 4.2, [[330, 13, 80], [700, 16, 85]]), 2.6, 7, 4),
  ]

  // Calm engraved cloud wisps and stippled rain strokes.
  const cloudBands = [
    { d: 'M85 24 Q145 14 210 22 Q265 16 320 25', dash: '14 4 6 3', heavy: false },
    { d: 'M115 31 Q175 24 245 30', dash: '10 5', heavy: false },
    { d: 'M620 20 Q690 11 765 19 Q825 14 890 23', dash: '16 4 8 3', heavy: false },
    { d: 'M655 28 Q720 22 795 27', dash: '12 5', heavy: false },
    { d: 'M360 18 Q440 9 525 17 Q575 13 615 21', dash: '15 4 7 4', heavy: true },
    { d: 'M390 27 Q470 20 555 26', dash: '11 4', heavy: true },
  ]
  const mistBands = [
    { y: 49, x1: 60, x2: 410, dash: '18 6 4 6' },
    { y: 55, x1: 230, x2: 740, dash: '24 8 6 6' },
    { y: 61, x1: 520, x2: 940, dash: '16 7 4 5' },
  ]
  const rainDrops = Array.from({ length: 28 }, (_, i) => {
    const x = 35 + ((i * 37) % 930)
    const y1 = 16 + ((i * 19) % 28)
    const len = 12 + (i % 3) * 5
    return { x1: x, y1, x2: x - 4, y2: y1 + len, storm: i % 2 === 0 }
  })

  const sunAt = $derived(
    sun.alt > -1 && sun.alt < 80 ? panorama(Math.max(sun.alt, 10), sun.az) : null,
  )
  const y = (p: number) => SKY_TOP + p * (SKY_BOTTOM - SKY_TOP)
  const figures = $derived.by(() => {
    if (dark < 0.6) return []
    const jd = julianDate(now)
    return sitePlace.figures.flatMap((f) => {
      const pts = f.stars.map(([ra, dec]) => {
        const h = altAz(jd, activeLat, activeLon, ra, dec)
        return h.alt >= 10 && h.alt <= 80 ? panorama(h.alt, h.az) : null
      })
      return f.lines.flatMap(([a, b]) => {
        const p = pts[a],
          q = pts[b]
        if (!p || !q || Math.abs(p.x - q.x) > 0.25) return []
        return [{ x1: p.x * W, y1: y(p.y), x2: q.x * W, y2: y(q.y) }]
      })
    })
  })
  const witTime = $derived.by(() => {
    try {
      return new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jayapura',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
        .format(now)
        .replace(':', '.')
    } catch {
      return ''
    }
  })
  function conditionLabel(cond: SkyCondition): string {
    switch (cond) {
      case 'clear':
        return m.sky_cond_clear()
      case 'partly-cloudy':
        return m.sky_cond_partly_cloudy()
      case 'cloudy':
        return m.sky_cond_cloudy()
      case 'mist':
        return m.sky_cond_mist()
      case 'rain':
        return m.sky_cond_rain()
      case 'storm':
        return m.sky_cond_storm()
    }
  }
  const tooltipText = $derived.by(() => {
    const timePart = witTime ? witTime + ' WIT' : ''
    if (weather?.ok) {
      return [activeLabel, timePart, `${conditionLabel(weather.condition)} ${weather.tempC}°C`]
        .filter(Boolean)
        .join(' · ')
    }
    const phaseText =
      sky.phase === 'malam'
        ? m.sky_phase_night_stars({ count: sky.placed.length })
        : sky.phase === 'senja'
          ? m.sky_phase_dusk()
          : m.sky_phase_day()
    return [activeLabel, timePart, phaseText].filter(Boolean).join(' · ')
  })
  const description = $derived(
    weather?.ok
      ? tooltipText
      : sky.phase === 'malam'
        ? m.sky_night({ place: activeLabel, count: sky.placed.length })
        : sky.phase === 'senja'
          ? m.sky_dusk({ place: activeLabel })
          : m.sky_day({ place: activeLabel }),
  )

  let mounted = $state(false)
  onMount(() => {
    mounted = true
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    reduced = mq.matches
    const onMq = () => (reduced = mq.matches)
    mq.addEventListener('change', onMq)
    let timer: ReturnType<typeof setInterval> | undefined
    const stop = () => {
      if (timer !== undefined) clearInterval(timer)
      timer = undefined
    }
    const start = () => {
      stop()
      now = Date.now()
      timer = setInterval(() => (now = Date.now()), 30_000)
    }
    const onVis = () => (document.hidden ? stop() : start())
    document.addEventListener('visibilitychange', onVis)
    if (!document.hidden) start()
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVis)
      mq.removeEventListener('change', onMq)
    }
  })

  // Non-blocking weather fetch for the active Tanah Papua place; fails silently to clear/no-weather mode.
  $effect(() => {
    if (!mounted) return
    const key = (placeScope.slug || 'jayapura').trim().toLowerCase()
    const cached = skyCache.get(key)
    if (cached && Date.now() - cached.at < SKY_CLIENT_TTL_MS) {
      weather = cached.data
      return
    }
    const abort = new AbortController()
    const url = '/v1/sky' + (placeScope.slug ? '?place=' + encodeURIComponent(placeScope.slug) : '')
    fetch(url, { signal: abort.signal, headers: { accept: 'application/json' } })
      .then((res) => (res.ok ? (res.json() as Promise<SkySummary>) : null))
      .then((data) => {
        if (abort.signal.aborted || !data) return
        if (data.ok) {
          skyCache.set(key, { at: Date.now(), data })
          weather = data
        } else {
          weather = null
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) weather = null
      })
    return () => abort.abort()
  })

  const radius = (mag: number) => Math.max(0.9, Math.min(2.6, 2.3 - mag * 0.45))
</script>

<button
  type="button"
  class="sky-window"
  class:pinned
  aria-pressed={pinned}
  aria-label={description}
  onclick={() => (pinned = !pinned)}
  onkeydown={(e) => {
    if (e.key === 'Escape') pinned = false
  }}
  onblur={() => (pinned = false)}
>
  <span class="sky-tooltip" aria-hidden="true">{tooltipText}</span>
  <svg
    viewBox="0 0 {W} {H}"
    preserveAspectRatio="xMidYMax slice"
    aria-hidden="true"
    focusable="false"
  >
    <defs>
      <pattern id={'dither-' + uid} width="4" height="4" patternUnits="userSpaceOnUse">
        <circle cx="1" cy="1" r=".75" fill="currentColor" />
      </pattern>
      <pattern id={'fine-' + uid} width="2.6" height="2.6" patternUnits="userSpaceOnUse">
        <circle cx="1" cy="1" r=".7" fill="currentColor" />
      </pattern>
      <linearGradient id={'land-' + uid} x2="0" y2="1">
        <stop stop-color="white" />
        <stop offset=".35" stop-color="white" />
        <stop offset=".62" stop-color="white" stop-opacity=".55" />
        <stop offset=".84" stop-color="white" stop-opacity=".15" />
        <stop offset="1" stop-color="black" />
      </linearGradient>
      <mask id={'fade-' + uid} maskContentUnits="objectBoundingBox">
        <rect width="1" height="1" fill={'url(#land-' + uid + ')'} />
      </mask>
      <radialGradient id={'halo-' + uid}>
        <stop stop-color="white" />
        <stop offset=".45" stop-color="white" stop-opacity=".55" />
        <stop offset="1" stop-color="black" />
      </radialGradient>
      <mask id={'sunmask-' + uid} maskContentUnits="objectBoundingBox">
        <rect width="1" height="1" fill={'url(#halo-' + uid + ')'} />
      </mask>
      <linearGradient id={'dusk-' + uid} x2="0" y2="1">
        <stop stop-color="black" />
        <stop offset=".7" stop-color="white" />
        <stop offset="1" stop-color="black" />
      </linearGradient>
      <mask id={'duskmask-' + uid} maskContentUnits="objectBoundingBox">
        <rect width="1" height="1" fill={'url(#dusk-' + uid + ')'} />
      </mask>
    </defs>

    {#if glow > 0.02}
      <rect
        x="0"
        y="34"
        width={W}
        height="44"
        fill={'url(#dither-' + uid + ')'}
        mask={'url(#duskmask-' + uid + ')'}
        opacity={0.35 * glow}
      />
    {/if}

    {#if sunAt}
      {@const sunX = sunAt.x * W}
      {@const sunY = y(sunAt.y)}
      <g class="sun">
        <circle cx={sunX} cy={sunY} r="7" class="sun-core" />
        {#each [11, 15, 19.5, 24.5] as r, k}
          <circle
            cx={sunX}
            cy={sunY}
            {r}
            class:sun-ring={k > 0}
            class:sun-ring-rev={k % 2 === 0 && k > 0}
            style={k > 0 ? `transform-origin: ${sunX.toFixed(1)}px ${sunY.toFixed(1)}px;` : undefined}
            stroke-width={1 - k * 0.18}
            stroke-dasharray={k ? '2 ' + (1.5 + k) : 'none'}
          />
        {/each}
      </g>
    {/if}

    {#each figures as l, i (i)}
      <line
        class="figure"
        class:breathe={!reduced}
        style="animation-delay: {i * 1.7}s"
        x1={l.x1}
        y1={l.y1}
        x2={l.x2}
        y2={l.y2}
      />
    {/each}

    {#each sky.placed as p, i (p.key)}
      <circle
        class="star-dot"
        class:twinkle={!reduced && i % 6 === 0}
        style="animation-delay: {(i % 7) * 0.8}s"
        fill="currentColor"
        opacity={Math.max(0.3, p.fade * Math.min(1, 0.95 - p.star.mag * 0.12))}
        cx={p.x * W}
        cy={y(p.y)}
        r={radius(p.star.mag)}
      />
    {/each}

    {#if condition === 'partly-cloudy' || condition === 'cloudy' || condition === 'storm'}
      <g class="weather-clouds" opacity={condition === 'partly-cloudy' ? 0.34 : 0.52}>
        {#each cloudBands as band, idx (idx)}
          {#if !band.heavy || condition === 'cloudy' || condition === 'storm'}
            <path d={band.d} stroke-dasharray={band.dash} stroke-width={band.heavy ? 1.5 : 1.25} />
          {/if}
        {/each}
      </g>
    {/if}

    {#if condition === 'mist'}
      <g class="weather-mist" opacity="0.46">
        {#each mistBands as band, idx (idx)}
          <line x1={band.x1} y1={band.y} x2={band.x2} y2={band.y} stroke-dasharray={band.dash} />
        {/each}
      </g>
    {/if}

    {#if condition === 'rain' || condition === 'storm'}
      <g class="weather-rain" opacity={condition === 'storm' ? 0.52 : 0.38}>
        {#each rainDrops as drop, idx (idx)}
          {#if condition === 'storm' || drop.storm}
            <line x1={drop.x1} y1={drop.y1} x2={drop.x2} y2={drop.y2} />
          {/if}
        {/each}
      </g>
    {/if}

    <g mask={'url(#fade-' + uid + ')'}>
      {#each ranges as r, i}
        <clipPath id={'cut-' + uid + '-' + i}><path d={r.shape} /></clipPath>
        <path d={r.shape} class="land" />
        <g clip-path={'url(#cut-' + uid + '-' + i + ')'} class="hatch">
          {#each r.hatch as h}
            <path d={h.d} stroke-width={h.width} stroke-dasharray={h.dash} stroke-dashoffset={h.offset} />
          {/each}
        </g>
        <path d={r.crest} class="crest" />
      {/each}
    </g>
  </svg>
</button>

<style>
  .sky-window {
    position: relative;
    display: block;
    width: 100%;
    height: 76px;
    margin: 0 0 -10px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--brand);
    font: inherit;
    text-align: left;
    user-select: none;
    cursor: default;
    outline: none;
  }
  .sky-window:focus-visible {
    outline: 2px solid var(--ring, var(--brand));
    outline-offset: -2px;
    border-radius: var(--r-card);
  }
  @media (min-width: 768px) {
    .sky-window {
      height: 104px;
    }
  }
  .sky-tooltip {
    position: absolute;
    top: 8px;
    right: 12px;
    z-index: 2;
    max-width: calc(100% - 24px);
    padding: 4px 10px;
    border: 1px solid var(--commons-hairline, var(--border));
    border-radius: var(--r-pill);
    background: color-mix(in oklab, var(--reading-surface, var(--background)) 90%, transparent);
    backdrop-filter: blur(8px);
    color: var(--foreground);
    font-size: 12px;
    font-weight: 550;
    line-height: 1.3;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    opacity: 0;
    transform: translateY(-2px);
    pointer-events: none;
    transition: opacity 180ms ease, transform 180ms ease;
  }
  .sky-window:hover .sky-tooltip,
  .sky-window:focus-visible .sky-tooltip,
  .sky-window.pinned .sky-tooltip {
    opacity: 1;
    transform: translateY(0);
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .land {
    fill: var(--card, var(--background));
  }
  .hatch path,
  .crest,
  .weather-clouds path,
  .weather-mist line,
  .weather-rain line {
    fill: none;
    stroke: currentColor;
    stroke-linecap: round;
    vector-effect: non-scaling-stroke;
  }
  .weather-mist line {
    stroke-width: 1.4;
  }
  .weather-rain line {
    stroke-width: 1.1;
    stroke-dasharray: 2 3;
  }
  .crest {
    stroke-width: 1.8;
  }
  .sun circle {
    fill: none;
    stroke: currentColor;
    vector-effect: non-scaling-stroke;
  }
  .sun .sun-core {
    fill: currentColor;
    opacity: 0.85;
  }
  .figure {
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-dasharray: 0.1 3.4;
    opacity: 0.55;
  }
  .breathe {
    animation: sky-breathe 9s ease-in-out infinite;
  }
  @keyframes sky-breathe {
    0%,
    100% {
      opacity: 0.25;
    }
    50% {
      opacity: 0.75;
    }
  }
  .twinkle {
    animation: sky-twinkle 5s ease-in-out infinite;
  }
  @keyframes sky-twinkle {
    50% {
      filter: opacity(0.45);
    }
  }
  @media (prefers-reduced-motion: no-preference) {
    .sky-window:hover .sun-ring,
    .sky-window:focus-visible .sun-ring {
      animation: sky-orbit 34s linear infinite;
    }
    .sky-window:hover .sun-ring-rev,
    .sky-window:focus-visible .sun-ring-rev {
      animation: sky-orbit-rev 46s linear infinite;
    }
    .sky-window:hover .star-dot,
    .sky-window:focus-visible .star-dot {
      animation: sky-star-pulse 2.4s ease-in-out infinite;
    }
    .sky-window:hover .figure,
    .sky-window:focus-visible .figure {
      animation: sky-breathe 3.6s ease-in-out infinite;
    }
  }
  @keyframes sky-orbit {
    from {
      transform: rotate(0deg);
    }
    to {
      transform: rotate(360deg);
    }
  }
  @keyframes sky-orbit-rev {
    from {
      transform: rotate(360deg);
    }
    to {
      transform: rotate(0deg);
    }
  }
  @keyframes sky-star-pulse {
    0%,
    100% {
      filter: opacity(1);
    }
    50% {
      filter: opacity(0.35);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .sky-tooltip {
      transition: none;
      transform: none;
    }
  }
</style>
