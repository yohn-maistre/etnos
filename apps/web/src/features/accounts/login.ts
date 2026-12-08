// Starts sign-in or sign-up at the identity provider (src/accounts/oauth.ts) and words what went wrong.
import { request } from '../../lib/api'
import { m } from '../../paraglide/messages.js'

export type LoginMode = 'login' | 'signup'

/** Asks the node for the provider's address and goes there. `authSearch` is the query of /login, which can carry
 * the page to return to. */
export async function startLogin(
  { mode, invitation, provider, ageConfirmed, handle, publishing, authSearch }:
  { mode: LoginMode; invitation: string; provider?: 'host' | 'bluesky'; ageConfirmed: boolean; handle: string; publishing: boolean; authSearch: string },
) {
  const result = await request<{ authorizationUrl: string }>(
    '/auth/start',
    {
      mode,
      ...(mode === 'signup'
        ? { invitation, ageConfirmed, ...(provider === 'host' ? { provider: 'host' } : {}) }
        : { handle: handle.trim(), publishing }),
      returnTo:
        new URLSearchParams(authSearch).get('returnTo') ||
        (mode === 'signup' ? '/mulai' : '/'),
    },
  )
  location.assign(result.authorizationUrl)
}

/** The sentence the sign-in dialog shows for a failed start. */
export function loginError(mode: LoginMode, e: unknown) {
  const status = (e as { status?: number })?.status
  return mode === 'login' && status === 403
    ? m.app_login_not_registered()
    : mode === 'login' && status === 400
      ? m.app_login_handle_missing()
      : e instanceof Error ? e.message : m.app_login_failed()
}
