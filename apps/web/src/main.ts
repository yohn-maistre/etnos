// First, so that the interface language is settled before any module reads a message.
import { startLocale } from './lib/i18n.ts'
import { mount } from 'svelte'
import '@fontsource-variable/geist'
import './styles/geist-serif.css'
import './styles/ui.css'
import './styles/conversation.css'
import './styles/november.css'
import './styles/commons-next.css'
import App from './App.svelte'
import './styles/friends-pass.css'
import './styles/agents.css'
import './styles/refinement.css'
import './styles/navigation-refinement.css'
import './styles/living-commons.css'
import './styles/commons-polish.css'
import './styles/feedback.css'
import './styles/reading-pass.css'
import './styles/welcome.css'
import './styles/offering.css'
import './styles/writing.css'
import './styles/shell-sorotan.css'
import './styles/steward-interaction.css'
import './styles/consistency.css'
import './styles/knowledge-layers.css'
import './styles/cover-wash.css'
import './styles/context-hierarchy.css'
import './styles/main-pages.css'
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
}
