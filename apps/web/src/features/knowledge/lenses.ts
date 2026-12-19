// Declarative registry of ETNOS knowledge lenses (A10).
// Every knowledge page shares one switcher backed by this list so future packs can plug in lenses declaratively.
export type KnowledgeLensId =
  | 'ensiklopedia'
  | 'bahasa'
  | 'peta-kata'
  | 'silsilah'
  | 'penampil'
  | 'lini-masa'
  | 'data'

export type KnowledgeLensLabelKey =
  | 'lens_ensiklopedia'
  | 'lens_bahasa'
  | 'lens_peta_kata'
  | 'lens_silsilah'
  | 'lens_penampil'
  | 'lens_lini_masa'
  | 'lens_data'

export type KnowledgeLens = {
  id: KnowledgeLensId
  labelKey: KnowledgeLensLabelKey
  href: string
  packId: string
  match: (path: string) => boolean
}

const cleanPath = (raw: string) => {
  const onlyPath = (raw.split('?')[0] ?? '/').split('#')[0] ?? '/'
  return onlyPath.length > 1 ? onlyPath.replace(/\/+$/, '') : onlyPath || '/'
}

export const DEFAULT_KNOWLEDGE_LENSES: readonly KnowledgeLens[] = [
  {
    id: 'ensiklopedia',
    labelKey: 'lens_ensiklopedia',
    href: '/wiki',
    packId: 'core.ensiklopedia',
    match: (path) => {
      const p = cleanPath(path)
      return p === '/wiki' || (p.startsWith('/wiki/jenis/') && p !== '/wiki/jenis/bahasa' && p !== '/wiki/jenis/kamus')
    },
  },
  {
    id: 'bahasa',
    labelKey: 'lens_bahasa',
    href: '/wiki/jenis/bahasa',
    packId: 'pack.bahasa',
    match: (path) => {
      const p = cleanPath(path)
      return p === '/wiki/jenis/bahasa' || p === '/wiki/jenis/kamus'
    },
  },
  {
    id: 'peta-kata',
    labelKey: 'lens_peta_kata',
    href: '/wiki/peta-kata',
    packId: 'pack.bahasa',
    match: (path) => {
      const p = cleanPath(path)
      return p === '/wiki/peta-kata' || p === '/peta-kata'
    },
  },
  {
    id: 'silsilah',
    labelKey: 'lens_silsilah',
    href: '/silsilah',
    packId: 'pack.silsilah',
    match: (path) => {
      const p = cleanPath(path)
      return p === '/silsilah' || p.startsWith('/silsilah/')
    },
  },
  {
    id: 'penampil',
    labelKey: 'lens_penampil',
    href: '/wiki/lihat',
    packId: 'core.penampil',
    match: (path) => {
      const p = cleanPath(path)
      return p === '/wiki/lihat' || p.startsWith('/wiki/lihat/')
    },
  },
  {
    id: 'lini-masa',
    labelKey: 'lens_lini_masa',
    href: '/lini-masa',
    packId: 'core.ensiklopedia',
    match: (path) => {
      const p = cleanPath(path)
      return p === '/lini-masa' || p === '/wiki/lini-masa'
    },
  },
  {
    id: 'data',
    labelKey: 'lens_data',
    href: '/wiki/data',
    packId: 'core.data',
    match: (path) => {
      const p = cleanPath(path)
      return p === '/wiki/data' || p.startsWith('/wiki/data/')
    },
  },
]

export function activeLensForPath(path: string, lenses: readonly KnowledgeLens[] = DEFAULT_KNOWLEDGE_LENSES): KnowledgeLensId | null {
  for (const lens of lenses) {
    if (lens.match(path)) return lens.id
  }
  return null
}
