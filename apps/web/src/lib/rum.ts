/** Sampled (10%) anonymous mobile performance beacon (LCP, INP, boot time). */
export function startRumBeacon() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || !('sendBeacon' in navigator)) return
  if (Math.random() >= 0.1) return
  let lcpMs = 0
  let inpMs = 0
  let sent = false
  const bootMs = Math.round(performance.now())
  const route = location.pathname
  const observe = (type: string, cb: (list: PerformanceObserverEntryList) => void) => {
    try {
      const obs = new PerformanceObserver(cb)
      obs.observe({ type, buffered: true } as PerformanceObserverInit)
    } catch {
      // Unsupported observer type on older browsers.
    }
  }
  observe('largest-contentful-paint', (list) => {
    const last = list.getEntries().at(-1)
    if (last) lcpMs = Math.max(lcpMs, Math.round(last.startTime))
  })
  observe('event', (list) => {
    for (const entry of list.getEntries()) {
      if (entry.duration > inpMs) inpMs = Math.round(entry.duration)
    }
  })
  const flush = () => {
    if (sent) return
    sent = true
    const payload = JSON.stringify({
      route,
      ...(lcpMs ? { lcpMs } : {}),
      ...(inpMs ? { inpMs } : {}),
      bootMs,
    })
    navigator.sendBeacon('/v1/ops/rum', new Blob([payload], { type: 'application/json' }))
  }
  addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush()
  })
  addEventListener('pagehide', flush, { once: true })
}
