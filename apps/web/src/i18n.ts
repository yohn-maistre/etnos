// The interface language (docs/plan/english-interface-2026-12-06.md). Indonesian is the default for everyone.
// English is shown only after a person chooses it: a saved choice on this device comes first, then `?lang=en` on
// a shared link (which saves the choice), then Indonesian. The browser's own language is never used.
// Paraglide reads the locale through the custom strategy below; changing it reloads the page.
import { defineCustomClientStrategy, getLocale, locales, setLocale, type Locale } from './paraglide/runtime.js'
import { readStored, writeStored } from './device-storage.ts'

const KEY = 'ui.lang'
const isLocale = (v: unknown): v is Locale => typeof v === 'string' && (locales as readonly string[]).includes(v)

let resolved: Locale | undefined
let explicit = false

/** The stored choice, then `?lang=` on the address. `undefined` falls through to Indonesian. */
export function resolveLocale(stored: string | null, search: string): { locale?: Locale; save: boolean } {
  if (isLocale(stored)) return { locale: stored, save: false }
  const asked = new URLSearchParams(search).get('lang')
  return isLocale(asked) ? { locale: asked, save: true } : { save: false }
}

function read(): Locale | undefined {
  if (resolved || typeof window === 'undefined') return resolved
  let stored: string | null = null
  try { stored = readStored(KEY) } catch { /* Optional device storage. */ }
  const { locale, save } = resolveLocale(stored, location.search)
  if (locale && save) try { writeStored(KEY, locale) } catch { /* Optional device storage. */ }
  return (resolved = locale)
}

defineCustomClientStrategy('custom-device', {
  getLocale: read,
  // Paraglide also calls this once when it first settles the locale; only a person's choice is saved.
  setLocale: (locale) => {
    if (!explicit) return
    try { writeStored(KEY, locale) } catch { /* Optional device storage. */ }
    resolved = locale as Locale
  },
})

/** Save a person's choice and reload the page in that language. */
export function chooseLocale(locale: Locale) {
  explicit = true
  setLocale(locale)
}

/** Called once before the app mounts: the document language, and `?lang=` is taken off the address. */
export function startLocale() {
  document.documentElement.lang = getLocale()
  const url = new URL(location.href)
  if (url.searchParams.has('lang')) {
    url.searchParams.delete('lang')
    history.replaceState(history.state, '', url.pathname + url.search + url.hash)
  }
}

/** The BCP 47 tag for `Intl`: Indonesian, or British English (day before month, 24-hour clock). */
export const intlLocale = (): string => (getLocale() === 'en' ? 'en-GB' : 'id-ID')

export { getLocale }
export type { Locale }
