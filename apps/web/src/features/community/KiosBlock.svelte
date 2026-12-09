<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  // The Kios of a person or a lembaga (the internal note "one-page-system" §7): their open offers in public
  // communities as a compact block, with contact by Pesan or a WhatsApp link the seller sets. No checkout and no
  // payment. Whoever may open it sees the switch; opening shows the house rules first.
  import { ShoppingBag, MapPin, MessageCircle, ArrowUpRight, QrCode } from '@lucide/svelte'
  import * as Dialog from '$lib/components/ui/dialog/index.js'
  import { Switch } from '$lib/components/ui/switch/index.js'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import { request, type Post } from '../../lib/api'
  import { offerTitle, offerPrice, whatsappLink, type KiosOwner, type KiosView } from './kios'

  let { owner, inline = false, onCreate }: { owner: KiosOwner; inline?: boolean; onCreate?: () => void } = $props()
  const uid = $props.id()
  let kios = $state<KiosView | null>(null),
    rulesOpen = $state(false),
    whatsapp = $state(''),
    busy = $state(false),
    problem = $state(''),
    tagPost = $state<Post | null>(null)

  $effect(() => {
    const o = owner,
      abort = new AbortController()
    kios = null
    request<{ kios: KiosView | null }>('/v1/kios/' + o.kind + '/' + encodeURIComponent(o.id), undefined, abort.signal, true)
      .then((r) => {
        if (!abort.signal.aborted) kios = r.kios
      })
      .catch(() => {})
    return () => abort.abort()
  })
  async function save(body: Record<string, unknown>) {
    if (busy) return
    busy = true
    problem = ''
    try {
      kios = (await request<{ kios: KiosView }>('/v1/kios', { ownerKind: owner.kind, ownerId: owner.id, ...body })).kios
      rulesOpen = false
    } catch (e) {
      problem = e instanceof Error ? e.message : m.common_not_saved()
    } finally {
      busy = false
    }
  }
  function toggle(on: boolean) {
    if (on) {
      whatsapp = kios?.whatsapp ? '+' + kios.whatsapp : ''
      problem = ''
      rulesOpen = true
    } else void save({ open: false })
  }
  const visible = $derived(!!kios && (kios.canManage || kios.items.length > 0))
  const tagItem = $derived(
    tagPost?.offering && kios
      ? {
          id: tagPost.id,
          title: offerTitle(tagPost),
          maker: tagPost.author?.name || kios.owner.title,
          communityTitle: owner.kind === 'group' ? kios.owner.title : undefined,
          place: tagPost.offering.place?.title ?? null,
          priceText: offerPrice(tagPost.offering),
          unit: tagPost.offering.unit,
        }
      : null,
  )
</script>

{#if kios && visible}
  <section class="kios" class:inline aria-labelledby={uid + '-title'}>
    <div class="kios-head">
      <h2 id={uid + '-title'}><ShoppingBag size={16} aria-hidden="true" />{m.kios_title()}</h2>
      {#if kios.canManage}<label class="kios-switch"><span>{kios.open ? m.kios_open() : m.kios_closed()}</span><Switch checked={kios.open} disabled={busy} aria-label={m.kios_open_label()} onCheckedChange={toggle} /></label>{/if}
    </div>
    {#if kios.open}
      {#if kios.items.length}<ul class="kios-items">
          {#each kios.items as p (p.id)}{#if p.offering}<li class="kios-item-row">
              <a href={'/square/' + p.id}>
                <strong>{offerTitle(p)}</strong>
                <span class="kios-terms">{offerPrice(p.offering)}{#if p.offering.unit}{' · '}{p.offering.unit}{/if}</span>
                {#if p.offering.place}<span class="kios-place"><MapPin size={12} aria-hidden="true" />{p.offering.place.title}</span>{/if}
              </a>
              {#if p.offering.kind === 'offer'}
                <button
                  type="button"
                  class="kios-qr"
                  aria-label={m.kios_qr_for({ title: offerTitle(p) })}
                  title={m.oc_tag()}
                  onclick={() => (tagPost = p)}
                >
                  <QrCode size={15} aria-hidden="true" />
                </button>
              {/if}
            </li>{/if}{/each}
        </ul>
      {:else}<p class="kios-note">{m.kios_none()}</p>{/if}
      <div class="kios-contact">
        {#if owner.kind === 'actor' && !kios.canManage}<Button variant="outline" size="sm" href={'/messages?to=' + encodeURIComponent(owner.id)}><MessageCircle size={15} />{m.profile_message()}</Button>{/if}
        {#if kios.whatsapp}<Button variant="outline" size="sm" href={whatsappLink(kios.whatsapp, kios.owner.title)} target="_blank" rel="noreferrer">WhatsApp<ArrowUpRight size={14} /></Button>{/if}
        {#if kios.canManage && onCreate}<Button variant="ghost" size="sm" onclick={onCreate}>{m.kios_create()}</Button>{/if}
      </div>
      <p class="kios-foot">{m.kios_foot()}</p>
    {:else if kios.canManage}<p class="kios-note">{m.kios_open_hint()}</p>{/if}
    {#if problem && !rulesOpen}<p class="kios-note" role="alert">{problem}</p>{/if}
  </section>
{/if}

{#if tagItem}
  {#await import('./KartuAsalModal.svelte') then mod}
    <mod.default item={tagItem} onClose={() => (tagPost = null)} />
  {/await}
{/if}

<Dialog.Root bind:open={rulesOpen}>
  <Dialog.Content class="platform-dialog">
    <Dialog.Header>
      <Dialog.Title>{m.kios_open_label()}</Dialog.Title>
      <Dialog.Description>{m.kios_dialog_text()}</Dialog.Description>
    </Dialog.Header>
    <form class="kios-form" onsubmit={(e) => { e.preventDefault(); void save({ open: true, acceptRules: true, whatsapp: whatsapp.trim() }) }}>
      <div class="kios-rules">
        <h3>{m.kios_rules()}</h3>
        <ul>{#each kios?.rules ?? [] as r (r.key)}<li>{r.label}</li>{/each}</ul>
        <p>{m.kios_rules_note()}</p>
      </div>
      <Label for={uid + '-wa'}>{m.kios_whatsapp()}</Label>
      <Input id={uid + '-wa'} type="tel" inputmode="tel" autocomplete="tel" bind:value={whatsapp} placeholder="0812 3456 7890" maxlength={20} />
      {#if problem}<p class="kios-note" role="alert">{problem}</p>{/if}
      <div class="kios-actions">
        <Button type="button" variant="ghost" onclick={() => (rulesOpen = false)}>{m.common_cancel()}</Button>
        <Button type="submit" disabled={busy}>{m.kios_agree()}</Button>
      </div>
    </form>
  </Dialog.Content>
</Dialog.Root>

<style>
  .kios { display: grid; gap: 10px; min-width: 0; }
  .kios.inline { padding: 18px var(--gutter, 24px) 20px; border-bottom: 1px solid var(--border); }
  @media (min-width: 1360px) { .kios.inline { display: none; } }
  .kios-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .kios h2 { display: inline-flex; align-items: center; gap: 6px; margin: 0; font-size: 14px; font-weight: 650; }
  .kios-switch { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted-foreground); cursor: pointer; }
  .kios-items { display: grid; margin: 0; padding: 0; list-style: none; }
  .kios-items li + li { border-top: 1px solid var(--border); }
  .kios-item-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .kios-items a { flex: 1; min-width: 0; display: grid; gap: 2px; padding: 9px 0; color: inherit; text-decoration: none; }
  .kios-items strong { font-size: 14.5px; font-weight: 650; line-height: 1.3; overflow-wrap: anywhere; }
  .kios-items a:hover strong { text-decoration: underline; text-underline-offset: 3px; }
  .kios-qr { flex: none; display: inline-grid; place-items: center; width: 34px; height: 34px; border: 1px solid var(--border); border-radius: var(--r-pill); background: transparent; color: var(--muted-foreground); cursor: pointer; transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease; }
  .kios-qr:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); color: var(--foreground); border-color: color-mix(in oklab, var(--foreground) 18%, transparent); }
  .kios-qr:focus-visible { outline: 2px solid var(--ring, var(--brand)); outline-offset: 2px; }
  .kios-terms { font-size: 13.5px; font-variant-numeric: tabular-nums; }
  .kios-place { display: inline-flex; align-items: center; gap: 4px; font-size: 13px; color: var(--muted-foreground); }
  .kios-contact { display: flex; flex-wrap: wrap; gap: 6px; }
  .kios-note, .kios-foot { margin: 0; font-size: 13.5px; line-height: 1.45; color: var(--muted-foreground); }
  .kios-foot { font-size: 12.5px; }
  .kios-form { display: grid; gap: 10px; }
  .kios-rules { display: grid; gap: 6px; padding: 14px; border-radius: var(--r-card); background: color-mix(in oklab, var(--foreground) 3%, transparent); }
  .kios-rules h3 { margin: 0; font-size: 14.5px; font-weight: 700; }
  .kios-rules ul { display: grid; gap: 4px; margin: 0; padding-left: 18px; list-style: disc; font-size: 14.5px; line-height: 1.45; }
  .kios-rules p { margin: 0; font-size: 13.5px; color: var(--muted-foreground); }
  .kios-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
</style>
