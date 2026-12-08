import { m } from '../paraglide/messages.js'
/** Optional local presentation assets. No generation or carousel runs for visitors. */
export type WelcomeArtwork = {
  id: string
  src: string
  width: number
  height: number
  location: string
  description: string
  credit: string
  /** Rows 595 to 895 of the print, for the welcome screen on phones, where it shows as a 92px strip at
   * object-position 50% 62% (styles/screens/welcome.css). The band keeps that crop at every strip width from 258px up:
   * 595 + 0.62 × 300 = 0.62 × 1260. A third of the bytes of the whole print. */
  band?: { src: string; width: number; height: number }
}
// Operators may supply their own approved assets/credits, or use [] for no art.
export const siteBranding: { welcomeArtworks: WelcomeArtwork[] } = {
  welcomeArtworks: [{
    id: 'tigi', src: '/branding/tigi-print.webp', width: 840, height: 1260,
    band: { src: '/branding/tigi-print-band.webp', width: 840, height: 300 },
    location: 'Danau Tigi · Papua Tengah',
    description: m.br_tigi(),
    credit: m.br_credit(),
  }, {
    id: 'raja-ampat', src: '/branding/raja-ampat-print.webp', width: 840, height: 1260,
    band: { src: '/branding/raja-ampat-print-band.webp', width: 840, height: 300 },
    location: 'Raja Ampat · Papua Barat Daya',
    description: m.br_raja(),
    credit: m.br_credit(),
  }],
}
let visitArtwork: WelcomeArtwork | null | undefined
export function chooseWelcomeArtwork(): WelcomeArtwork | null {
  if (visitArtwork !== undefined) return visitArtwork
  const artworks = siteBranding.welcomeArtworks
  let last = ''
  try { last = localStorage.getItem('etnos.welcome.artwork') ?? '' } catch { /* Optional storage. */ }
  const previous = artworks.findIndex(a => a.id === last)
  visitArtwork = artworks[(previous + 1) % artworks.length] ?? null
  if (visitArtwork) {
    try { localStorage.setItem('etnos.welcome.artwork', visitArtwork.id) } catch { /* Optional storage. */ }
  }
  return visitArtwork
}
/** Decorative selection only: a community ID is not a geographic or cultural attribution. */
export function communityArtwork(communityId: string): WelcomeArtwork | null {
  let hash = 0
  for (const char of communityId) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0
  const artworks = siteBranding.welcomeArtworks
  return artworks[hash % artworks.length] ?? null
}
