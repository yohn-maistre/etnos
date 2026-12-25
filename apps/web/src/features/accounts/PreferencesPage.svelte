<script lang="ts">
  import '../../styles/screens/account.css'
  // Pengaturan (/preferences): notifications, appearance, the message vault and the account.
  import { ChevronRight, LogOut } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import * as Card from '$lib/components/ui/card/index.js'
  import { screens } from '../../lib/lazy-screens'
  import { notify } from '../../lib/notifications.svelte'
  import { mutate, work } from '../../lib/busy.svelte'
  import { request, type Auth, type Membership } from '../../lib/api'
  import { m } from '../../paraglide/messages.js'
  import MemberInvites from './MemberInvites.svelte'

  let { auth, memberships, onLogout }: { auth: Auth; memberships: Membership[]; onLogout: () => void } = $props()
  let inviteHandle = $state('')
</script>

<div class="cx-page-head"><h1>{m.shell_nav_settings()}</h1></div>
<Card.Root class="etnos-card etnos-preferences">
  {#if auth.actor}{#await screens.push() then panel}<panel.default />{/await}{/if}
  {#if auth.actor && auth.actor.kind === 'human'}<MemberInvites />{/if}
  {#await screens.appearance() then panel}<panel.default />{/await}
  {#if auth.steward || memberships.some((m) => ['owner', 'moderator'].includes(m.role))}<a class="cx-list-row" href="/dashboard">Dasbor <ChevronRight size={16}/></a>{/if}
  {#await screens.serverData() then panel}<panel.default {auth} />{/await}
  {#await screens.vault() then panel}<panel.default actorId={auth.actor?.id} />{/await}
  <a class="cx-list-row" href="/tentang">
    {m.settings_about()} <ChevronRight size={16} />
  </a>
  <a class="cx-list-row" href="/labs/spaces">
    {m.settings_spaces_lab()} <ChevronRight size={16} />
  </a>
  {#if auth.actor}<div>
      <strong>{auth.actor.name}</strong>
      <p class="cx-hint" style="overflow-wrap:anywhere">
        {auth.actor.did}
      </p>
    </div>
    <p class="cx-hint">
      {m.settings_account_note()}
    </p>
    <Button
      class="cx-button"
      disabled={work.busy}
      onclick={onLogout}
      type="button"
      variant="outline"
    >
      <LogOut size={16} />{m.settings_logout()}
    </Button>
    {#if auth.steward}<form
        class="cx-form"
        onsubmit={(e) => {
          e.preventDefault()
          mutate(async () => {
            await request('/auth/invite', { handle: inviteHandle })
            inviteHandle = ''
            notify(m.settings_invited())
          })
        }}
      >
        <Label>
          {m.settings_invite_label()}
          <Input
            bind:value={inviteHandle}
            placeholder={m.settings_invite_placeholder()}
            required
          />
        </Label>
        <Button
          class="cx-button small"
          disabled={work.busy}
          type="submit"
          variant="outline"
        >
          {m.settings_invite_button()}
        </Button>
      </form>{/if}{:else}<Button
      href="/login"
      class="cx-button primary"
      variant="default"
    >
      {m.shell_login()}
    </Button>{/if}
</Card.Root>
