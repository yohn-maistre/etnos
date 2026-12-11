<script lang="ts">
  // Three single-use invitation links for every member (src/accounts/oauth.ts, /auth/my-invites). The code is shown
  // once, when the link is made; afterwards the list shows only whether each link was used.
  import { Button } from '$lib/components/ui/button/index.js'
  import { Copy, LoaderCircle, UserPlus } from '@lucide/svelte'
  import { request } from '../../lib/api'
  import { m } from '../../paraglide/messages.js'
  type Mine = { left: number; invitations: { id: string; created: number; expires: number; revoked: number; uses: number; maxUses: number }[] }
  let mine = $state<Mine | null>(null),
    made = $state(''),
    busy = $state(false),
    error = $state(''),
    copied = $state(false)
  $effect(() => {
    void request<Mine>('/auth/my-invites').then((r) => (mine = r)).catch(() => {})
  })
  async function make() {
    busy = true
    error = ''
    try {
      made = (await request<{ url: string }>('/auth/my-invites', {})).url
      mine = await request<Mine>('/auth/my-invites')
    } catch (e) {
      error = e instanceof Error ? e.message : m.mi_failed()
    } finally {
      busy = false
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(made)
      copied = true
      setTimeout(() => (copied = false), 2000)
    } catch {}
  }
  const status = (i: Mine['invitations'][number]) => (i.uses >= i.maxUses ? m.mi_used() : i.revoked || i.expires < Date.now() ? m.mi_expired() : m.mi_open())
</script>

{#if mine}<section class="member-invites" aria-labelledby="member-invites-title">
    <h2 id="member-invites-title">{m.mi_title()}</h2>
    <p>{mine.left ? m.mi_left({ n: mine.left }) : m.mi_none_left()}</p>
    {#if made}<div class="member-invites-made">
        <input readonly value={made} aria-label={m.mi_link()} onfocus={(e) => e.currentTarget.select()} />
        <Button variant="outline" size="sm" onclick={copy}><Copy size={15} />{copied ? m.mi_copied() : m.mi_copy()}</Button>
        <a class="member-invites-wa" href={'https://wa.me/?text=' + encodeURIComponent(m.mi_share_text() + ' ' + made)} target="_blank" rel="noopener">WhatsApp</a>
      </div>
      <small>{m.mi_once()}</small>{/if}
    {#if mine.left && !made}<Button onclick={make} disabled={busy}
        >{#if busy}<LoaderCircle size={16} class="animate-spin" />{:else}<UserPlus size={16} />{/if}{m.mi_make()}</Button
      >{/if}
    {#if error}<p role="alert">{error}</p>{/if}
    {#if mine.invitations.length}<ul>
        {#each mine.invitations as i (i.id)}<li>
            <span>{new Date(i.created).toLocaleDateString()}</span><span>{status(i)}</span>
          </li>{/each}
      </ul>{/if}
  </section>{/if}

<style>
  .member-invites { display: grid; gap: 10px; padding: 16px 0; border-top: 1px solid var(--border); }
  .member-invites h2 { margin: 0; font-size: 17px; font-weight: 700; }
  .member-invites p, .member-invites small { margin: 0; font-size: 14.5px; line-height: 1.5; color: var(--muted-foreground); }
  .member-invites :global(button) { justify-self: start; }
  .member-invites-made { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .member-invites-made input { flex: 1 1 220px; min-width: 0; min-height: 36px; padding: 0 10px; border: 1px solid var(--border); border-radius: 10px; background: var(--muted); color: var(--foreground); font: inherit; font-size: 14px; }
  .member-invites-wa { font-size: 14px; font-weight: 600; color: var(--foreground); }
  .member-invites ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 4px; }
  .member-invites li { display: flex; justify-content: space-between; font-size: 14px; color: var(--muted-foreground); }
</style>
