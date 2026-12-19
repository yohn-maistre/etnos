/**
 * Node-side SVG map builder for Situs Lembaga adat templates (Tanah, Pesisir) and the Wilayah block.
 * Reads BIG regency outlines (site-map.json) and RPJMN government reference regions (papua-atlas.json).
 * Contested kabupaten draw and name every wilayah listed in `papua-atlas.json`.
 * Coordinates are rounded and lightly decimated on the locator so inline SVGs stay strictly under 12 KB.
 */
import atlasJson from '../../apps/web/src/features/maps/papua-atlas.json' with { type: 'json' }
import siteMapJson from '../../apps/web/src/features/maps/site-map.json' with { type: 'json' }

type AtlasRegion = { d: string; label?: string }
type ContestedEntry = { slug: string; regions: string[]; d: string }
type SitePlace = { slug: string; title: string; parents: string[]; d: string }

const atlas = atlasJson as unknown as {
  box: [number, number, number, number]
  regions: Record<string, AtlasRegion>
  contested?: ContestedEntry[]
}
const siteMap = siteMapJson as unknown as { places: SitePlace[] }

export const WILAYAH_LABELS: Record<string, string> = {
  meepago: 'Mee Pago',
  'la-pago': 'La Pago',
  saireri: 'Saireri',
  'mamta-tabi': 'Mamta (Tabi)',
  domberai: 'Domberai',
  bomberai: 'Bomberai',
  'ha-anim': 'Ha Anim',
}

export const WILAYAH_CAVEAT =
  'Garis ini wilayah acuan pemerintah (RPJMN 2020 sampai 2024) dan batas kabupaten dari Badan Informasi Geospasial. Garis ini bukan batas tanah adat.'

const placeBySlug = new Map(siteMap.places.map((p) => [p.slug, p]))
const contestedBySlug = new Map((atlas.contested ?? []).map((c) => [c.slug, c]))
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export type ResolvedWilayah = {
  regencySlug: string | null
  regencyTitle: string | null
  wilayahSlugs: string[]
  wilayahNames: string[]
  contested: boolean
}

/** Resolves linked place slugs to a regency outline and all government reference wilayah it touches. */
export function resolveWilayah(placeSlugs: readonly string[]): ResolvedWilayah | null {
  for (const slug of placeSlugs) {
    const place = placeBySlug.get(slug)
    if (place) {
      const contested = contestedBySlug.get(slug)
      const wilayahSlugs = contested
        ? contested.regions.filter((r) => Boolean(WILAYAH_LABELS[r] && atlas.regions[r]))
        : place.parents.filter((p) => Boolean(WILAYAH_LABELS[p] && atlas.regions[p]))
      if (!wilayahSlugs.length) continue
      return {
        regencySlug: place.slug,
        regencyTitle: place.title,
        wilayahSlugs,
        wilayahNames: wilayahSlugs.map((w) => WILAYAH_LABELS[w]),
        contested: wilayahSlugs.length > 1,
      }
    }
  }
  for (const slug of placeSlugs) {
    if (WILAYAH_LABELS[slug] && atlas.regions[slug]) {
      return {
        regencySlug: null,
        regencyTitle: null,
        wilayahSlugs: [slug],
        wilayahNames: [WILAYAH_LABELS[slug]],
        contested: false,
      }
    }
  }
  return null
}

function nums(d: string): number[] {
  return (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
}

function bbox(ds: string[]): [number, number, number, number] {
  const n = ds.flatMap(nums)
  if (!n.length) return [0, 0, 100, 100]
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (let i = 0; i + 1 < n.length; i += 2) {
    const x = n[i], y = n[i + 1]
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  return [x0, y0, x1, y1]
}

function viewBox([x0, y0, x1, y1]: [number, number, number, number], pad: number, aspect = 1): string {
  let w = Math.max(10, x1 - x0)
  let h = Math.max(10, y1 - y0)
  const cx = (x0 + x1) / 2
  const cy = (y0 + y1) / 2
  w *= 1 + pad
  h *= 1 + pad
  if (aspect) {
    if (w / h > aspect) h = w / aspect
    else w = h * aspect
  }
  return [cx - w / 2, cy - h / 2, w, h].map((v) => Math.round(v)).join(' ')
}

/** Rounds coordinates and optionally drops consecutive vertices closer than `minDist` to keep inline SVGs compact. */
function compactPath(d: string, minDist = 0): string {
  if (minDist <= 0) {
    return d.replace(/-?\d+\.\d+/g, (m) => String(Math.round(Number(m))))
  }
  const subpaths = d.split('Z').filter(Boolean)
  const out: string[] = []
  const minSq = minDist * minDist
  for (const sub of subpaths) {
    const coords = nums(sub)
    if (coords.length < 6) continue
    const kept: [number, number][] = []
    for (let i = 0; i + 1 < coords.length; i += 2) {
      const x = Math.round(coords[i])
      const y = Math.round(coords[i + 1])
      if (!kept.length || i + 2 >= coords.length) {
        kept.push([x, y])
      } else {
        const [px, py] = kept[kept.length - 1]
        const dx = x - px
        const dy = y - py
        if (dx * dx + dy * dy >= minSq) kept.push([x, y])
      }
    }
    if (kept.length >= 3) {
      out.push('M' + kept.map(([x, y]) => `${x} ${y}`).join('L') + 'Z')
    }
  }
  return out.join('')
}

/** Tanah hero SVG: wilayah outline(s) faint, member regencies outlined, target regency lit solid. */
export function heroMapSvg(placeSlugs: readonly string[]): string {
  const res = resolveWilayah(placeSlugs)
  if (!res) return ''
  const wPaths = res.wilayahSlugs.map((w) => atlas.regions[w].d)
  const regency = res.regencySlug ? placeBySlug.get(res.regencySlug) : null
  const inW = siteMap.places.filter((p) => res.wilayahSlugs.some((w) => p.parents.includes(w)))
  const wSvg = wPaths.map((d) => `<path class="w" d="${compactPath(d, 2)}"/>`).join('')
  const oSvg = inW.map((p) => `<path class="o" d="${compactPath(p.d, 3)}"/>`).join('')
  const rSvg = regency ? `<path class="r" d="${compactPath(regency.d, 1)}"/>` : ''
  const vb = viewBox(bbox(wPaths), 0.04, 1)
  return `<svg class="map" viewBox="${vb}" aria-hidden="true">${wSvg}${oSvg}${rSvg}</svg>`
}

/** Pesisir hero SVG: target regency (or wilayah) echoed outward in 7 concentric depth rings, scaled to bounding box. */
export function ringMapSvg(placeSlugs: readonly string[]): string {
  const res = resolveWilayah(placeSlugs)
  if (!res) return ''
  const regency = res.regencySlug ? placeBySlug.get(res.regencySlug) : null
  const rawD = regency ? regency.d : atlas.regions[res.wilayahSlugs[0]].d
  const d = compactPath(rawD, 1.5)
  const box = bbox([d])
  const maxSpan = Math.max(box[2] - box[0], box[3] - box[1], 12)
  const baseWidth = Math.max(24, Math.min(72, Math.round(maxSpan * 0.65)))
  const widths = [1, 0.81, 0.64, 0.48, 0.34, 0.22, 0.11].map((k) => Math.max(4, Math.round(baseWidth * k)))
  const rings = widths
    .map((w, i) => `<path class="ring r-${i}" d="${d}" stroke-width="${w}"/><path class="ring r-gap" d="${d}" stroke-width="${Math.max(1, w - 3)}"/>`)
    .join('')
  const vb = viewBox(box, 1.05, 1)
  return `<svg class="map" viewBox="${vb}" aria-hidden="true">${rings}<path class="r" d="${d}"/></svg>`
}

/** Wilayah block locator SVG: all of Tanah Papua, target wilayah lit (both for contested regencies), regency solid. */
export function locatorSvg(placeSlugs: readonly string[]): string {
  const res = resolveWilayah(placeSlugs)
  if (!res) return ''
  const wSet = new Set(res.wilayahSlugs)
  const regency = res.regencySlug ? placeBySlug.get(res.regencySlug) : null
  const vb = [
    Math.round(atlas.box[0] - 10),
    Math.round(atlas.box[1] - 10),
    Math.round(atlas.box[2] - atlas.box[0] + 20),
    Math.round(atlas.box[3] - atlas.box[1] + 20),
  ].join(' ')
  const labelTarget = res.regencyTitle ? `${res.regencyTitle} di wilayah ${res.wilayahNames.join(' dan ')}` : `Wilayah ${res.wilayahNames.join(' dan ')}`
  const build = (dist: number) => {
    const regions = Object.entries(atlas.regions)
      .map(([k, r]) => `<path class="${wSet.has(k) ? 'w' : 'land'}" d="${compactPath(r.d, dist)}"/>`)
      .join('')
    const reg = regency ? `<path class="r" d="${compactPath(regency.d, Math.min(dist, 2))}"/>` : ''
    return `<svg viewBox="${vb}" role="img" aria-label="Peta ${esc(labelTarget)}">${regions}${reg}</svg>`
  }
  const svg = build(5)
  if (svg.length < 11500) return svg
  return build(9)
}
