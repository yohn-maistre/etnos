<script lang="ts">
  // /antrean/<claim>: WhatsApp / invite pass screen in the same 50/50 split-screen grammar as WelcomeDialog.
  // The claim is a capability token checked only against this node (src/accounts/oauth.ts).
  import { ArrowRight, Check, Clock, LoaderCircle, RefreshCw, ShieldCheck } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import BrandWordmark from '../../components/BrandWordmark.svelte'
  import LandscapePrint from '../../components/LandscapePrint.svelte'
  import { chooseWelcomeArtwork } from '../../lib/site-branding'
  import { request } from '../../lib/api'
  import { m } from '../../paraglide/messages.js'

  let { claim }: { claim: string } = $props()
  type ClaimResponse = {
    state: 'pending' | 'approved' | 'used' | 'unknown'
    url?: string
    inviter?: string
    community?: string
  }
  let answer = $state<ClaimResponse | null>(null)
  let busy = $state(false)
  let artFailed = $state(false)
  const artwork = chooseWelcomeArtwork()
  const hostLabel = $derived(typeof location !== 'undefined' ? location.host : 'etnos.space')

  async function check() {
    busy = true
    try {
      answer = await request<ClaimResponse>('/auth/invite-requests/claim', { claim })
    } catch {
      answer = { state: 'unknown' }
    } finally {
      busy = false
    }
  }
  $effect(() => {
    void claim
    void check()
  })
</script>

<div class="invite-split" data-art={!!artwork && !artFailed}>
  <div class="invite-pane">
    <header class="invite-top">
      <a class="invite-brand" href="/" aria-label="etnos">
        <BrandWordmark />
      </a>
    </header>

    <div class="invite-body">
      {#if !answer}
        <div class="invite-loading" role="status">
          <LoaderCircle class="animate-spin" size={22} />
          <p>{m.ic_checking()}</p>
        </div>
      {:else if answer.state === 'approved' && answer.url}
        <div class="invite-status is-ready">
          <ShieldCheck size={15} aria-hidden="true" />
          <span>{m.ic_approved_badge()}</span>
        </div>
        <h1>{m.ic_approved_title()}</h1>
        <p class="invite-lead">
          {#if answer.community}
            {m.ic_invited_by({ host: `${answer.community} · ${hostLabel}` })}
          {:else if answer.inviter}
            {m.ic_invited_by({ host: `${answer.inviter} · ${hostLabel}` })}
          {:else}
            {m.ic_invited_by({ host: hostLabel })}
          {/if}
        </p>

        <div class="invite-pass-card">
          <div class="invite-pass-meta">
            <span class="invite-pass-host">{hostLabel}</span>
            <span class="invite-pass-state">{m.ic_approved()}</span>
          </div>
          <Button class="invite-cta" href={answer.url}>
            <span>{m.ic_join_cta()}</span>
            <ArrowRight size={17} />
          </Button>
        </div>

        <ul class="invite-checks">
          <li><Check size={14} aria-hidden="true" /><span>{m.ic_check_fast()}</span></li>
          <li><Check size={14} aria-hidden="true" /><span>{m.ic_check_rooms()}</span></li>
          <li><Check size={14} aria-hidden="true" /><span>{m.ic_check_control()}</span></li>
        </ul>
      {:else if answer.state === 'pending'}
        <div class="invite-status is-pending">
          <Clock size={15} aria-hidden="true" />
          <span>{m.ic_pending_badge()}</span>
        </div>
        <h1>{m.ic_pending_title()}</h1>
        <p class="invite-lead">{m.ic_pending()}</p>
        <div class="invite-actions">
          <Button class="invite-pill" variant="outline" onclick={check} disabled={busy}>
            <RefreshCw size={15} class={busy ? 'animate-spin' : ''} />
            <span>{m.ic_check()}</span>
          </Button>
          <Button class="invite-pill" variant="ghost" href="/explore">{m.ic_explore_first()}</Button>
        </div>
      {:else}
        <h1>{m.ic_invalid_title()}</h1>
        <p class="invite-lead">{answer.state === 'used' ? m.ic_used() : m.ic_unknown()}</p>
        <div class="invite-actions">
          <Button class="invite-pill" href="/login?mode=signup">{m.ic_request_new()}</Button>
          <Button class="invite-pill" variant="outline" href="/explore">{m.ic_explore_first()}</Button>
        </div>
      {/if}
    </div>
  </div>

  {#if artwork && !artFailed}
    <figure class="invite-art">
      <LandscapePrint {artwork} phoneBand onerror={() => (artFailed = true)} />
      <figcaption>
        <span>{artwork.location}</span>
        <small>{artwork.credit}</small>
      </figcaption>
    </figure>
  {/if}
</div>

<style>
  .invite-split {
    position: fixed;
    inset: 0;
    z-index: 40;
    display: grid;
    grid-template-columns: 1fr 1fr;
    background: var(--reading-surface);
    color: var(--foreground);
    overflow-y: auto;
  }
  .invite-split[data-art='false'] {
    grid-template-columns: 1fr;
  }
  .invite-pane {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 36px 48px 44px;
    min-height: 100dvh;
  }
  .invite-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .invite-brand {
    font-size: 30px;
    font-weight: 850;
    letter-spacing: -0.06em;
    line-height: 1;
    color: var(--foreground);
    text-decoration: none;
  }
  .invite-brand :global(span) {
    color: var(--brand);
  }
  .invite-body {
    margin: auto 0;
    max-width: 420px;
    display: grid;
    gap: 16px;
    padding: 32px 0;
  }
  .invite-loading {
    display: flex;
    align-items: center;
    gap: 12px;
    color: var(--muted-foreground);
    font-size: 15px;
  }
  .invite-loading p {
    margin: 0;
  }
  .invite-status {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    justify-self: start;
    padding: 5px 12px;
    border-radius: 999px;
    font-size: 12.5px;
    font-weight: 600;
    background: var(--muted);
    color: var(--foreground);
  }
  .invite-status.is-ready {
    background: color-mix(in srgb, var(--brand) 14%, var(--background));
    color: var(--foreground);
  }
  .invite-status :global(svg) {
    color: var(--brand);
  }
  .invite-body h1 {
    margin: 0;
    font-size: clamp(28px, 3vw, 38px);
    font-weight: 780;
    line-height: 1.14;
    letter-spacing: -0.04em;
    text-wrap: balance;
  }
  .invite-lead {
    margin: 0;
    font-size: 15.5px;
    line-height: 1.55;
    color: var(--muted-foreground);
  }
  .invite-pass-card {
    display: grid;
    gap: 14px;
    padding: 18px;
    border-radius: 18px;
    border: 1px solid var(--border);
    background: var(--card);
    margin-top: 6px;
  }
  .invite-pass-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 13px;
  }
  .invite-pass-host {
    font-weight: 650;
    color: var(--foreground);
  }
  .invite-pass-state {
    color: var(--muted-foreground);
  }
  .invite-pass-card :global(.invite-cta) {
    width: 100%;
    min-height: 48px;
    border-radius: 999px;
    justify-content: space-between;
    padding-inline: 22px;
    font-size: 15px;
    font-weight: 620;
  }
  .invite-checks {
    list-style: none;
    margin: 8px 0 0;
    padding: 0;
    display: grid;
    gap: 9px;
  }
  .invite-checks li {
    display: flex;
    align-items: center;
    gap: 9px;
    font-size: 13.5px;
    color: var(--muted-foreground);
  }
  .invite-checks li :global(svg) {
    flex: none;
    color: var(--brand);
  }
  .invite-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 8px;
  }
  .invite-actions :global(.invite-pill) {
    min-height: 44px;
    border-radius: 999px;
    padding-inline: 20px;
  }
  .invite-art {
    position: relative;
    margin: 0;
    min-height: 100dvh;
    background: var(--reading-surface);
    overflow: hidden;
  }
  .invite-art :global(img) {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .invite-art figcaption {
    position: absolute;
    inset: auto 0 0;
    padding: 64px 24px 20px;
    background: linear-gradient(
      to top,
      color-mix(in srgb, var(--image-scrim) 78%, transparent),
      color-mix(in srgb, var(--image-scrim) 34%, transparent) 55%,
      transparent
    );
    color: var(--image-ink);
  }
  .invite-art figcaption > span {
    display: block;
    font-size: 13px;
    font-weight: 650;
  }
  .invite-art figcaption small {
    display: block;
    margin-top: 3px;
    font-size: 10.5px;
    opacity: 0.85;
  }

  @media (max-width: 767px) {
    .invite-split {
      grid-template-columns: 1fr;
      grid-template-rows: 120px 1fr;
    }
    .invite-art {
      order: -1;
      min-height: 120px;
      height: 120px;
    }
    .invite-art figcaption {
      padding: 36px 16px 10px;
    }
    .invite-art figcaption small {
      display: none;
    }
    .invite-pane {
      min-height: 0;
      padding: 20px 20px 36px;
      justify-content: flex-start;
    }
    .invite-body {
      margin: 24px 0 0;
      padding: 0;
    }
  }
</style>
