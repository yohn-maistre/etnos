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
    moonAltAz,
    moonPhase,
    panorama,
    sunAltAz,
    visibleStars,
  } from '../lib/sky-math.ts'
  import { SKY_STARS } from '../lib/sky-stars.ts'
  import { sitePlace } from '../lib/site-place.ts'
  import { placeScope } from '../features/maps/place-scope.svelte'
  import { bootReady } from '../lib/boot-ready.svelte'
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
  let inView = $state(true)
  let windowEl = $state<HTMLButtonElement>()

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

  // Weather, cut like the hills: bands of engraved strokes that hide what is behind
  // them, a cloud deck when the sky is closed, long slanted rain strokes that
  // follow the real wind, valley mist laid between the two ranges.
  const rand = (i: number, k: number) => {
    const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453
    return v - Math.floor(v)
  }
  const smooth = (lo: number, hi: number, v: number) => {
    const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo)))
    return t * t * (3 - 2 * t)
  }
  function rainLines(count: number, slant: number, fromY: number) {
    return Array.from({ length: count }, (_, i) => {
      const x = -90 + rand(i, 3) * 1180
      const y1 = fromY + rand(i, 5) * 8
      return {
        x1: x,
        y1,
        x2: x + slant * (H - y1),
        y2: H,
        kind: i % 3,
        delay: -(rand(i, 7) * 2).toFixed(2) + 's',
      }
    })
  }
  // Fog banks lie in the valleys: between the far peaks (x 170, 520, 860)
  // and in front of the near range's saddles.
  const mistRibbons = [
    { d: 'M240 69 Q340 65 450 69', w: 8, o: 0.85 },
    { d: 'M610 67 Q700 63 790 67', w: 8, o: 0.85 },
    { d: 'M420 83 Q520 79 640 83', w: 10, o: 0.75 },
    { d: 'M-20 86 Q80 82 200 86', w: 9, o: 0.7 },
    { d: 'M800 85 Q900 81 1020 85', w: 9, o: 0.7 },
    { d: 'M300 76 Q380 73 470 76', w: 5, o: 0.55 },
  ]

  const sunAt = $derived(
    sun.alt > -1 && sun.alt < 80 ? panorama(Math.max(sun.alt, 10), sun.az) : null,
  )
  const y = (p: number) => SKY_TOP + p * (SKY_BOTTOM - SKY_TOP)
  // How closed the sky is, 0 to 100. The condition sets a floor, so a rain
  // code with a low cloud reading still draws a closed sky.
  const cover = $derived.by(() => {
    if (!weather?.ok) return 0
    const floor = { clear: 0, 'partly-cloudy': 40, cloudy: 85, mist: 60, rain: 90, storm: 100 }[weather.condition]
    return Math.max(floor, weather.cloudCover)
  })
  const wet = $derived(condition === 'rain' || condition === 'storm')
  const closed = $derived(cover >= 85)
  // Wind comes from windFromDeg; the panorama looks south, so east is on the
  // left. Rain leans the way the wind blows, with a slight lean when calm.
  const slant = $derived.by(() => {
    const kmh = weather?.ok ? (weather.windKmh ?? 0) : 0
    const lean = Math.sign(windX) * Math.min(1, kmh / 35) * 0.55
    return Math.abs(lean) < 0.08 ? 0.1 : lean
  })
  // The sky as a field of engraved lines, like the hatching of the hills
  // carried upward. Cloud cover decides how much of the field is inked; where
  // it is, the lines swell irregularly and each one hides the lines behind it.
  // The swells drift with the real wind.
  let drift = $state(0)
  const fieldOn = $derived(cover >= 12)
  const windX = $derived.by(() => {
    if (!weather?.ok) return 0
    const to = (((weather.windFromDeg ?? 0) + 180) * Math.PI) / 180
    return -Math.sin(to) * (weather.windKmh ?? 0)
  })
  // Cloud cells: soft masses the lines lift over. Fixed seeds, so the sky
  // keeps its shape from visit to visit and only drifts.
  const CELLS = Array.from({ length: 8 }, (_, i) => ({
    x: [330, 700, 120, 520, 900, 250, 620, 820][i]!,
    k: 0.3 + rand(i, 21) * 0.5,
    sx: 34 + rand(i, 22) * 46,
    sk: 0.16 + rand(i, 23) * 0.14,
    amp: 0.7 + rand(i, 24) * 0.45,
  }))
  const field = $derived.by(() => {
    if (!fieldOn) return []
    const c = cover / 100
    const storm = condition === 'storm'
    const n = storm ? 17 : c < 0.35 ? 9 : c < 0.7 ? 12 : 15
    const gap = storm ? 2.6 : 3
    const lift = storm ? 12 : closed ? 9 : 11
    const used = CELLS.slice(0, storm ? 8 : c < 0.35 ? 2 : c < 0.6 ? 3 : c < 0.85 ? 5 : 7)
    const base = closed ? 0.12 : 0
    const cells = used.map((cell) => ({
      ...cell,
      x: ((((cell.x + drift * 40) % 1240) + 1240) % 1240) - 120,
    }))
    const lines = []
    for (let k = 0; k < n; k++) {
      const y0 = 5 + k * gap
      const kn = k / (n - 1)
      const runs: string[] = []
      const fills: string[] = []
      let pts: [number, number][] = []
      const flush = () => {
        if (pts.length > 2) {
          const d = pts.map(([x, yy], i) => `${i ? 'L' : 'M'}${x} ${yy.toFixed(1)}`).join(' ')
          const floor = (y0 + gap * 0.9).toFixed(1)
          runs.push(d)
          fills.push(`${d} L${pts[pts.length - 1]![0]} ${floor} L${pts[0]![0]} ${floor} Z`)
        }
        pts = []
      }
      for (let x = -20; x <= 1020; x += 5) {
        let d = base
        for (const [ci, cell] of cells.entries()) {
          // Each line meets the cell a little to one side, so the swells lean
          // and overlap instead of stacking in parallel.
          const dx = (x - cell.x - 22 * Math.sin(k * 1.7 + ci * 2.1)) / cell.sx,
            dk = (kn - cell.k) / cell.sk
          d += cell.amp * Math.exp(-dx * dx - dk * dk)
        }
        // A little grain so no swell is perfectly smooth.
        d *= 1 + 0.12 * Math.sin(x / 9 + k * 1.3 + drift * 2)
        if (d < (closed ? 0.07 : 0.16)) {
          flush()
          continue
        }
        pts.push([x, y0 - lift * Math.min(1.4, d) ** 1.5])
      }
      flush()
      lines.push({ runs, fills, width: 0.55 + 0.5 * kn, opacity: 0.45 + 0.45 * kn })
    }
    return lines
  })
  // About a twelfth of a second per step; faster in wind, leftward when it blows east.
  const driftRate = $derived((0.035 + Math.min(40, Math.abs(windX)) * 0.006) * (windX >= 0 ? -1 : 1))
  $effect(() => {
    if (!mounted || !fieldOn || reduced || !inView) return
    const rate = driftRate
    let raf = 0,
      last = performance.now(),
      acc = 0
    const tick = (at: number) => {
      acc += (at - last) / 1000
      last = at
      if (acc >= 1 / 12) {
        if (!document.hidden) drift += rate * acc
        acc = 0
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  })
  const rain = $derived.by(() => {
    if (!wet) return []
    const mm = weather?.ok ? (weather.precipMm ?? 0) : 0
    let count = mm <= 0.3 ? 24 : mm <= 1.5 ? 36 : mm <= 4 ? 48 : 60
    if (condition === 'storm') count = Math.max(count, 54)
    return rainLines(count, slant, 34)
  })
  const mist = $derived(condition === 'mist' ? 1 : wet ? 0.5 : cover >= 85 && dark < 0.5 && glow > 0.2 ? 0.4 : 0)
  // The sun shows through gaps; behind a closed sky only a pale disc remains.
  const sunLight = $derived(condition === 'mist' ? 0.4 : closed ? 0.16 : 1)
  const moon = $derived.by(() => {
    if (dark < 0.5) return null
    const jd = julianDate(now)
    const h = moonAltAz(jd, activeLat, activeLon)
    if (h.alt < 3) return null
    const phase = moonPhase(jd)
    if (phase.lit < 0.04) return null
    // The moon often crosses near the zenith here, north of it half the year,
    // which a south-facing panorama would put at its very edge. Project it on
    // the east-west arc instead: east on the left, overhead in the middle.
    const alt = Math.min(Math.max(h.alt, 12), 78)
    const x = 0.5 - 0.47 * Math.sin((h.az * Math.PI) / 180) * Math.cos((alt * Math.PI) / 180)
    return { x: x * W, y: y(1 - (alt - 10) / 70), ...phase }
  })
  function litPath(cx: number, cy: number, r: number, lit: number, waxing: boolean) {
    const rx = (r * Math.abs(1 - 2 * lit)).toFixed(2)
    const top = `${cx.toFixed(1)} ${(cy - r).toFixed(1)}`,
      bot = `${cx.toFixed(1)} ${(cy + r).toFixed(1)}`
    return waxing
      ? `M${top} A${r} ${r} 0 0 1 ${bot} A${rx} ${r} 0 0 ${lit < 0.5 ? 0 : 1} ${top} Z`
      : `M${top} A${r} ${r} 0 0 0 ${bot} A${rx} ${r} 0 0 ${lit < 0.5 ? 1 : 0} ${top} Z`
  }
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
    // Weather keeps moving only while the strip is on screen.
    const io =
      'IntersectionObserver' in window && windowEl
        ? new IntersectionObserver(([e]) => (inView = !!e?.isIntersecting))
        : null
    if (io && windowEl) io.observe(windowEl)
    const onVis = () => (document.hidden ? stop() : start())
    document.addEventListener('visibilitychange', onVis)
    if (!document.hidden) start()
    return () => {
      stop()
      io?.disconnect()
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
      bootReady.mark('sky')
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
      .finally(() => {
        bootReady.mark('sky')
      })
    return () => abort.abort()
  })

  const radius = (mag: number) => Math.max(0.9, Math.min(2.6, 2.3 - mag * 0.45))
</script>

<button
  type="button"
  class="sky-window"
  bind:this={windowEl}
  class:paused={!inView}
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
      <filter id={'fog-' + uid} x="-10%" y="-60%" width="120%" height="220%">
        <feGaussianBlur stdDeviation="2.6 1.6" />
      </filter>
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
      <g class="sun" opacity={sunLight}>
        <circle cx={sunX} cy={sunY} r="7" class="sun-core" />
        {#each sunLight < 1 ? [11] : [11, 15, 19.5, 24.5] as r, k}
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

    {#if moon}
      <g class="moon" opacity={closed ? 0.2 : 1}>
        {#if moon.lit > 0.6}
          <circle cx={moon.x} cy={moon.y} r="11" class="moon-halo" />
        {/if}
        <circle cx={moon.x} cy={moon.y} r="6.5" class="moon-dark" />
        <path d={litPath(moon.x, moon.y, 6.5, moon.lit, moon.waxing)} class="moon-lit" />
      </g>
    {/if}

    {#each figures as l, i (i)}
      <line
        class="figure"
        class:hidden-sky={closed}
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
        opacity={(closed ? 0.12 : 1) * Math.max(0.3, p.fade * Math.min(1, 0.95 - p.star.mag * 0.12))}
        cx={p.x * W}
        cy={y(p.y)}
        r={radius(p.star.mag)}
      />
    {/each}

    {#if field.length}
      <g class="weather" class:storm={condition === 'storm'}>
        {#each field as row, k (k)}
          {#each row.fills as f}<path d={f} class="cloud-body" />{/each}
          {#each row.runs as r}<path d={r} class="cloud-line" stroke-width={row.width} opacity={row.opacity} />{/each}
        {/each}
      </g>
    {/if}

    {#if rain.length}
      <g class="weather rain" opacity={condition === 'storm' ? 0.62 : 0.5}>
        {#each rain as r, i (i)}
          <line x1={r.x1} y1={r.y1} x2={r.x2} y2={r.y2} class={'drop drop-' + r.kind} style="animation-delay: {r.delay}" />
        {/each}
      </g>
    {/if}

    {#if condition === 'storm'}
      <path class="bolt" d="M612 31 L603 47 L611 48 L599 66 L607 67 L594 88" />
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
        {#if i === 0 && mist > 0}
          <g class="mist drift" style="--drift: 12px" opacity={mist} filter={'url(#fog-' + uid + ')'}>
            {#each mistRibbons as band, k (k)}
              <path d={band.d} class="mist-veil" stroke-width={band.w} opacity={band.o} />
              <path d={band.d} class="mist-grain" stroke={'url(#fine-' + uid + ')'} stroke-width={band.w * 0.45} />
            {/each}
          </g>
        {/if}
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
  .cloud-line,
  .rain line,
  .bolt {
    fill: none;
    stroke: currentColor;
    stroke-linecap: round;
    vector-effect: non-scaling-stroke;
  }
  .cloud-body {
    fill: var(--card, var(--background));
  }
  .cloud-line {
    stroke-linejoin: round;
  }
  .rain line {
    stroke-width: 0.9;
  }
  .drop-0 {
    stroke-dasharray: 10 22;
  }
  .drop-1 {
    stroke-dasharray: 16 26;
  }
  .drop-2 {
    stroke-dasharray: 7 18;
  }
  .bolt {
    stroke-width: 1.6;
    stroke-linejoin: round;
    opacity: 0;
  }
  .mist-veil,
  .mist-grain {
    fill: none;
    stroke-linecap: round;
    vector-effect: non-scaling-stroke;
  }
  .mist-veil {
    stroke: color-mix(in oklab, var(--card, var(--background)) 82%, currentColor);
  }
  .mist-grain {
    opacity: 0.45;
  }
  .hidden-sky {
    display: none;
  }
  .moon-dark {
    fill: var(--card, var(--background));
    stroke: currentColor;
    stroke-width: 0.8;
    opacity: 0.9;
    vector-effect: non-scaling-stroke;
  }
  .moon-lit {
    fill: currentColor;
    opacity: 0.85;
  }
  .moon-halo {
    fill: none;
    stroke: currentColor;
    stroke-width: 0.8;
    stroke-dasharray: 1.5 3;
    opacity: 0.45;
    vector-effect: non-scaling-stroke;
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
  @media (prefers-reduced-motion: no-preference) {
    .drift {
      animation: sky-drift 70s ease-in-out infinite alternate;
    }
    .drop-0 {
      animation: sky-fall 0.7s linear infinite;
    }
    .drop-1 {
      animation: sky-fall-1 0.85s linear infinite;
    }
    .drop-2 {
      animation: sky-fall-2 0.55s linear infinite;
    }
    .bolt {
      animation: sky-bolt 7.5s linear infinite;
    }
    .paused :global(*) {
      animation-play-state: paused !important;
    }
  }
  @keyframes sky-drift {
    to {
      transform: translateX(var(--drift));
    }
  }
  /* Each dash pattern repeats every 32, 42 or 25 units; moving the offset by
     that much reads as falling. */
  @keyframes sky-fall {
    to {
      stroke-dashoffset: -32;
    }
  }
  @keyframes sky-fall-1 {
    to {
      stroke-dashoffset: -42;
    }
  }
  @keyframes sky-fall-2 {
    to {
      stroke-dashoffset: -25;
    }
  }
  /* Two quick flashes, then a long dark: far under three flashes a second. */
  @keyframes sky-bolt {
    0%,
    92%,
    100% {
      opacity: 0;
    }
    92.6% {
      opacity: 0.9;
    }
    93.4% {
      opacity: 0.1;
    }
    94.2% {
      opacity: 0.75;
    }
    95.5% {
      opacity: 0;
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
