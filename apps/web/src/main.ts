// First, so that the interface language is settled before any module reads a message.
import { startLocale } from './lib/i18n.ts'
import { mount } from 'svelte'
import '@fontsource-variable/geist'
import './styles/geist-serif.css'
import './styles/base.css'
import './styles/core.css'
import App from './App.svelte'
import { restoreAppearance } from './lib/appearance.svelte'
import { observeScrollbarActivity } from './lib/scrollbar-activity'
import { enableSidewaysScroll } from './lib/horizontal-scroll'
import { restoreNotificationPreferences } from './lib/notifications.svelte'
startLocale()
restoreAppearance()
enableSidewaysScroll()
restoreNotificationPreferences()
const stopScrollbarActivity = observeScrollbarActivity()
import.meta.hot?.dispose(stopScrollbarActivity)
if (location.pathname === '/recover-messages') {
  void import('./features/accounts/RecoveryPage.svelte').then(({ default: Recovery }) =>
    mount(Recovery, { target: document.getElementById('app')! }),
  )
} else {
  // Text rendered by the server for crawlers and readers without JavaScript.
  document.querySelector('#app > [data-prerender]')?.remove()
  mount(App, { target: document.getElementById('app')! })
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    void navigator.serviceWorker.register('/sw.js').catch(() => {})
  }
  const bootRum = () => void import('./lib/rum.ts').then((mod) => mod.startRumBeacon())
  if ('requestIdleCallback' in window) {
    ;(window as Window & { requestIdleCallback: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback(bootRum, { timeout: 3000 })
  } else {
    setTimeout(bootRum, 2500)
  }
}
