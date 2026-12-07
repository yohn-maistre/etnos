import { m } from '../paraglide/messages.js'
/** Self-hosted, presentation-only choices. Optional faces load when selected. */
export const fontPairs = [
  {
    id: 'geist',
    name: 'Geist + Geist Serif',
    sans: 'Geist Variable',
    serif: 'Geist Serif',
    note: m.fp_note_geist(),
  },
  {
    id: 'jakarta',
    name: 'Plus Jakarta Sans + Geist Serif',
    sans: 'Plus Jakarta Sans Variable',
    serif: 'Geist Serif',
    note: m.fp_note_jakarta(),
  },
  {
    id: 'gabarito',
    name: 'Gabarito + Geist Serif',
    sans: 'Gabarito Variable',
    serif: 'Geist Serif',
    note: m.fp_note_gabarito(),
  },

  {
    id: 'instrument',
    name: 'Instrument Sans + Instrument Serif',
    sans: 'Instrument Sans Variable',
    serif: 'Instrument Serif',
    note: m.fp_note_instrument(),
  },
  {
    id: 'newsreader',
    name: 'Geist + Newsreader',
    sans: 'Geist Variable',
    serif: 'Newsreader Variable',
    note: m.fp_note_newsreader(),
  },
  {
    id: 'source',
    name: 'Source Sans 3 + Source Serif 4',
    sans: 'Source Sans 3 Variable',
    serif: 'Source Serif 4 Variable',
    note: m.fp_note_source(),
  },
] as const
export function loadFontPair(id: string) {
  if (id === 'gabarito')
    return import('@fontsource-variable/gabarito')
  if (id === 'jakarta')
    return import('@fontsource-variable/plus-jakarta-sans')
  if (id === 'geist')
    return Promise.all([
      import('@fontsource-variable/geist'),
      import('../styles/geist-serif.css'),
    ])
  if (id === 'instrument')
    return Promise.all([
      import('@fontsource-variable/instrument-sans'),
      import('@fontsource/instrument-serif/latin-400.css'),
      import('@fontsource/instrument-serif/latin-400-italic.css'),
    ])
  if (id === 'newsreader')
    return Promise.all([
      import('@fontsource-variable/geist'),
      import('@fontsource-variable/newsreader'),
    ])
  if (id === 'source')
    return Promise.all([
      import('@fontsource-variable/source-sans-3'),
      import('@fontsource-variable/source-serif-4'),
    ])
  return Promise.resolve()
}
