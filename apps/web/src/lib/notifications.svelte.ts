import { m } from '../paraglide/messages.js'
/** Ephemeral feedback only. The activity inbox remains a durable, access-checked record. */
import { readStored, writeStored } from './device-storage.ts'

type Ding = typeof import('@yusufceng1z/ding-svelte')

export const notificationPreferences = $state({
  sound: false,
  activitySound: false,
  messagesSound: false,
  volume: 0.35,
})
const storageKey = 'ui.notifications.v2'

// The toast library loads with the first notice, not with the page (docs/performance.md). NotificationHost mounts
// its viewport once the module is here and calls `toastViewportReady`; a notice waits for that, so the live region
// exists before its text is set and screen readers announce it.
export const toastHost = $state<{ module: Ding | null }>({ module: null })
let loading: Promise<Ding> | null = null
let viewportReady: () => void = () => {}
const viewport = new Promise<void>((resolve) => (viewportReady = resolve))
export const toastViewportReady = () => viewportReady()

function syncSoundFlag() {
  notificationPreferences.sound =
    notificationPreferences.activitySound || notificationPreferences.messagesSound
}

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
  syncSoundFlag()
  toastHost.module?.toast.configure({
    sound: notificationPreferences.sound,
    volume: notificationPreferences.volume,
  })
  try {
    writeStored(
      storageKey,
      JSON.stringify({
        sound: notificationPreferences.sound,
        activitySound: notificationPreferences.activitySound,
        messagesSound: notificationPreferences.messagesSound,
        volume: notificationPreferences.volume,
      }),
    )
  } catch { /* Optional device preference. */ }
}

export function setActivitySound(enabled: boolean) {
  notificationPreferences.activitySound = enabled
  configureNotifications()
}

export function setMessagesSound(enabled: boolean) {
  notificationPreferences.messagesSound = enabled
  configureNotifications()
}

export function restoreNotificationPreferences() {
  try {
    const saved = JSON.parse(readStored(storageKey) ?? 'null')
    if (typeof saved?.activitySound === 'boolean' || typeof saved?.messagesSound === 'boolean') {
      notificationPreferences.activitySound = Boolean(saved.activitySound)
      notificationPreferences.messagesSound = Boolean(saved.messagesSound)
    } else if (typeof saved?.sound === 'boolean') {
      // Migrate older single-switch preference cleanly.
      notificationPreferences.activitySound = saved.sound
      notificationPreferences.messagesSound = saved.sound
    }
    if (typeof saved?.volume === 'number' && Number.isFinite(saved.volume))
      notificationPreferences.volume = Math.max(0, Math.min(1, saved.volume))
  } catch { /* Readable without device storage. */ }
  configureNotifications()
}

/** Play a subtle Web Audio chime for activity or incoming messages when enabled by the reader. */
export function playCue(kind: 'activity' | 'message') {
  const enabled = kind === 'activity' ? notificationPreferences.activitySound : notificationPreferences.messagesSound
  if (!enabled || notificationPreferences.volume <= 0) return
  if (typeof window === 'undefined') return
  if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return
    const ctx = new Ctx()
    const now = ctx.currentTime
    const gain = ctx.createGain()
    const peak = Math.max(0.02, Math.min(0.28, notificationPreferences.volume * 0.25))
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + (kind === 'activity' ? 0.26 : 0.18))
    gain.connect(ctx.destination)

    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(kind === 'activity' ? 587.33 : 523.25, now)
    if (kind === 'activity') osc.frequency.setValueAtTime(880, now + 0.08)
    osc.connect(gain)
    osc.start(now)
    osc.stop(now + (kind === 'activity' ? 0.28 : 0.2))
    osc.onended = () => void ctx.close().catch(() => {})
  } catch { /* Optional browser audio cue. */ }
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
