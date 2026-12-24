export type BootSignal = 'sky' | 'news' | 'jejak' | 'composer' | 'fonts'

const ready = $state<Record<BootSignal, boolean>>({
  sky: false,
  news: false,
  jejak: false,
  composer: false,
  fonts: typeof document === 'undefined' || !document.fonts?.ready,
})

if (typeof document !== 'undefined' && document.fonts?.ready) {
  void document.fonts.ready.then(
    () => {
      ready.fonts = true
    },
    () => {
      ready.fonts = true
    },
  )
}

export const bootReady = {
  get sky() {
    return ready.sky
  },
  get news() {
    return ready.news
  },
  get jejak() {
    return ready.jejak
  },
  get composer() {
    return ready.composer
  },
  get fonts() {
    return ready.fonts
  },
  mark(signal: BootSignal) {
    if (!ready[signal]) ready[signal] = true
  },
}
