<script lang="ts">
  import '../../styles/screens/offering.css'
  import '../../styles/screens/cover-wash.css'
  import { m } from '../../paraglide/messages.js'
  import { intlLocale } from '../../lib/i18n.ts'
  import { ShoppingBag, MapPin, MessageCircle, Settings2, QrCode } from '@lucide/svelte'
  import { request, type Post, type Community } from '../../lib/api'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'

  let {
    post,
    community,
    loggedIn = false,
    onUpdated,
    onError,
  }: {
    post: Post
    community?: Community
    loggedIn?: boolean
    onUpdated: (post: Post) => void
    onError: (message: string) => void
  } = $props()

  let editing = $state(false),
    busy = $state(false),
    price = $state(''),
    unit = $state(''),
    status = $state('open'),
    expiry = $state(''),
    error = $state(''),
    showTag = $state(false)

  const o = $derived(post.offering)
  const inlineIds = $derived(post.content?.inlineMedia?.ids ?? [])
  const photo = $derived((post.media ?? []).find((item) => !inlineIds.includes(item.id)) ?? null)
  const labels: Record<string, string> = {
    open: m.oc_open(),
    paused: m.oc_paused(),
    fulfilled: m.oc_fulfilled(),
    expired: m.oc_ended(),
    withdrawn: m.oc_withdrawn(),
  }
  const priceText = $derived(
    !o
      ? ''
      : o.price === null
        ? o.kind === 'request'
          ? m.oc_open_budget()
          : m.oc_negotiable()
        : o.price === 0
          ? m.oc_free()
          : new Intl.NumberFormat(intlLocale(), {
              style: 'currency',
              currency: o.currency,
              maximumFractionDigits: 0,
            }).format(o.price),
  )
  const tagItem = $derived(
    o
      ? {
          id: post.id,
          title: post.content?.title || post.text.slice(0, 72),
          maker: post.author.name,
          communityTitle: community?.title,
          place: o.place?.title ?? null,
          priceText,
          unit: o.unit,
        }
      : null,
  )

  function open() {
    if (!o) return
    price = o.price === null ? '' : String(o.price)
    unit = o.unit
    status = o.status === 'expired' ? 'open' : o.status
    expiry = o.expiresAt ? new Date(o.expiresAt).toLocaleDateString('en-CA') : ''
    editing = true
    error = ''
  }

  async function save() {
    if (!o || busy) return
    busy = true
    error = ''
    try {
      const result = await request<Post>('/v1/offerings/' + post.id + '/edit', {
        revision: o.revision,
        price: String(price ?? '').trim() ? Number(price) : null,
        unit,
        status,
        expiresAt: expiry ? new Date(expiry + 'T23:59:00').getTime() : null,
        requestKey: crypto.randomUUID(),
      })
      onUpdated(result)
      editing = false
    } catch (e) {
      error = e instanceof Error ? e.message : m.oc_save_failed()
      onError(error)
    } finally {
      busy = false
    }
  }
</script>

{#if o}
  {#if photo}
    <aside class="offering-cover cover-wash" aria-label={o.kind === 'offer' ? m.oc_offer() : m.oc_need()}>
      <div class="cover-wash-art" aria-hidden="true">
        <img src={photo.url} alt={photo.alt || post.content?.title || ''} loading="lazy" decoding="async" />
      </div>
      <div class="cover-wash-body offering-cover-body">
        <div class="offering-caption">
          <span class="offering-pill"><ShoppingBag size={13} aria-hidden="true" />{o.kind === 'offer' ? m.oc_offering() : m.oc_seeking()}</span>
          <span class="offering-pill" class:offering-closed={o.status !== 'open'}>{labels[o.status]}</span>
        </div>
        <div class="offering-terms">
          <strong>{priceText}</strong>
          {#if o.unit}<span>· {o.unit}</span>{/if}
        </div>
        <div class="offering-cover-meta">
          {#if o.place}<a class="offering-place" href={'/wiki/' + o.place.id}><MapPin size={13} aria-hidden="true" />{o.place.title}</a>{/if}
          {#if o.expiresAt}<small>{m.oc_valid_until({ date: new Date(o.expiresAt).toLocaleDateString(intlLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) })}</small>{/if}
        </div>
        <div class="offering-actions">
          {#if o.canContact}
            <Button variant="outline" href={community?.visibility === 'public' ? '/messages?to=' + post.author_id : '/square/' + post.id + '#reply'}>
              <MessageCircle size={15} />{community?.visibility === 'public' ? m.oc_contact() : m.oc_discuss()}
            </Button>
          {:else if !loggedIn && o.status === 'open'}
            <Button variant="outline" href={'/login?returnTo=' + encodeURIComponent(community?.visibility === 'public' ? '/messages?to=' + post.author_id : '/square/' + post.id)}>
              {m.oc_login()}
            </Button>
          {/if}
          {#if o.kind === 'offer' && community?.visibility === 'public'}
            <Button variant="outline" onclick={() => (showTag = true)}>
              <QrCode size={15} />{m.oc_tag()}
            </Button>
          {/if}
          {#if o.canManage}
            <Button variant="ghost" onclick={open}>
              <Settings2 size={15} />{m.oc_manage()}
            </Button>
          {/if}
        </div>
      </div>
    </aside>
  {:else}
    <aside class="offering-card" aria-label={o.kind === 'offer' ? m.oc_offer() : m.oc_need()}>
      <div class="offering-caption">
        <span><ShoppingBag size={14} />{o.kind === 'offer' ? m.oc_offering() : m.oc_seeking()}</span>
        <span class:offering-closed={o.status !== 'open'}>{labels[o.status]}</span>
      </div>
      <div class="offering-terms"><strong>{priceText}</strong>{#if o.unit}<span>· {o.unit}</span>{/if}</div>
      {#if o.place}<a class="offering-place" href={'/wiki/' + o.place.id}><MapPin size={13} />{o.place.title}</a>{/if}
      {#if o.expiresAt}<small>{m.oc_valid_until({ date: new Date(o.expiresAt).toLocaleDateString(intlLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) })}</small>{/if}
      <div class="offering-actions">
        {#if o.canContact}
          <Button variant="outline" href={community?.visibility === 'public' ? '/messages?to=' + post.author_id : '/square/' + post.id + '#reply'}>
            <MessageCircle size={15} />{community?.visibility === 'public' ? m.oc_contact() : m.oc_discuss()}
          </Button>
        {:else if !loggedIn && o.status === 'open'}
          <Button variant="outline" href={'/login?returnTo=' + encodeURIComponent(community?.visibility === 'public' ? '/messages?to=' + post.author_id : '/square/' + post.id)}>
            {m.oc_login()}
          </Button>
        {/if}
        {#if o.kind === 'offer' && community?.visibility === 'public'}
          <Button variant="outline" onclick={() => (showTag = true)}>
            <QrCode size={15} />{m.oc_tag()}
          </Button>
        {/if}
        {#if o.canManage}
          <Button variant="ghost" onclick={open}>
            <Settings2 size={15} />{m.oc_manage()}
          </Button>
        {/if}
      </div>
    </aside>
  {/if}

  {#if editing}
    <form
      class="offering-editor offering-editor-panel"
      onsubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <label for={'offering-price-' + post.id}>{o.kind === 'request' ? m.oc_budget() : m.oc_price()}</label>
      <Input id={'offering-price-' + post.id} type="number" min="0" step="1" bind:value={price} placeholder={m.oc_optional()} disabled={busy} />
      <label for={'offering-unit-' + post.id}>{m.oc_unit()}</label>
      <Input id={'offering-unit-' + post.id} bind:value={unit} maxlength={60} placeholder={m.oc_unit_placeholder()} disabled={busy} />
      <label for={'offering-status-' + post.id}>Status</label>
      <select id={'offering-status-' + post.id} bind:value={status} disabled={busy}>
        <option value="open">{m.oc_open()}</option>
        <option value="paused">{m.oc_paused()}</option>
        <option value="fulfilled">{m.oc_fulfilled()}</option>
      </select>
      <label for={'offering-expiry-' + post.id}>{m.oc_valid_until_label()}</label>
      <Input id={'offering-expiry-' + post.id} type="date" bind:value={expiry} disabled={busy} />
      {#if error}<p role="alert">{error}</p>{/if}
      <div class="offering-actions">
        <Button type="submit" disabled={busy}>{m.oc_save()}</Button>
        <Button variant="ghost" disabled={busy} onclick={() => (editing = false)}>{m.common_cancel()}</Button>
      </div>
    </form>
  {/if}
{/if}

{#if showTag && tagItem}
  {#await import('./KartuAsalModal.svelte') then mod}
    <mod.default item={tagItem} onClose={() => (showTag = false)} />
  {/await}
{/if}
