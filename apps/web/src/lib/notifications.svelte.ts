import { m } from '../paraglide/messages.js'
/** Ephemeral feedback only. The activity inbox remains a durable, access-checked record. */
import { readStored, writeStored } from './device-storage.ts'

type Ding = typeof import('@yusufceng1z/ding-svelte')

export const notificationPreferences = $state({ sound: false, volume: 0.35 })
const storageKey = 'ui.notifications.v2'

// The toast library loads with the first notice, not with the page (docs/performance.md). NotificationHost mounts
// its viewport once the module is here and calls `toastViewportReady`; a notice waits for that, so the live region
// exists before its text is set and screen readers announce it.
export const toastHost = $state<{ module: Ding | null }>({ module: null })
let loading: Promise<Ding> | null = null
let viewportReady: () => void = () => {}
const viewport = new Promise<void>((resolve) => (viewportReady = resolve))
export const toastViewportReady = () => viewportReady()

function ding(): Promise<Ding> {
  loading ??= import('@yusufceng1z/ding-svelte').then((module) => {
    toastHost.module = module
    module.toast.configure({ sound: notificationPreferences.sound, volume: notificationPreferences.volume })
    return module
  }, (error) => {
    loading = null
    throw error
  })
  return loading.then(async (module) => {
    await viewport
    return module
  })
}

export function configureNotifications() {
  toastHost.module?.toast.configure({
    sound: notificationPreferences.sound,
    volume: notificationPreferences.volume,
  })
  try {
    writeStored(storageKey, JSON.stringify(notificationPreferences))
  } catch { /* Optional device preference. */ }
}

export function restoreNotificationPreferences() {
  try {
    const saved = JSON.parse(readStored(storageKey) ?? 'null')
    if (typeof saved?.sound === 'boolean') notificationPreferences.sound = saved.sound
    if (typeof saved?.volume === 'number' && Number.isFinite(saved.volume))
      notificationPreferences.volume = Math.max(0, Math.min(1, saved.volume))
  } catch { /* Readable without device storage. */ }
  configureNotifications()
}

// Keep all callers on one host. Do not toast background reads, initial inbox history,
// or field validation; those retain their contextual states and announcements.
const show = (send: (module: Ding) => unknown) => void ding().then(send, () => {})
export const notify = (title: string) => show(({ toast }) => toast.success(title))
export const notifyInfo = (title: string) => show(({ toast }) => toast.info(title))
export const notifyError = (error: unknown) => {
  const title = error instanceof Error ? error.message : typeof error === 'string' ? error : m.nt_failed()
  show(({ toast }) => toast.error(title))
}
export const dismissNotifications = () => toastHost.module?.toast.dismiss(undefined, { immediate: true })
