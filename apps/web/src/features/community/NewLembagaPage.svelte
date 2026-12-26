<script lang="ts">
  // 15-second split-screen Lembaga creation (/lembaga/baru).
  // Features live Situs preview badge + quiet collapsed self-hosting disclosure (Pakai server sendiri).
  import {
    ArrowLeft,
    ArrowRight,
    BookOpen,
    Building2,
    Check,
    ChevronDown,
    EyeOff,
    Globe,
    Layers,
    LoaderCircle,
    Server,
    Users,
  } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import BrandWordmark from '../../components/BrandWordmark.svelte'
  import { request, type Auth } from '../../lib/api'
  import { m } from '../../paraglide/messages.js'

  let {
    auth,
    navigate,
  }: {
    auth: Auth
    navigate: (href: string) => void
  } = $props()

  let title = $state('')
  let description = $state('')
  let kind = $state<'institution' | 'collective'>('institution')
  let visibility = $state<'public' | 'hidden-private'>('public')
  let hostingOpen = $state(false)
  let busy = $state(false)
  let error = $state('')

  const situsSlug = $derived.by(() => {
    const clean = title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 20)
      .replace(/-+$/, '')
    return clean || 'nama'
  })

  const previewTitle = $derived(title.trim() || m.create_lemb_preview_sample_name())
  const previewDesc = $derived(description.trim() || m.create_lemb_preview_sample_desc())
  const previewInitials = $derived(
    (title.trim() || 'L')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('') || 'L',
  )
  const canSubmit = $derived(!!auth.actor && title.trim().length >= 2 && description.trim().length >= 4 && !busy)

  async function submit(e: SubmitEvent) {
    e.preventDefault()
    if (!canSubmit) return
    busy = true
    error = ''
    try {
      const g = await request<{ id: string }>('/v1/groups', {
        title: title.trim(),
        description: description.trim(),
        kind,
        visibility,
      })
      navigate('/groups/' + g.id)
    } catch (err) {
      error = err instanceof Error ? err.message : m.fp_failed()
    } finally {
      busy = false
    }
  }
</script>

<div class="lemb-split">
  <section class="lemb-pane">
    <header class="lemb-top">
      <a class="lemb-brand" href="/" aria-label="etnos"><BrandWordmark /></a>
      <Button variant="ghost" size="sm" class="lemb-back" href="/groups">
        <ArrowLeft size={15} />
        <span>{m.create_back()}</span>
      </Button>
    </header>

    <div class="lemb-body">
      <h1>{m.create_lemb_page_title()}</h1>
      <p class="lemb-sub">{m.create_lemb_subtitle()}</p>

      {#if !auth.actor}
        <div class="lemb-signin">
          <p>{m.create_signin_needed()}</p>
          <Button class="lemb-pill-submit" href="/login">{m.shell_login()}</Button>
        </div>
      {:else}
        <form class="lemb-form" onsubmit={submit}>
          <div class="lemb-field">
            <label for="lemb-title">{m.create_lemb_name_label()}</label>
            <Input
              id="lemb-title"
              bind:value={title}
              maxlength={100}
              placeholder={m.create_lemb_name_placeholder()}
              required
            />
          </div>

          <div class="lemb-field">
            <span class="lemb-label">{m.create_lemb_kind_label()}</span>
            <div class="lemb-pills">
              <button
                type="button"
                class="lemb-pill"
                aria-pressed={kind === 'institution'}
                onclick={() => (kind = 'institution')}
              >
                <Building2 size={14} aria-hidden="true" />
                <span>{m.create_lemb_kind_institution()}</span>
                {#if kind === 'institution'}<Check size={13} aria-hidden="true" />{/if}
              </button>
              <button
                type="button"
                class="lemb-pill"
                aria-pressed={kind === 'collective'}
                onclick={() => (kind = 'collective')}
              >
                <Users size={14} aria-hidden="true" />
                <span>{m.create_lemb_kind_collective()}</span>
                {#if kind === 'collective'}<Check size={13} aria-hidden="true" />{/if}
              </button>
            </div>
          </div>

          <div class="lemb-field">
            <label for="lemb-desc">{m.create_lemb_desc_label()}</label>
            <Textarea
              id="lemb-desc"
              bind:value={description}
              rows={3}
              maxlength={300}
              placeholder={m.create_lemb_desc_placeholder()}
              required
            />
          </div>

          <div class="lemb-field">
            <span class="lemb-label">{m.create_lemb_vis_label()}</span>
            <div class="lemb-pills">
              <button
                type="button"
                class="lemb-pill"
                aria-pressed={visibility === 'public'}
                onclick={() => (visibility = 'public')}
              >
                <Globe size={14} aria-hidden="true" />
                <span>{m.create_lemb_vis_public()}</span>
              </button>
              <button
                type="button"
                class="lemb-pill"
                aria-pressed={visibility === 'hidden-private'}
                onclick={() => (visibility = 'hidden-private')}
              >
                <EyeOff size={14} aria-hidden="true" />
                <span>{m.create_lemb_vis_hidden()}</span>
              </button>
            </div>
            <p class="lemb-hint">
              {visibility === 'public' ? m.create_lemb_vis_public_note() : m.create_lemb_vis_hidden_note()}
            </p>
          </div>

          <div class="lemb-disclosure">
            <button
              type="button"
              class="lemb-disclosure-trigger"
              aria-expanded={hostingOpen}
              onclick={() => (hostingOpen = !hostingOpen)}
            >
              <span class="lemb-disclosure-left">
                <Server size={15} aria-hidden="true" />
                <span>{m.create_lemb_hosting_toggle()}</span>
              </span>
              <ChevronDown size={16} class={hostingOpen ? 'is-open' : ''} aria-hidden="true" />
            </button>
            {#if hostingOpen}
              <div class="lemb-disclosure-body">
                <p>{m.create_lemb_hosting_body()}</p>
                <a class="lemb-disclosure-link" href="/preferences">{m.create_lemb_hosting_link()}</a>
              </div>
            {/if}
          </div>

          {#if error}
            <p class="lemb-error" role="alert">{error}</p>
          {/if}

          <Button type="submit" class="lemb-pill-submit" disabled={!canSubmit}>
            {#if busy}<LoaderCircle size={16} class="animate-spin" />{/if}
            <span>{busy ? m.create_lemb_submitting() : m.create_lemb_submit()}</span>
            {#if !busy}<ArrowRight size={16} />{/if}
          </Button>
        </form>
      {/if}
    </div>
  </section>

  <aside class="lemb-preview-pane" aria-label={m.create_comm_preview_note()}>
    <div class="lemb-preview-stage">
      <div class="lemb-preview-card">
        <div class="lemb-preview-head">
          <span class="lemb-monogram" aria-hidden="true">{previewInitials}</span>
          <div class="lemb-preview-meta">
            <strong>{previewTitle}</strong>
            <div class="lemb-preview-chips">
              <span class="lemb-chip">
                {kind === 'institution' ? m.create_lemb_kind_institution() : m.create_lemb_kind_collective()}
              </span>
              <span class="lemb-chip">
                {#if visibility === 'public'}<Globe size={12} aria-hidden="true" />{:else}<EyeOff size={12} aria-hidden="true" />{/if}
                {visibility === 'public' ? m.create_lemb_vis_public() : m.create_lemb_vis_hidden()}
              </span>
            </div>
          </div>
        </div>

        {#if visibility === 'public'}
          <div class="lemb-situs-badge">
            <Globe size={14} aria-hidden="true" />
            <span>{situsSlug}.etnos.space</span>
          </div>
        {/if}

        <p class="lemb-preview-desc">{previewDesc}</p>

        <div class="lemb-preview-features">
          {#if visibility === 'public'}
            <span><Layers size={13} aria-hidden="true" /> {m.create_lemb_preview_situs()}</span>
          {/if}
          <span><Users size={13} aria-hidden="true" /> {m.create_lemb_preview_spaces()}</span>
          <span><BookOpen size={13} aria-hidden="true" /> {m.create_lemb_preview_pustaka()}</span>
          <span><Server size={13} aria-hidden="true" /> {m.create_lemb_preview_server()}</span>
        </div>
      </div>
    </div>
  </aside>
</div>

<style>
  .lemb-split {
    position: fixed;
    inset: 0;
    z-index: 40;
    display: grid;
    grid-template-columns: 1fr 1fr;
    background: var(--background);
    color: var(--foreground);
    overflow-y: auto;
  }
  .lemb-pane {
    display: flex;
    flex-direction: column;
    padding: 28px 44px 48px;
    min-height: 100dvh;
  }
  .lemb-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 28px;
  }
  .lemb-brand {
    font-size: 28px;
    font-weight: 850;
    letter-spacing: -0.06em;
    line-height: 1;
    color: var(--foreground);
    text-decoration: none;
  }
  .lemb-brand :global(span) {
    color: var(--brand);
  }
  .lemb-top :global(.lemb-back) {
    border-radius: 999px;
    color: var(--muted-foreground);
  }
  .lemb-body {
    margin: auto 0;
    max-width: 460px;
    width: 100%;
    display: grid;
    gap: 16px;
  }
  .lemb-body h1 {
    margin: 0;
    font-size: clamp(28px, 3vw, 36px);
    font-weight: 780;
    line-height: 1.14;
    letter-spacing: -0.04em;
    text-wrap: balance;
  }
  .lemb-sub {
    margin: -6px 0 8px;
    font-size: 15px;
    line-height: 1.55;
    color: var(--muted-foreground);
  }
  .lemb-signin {
    display: grid;
    gap: 14px;
    padding: 18px;
    border-radius: 16px;
    border: 1px solid var(--border);
    background: var(--card);
  }
  .lemb-signin p {
    margin: 0;
    color: var(--muted-foreground);
  }
  .lemb-form {
    display: grid;
    gap: 18px;
  }
  .lemb-field {
    display: grid;
    gap: 8px;
  }
  .lemb-field label,
  .lemb-label {
    font-size: 13.5px;
    font-weight: 620;
    color: var(--foreground);
  }
  .lemb-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .lemb-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 38px;
    padding: 6px 14px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--card);
    color: var(--foreground);
    font: inherit;
    font-size: 13.5px;
    font-weight: 520;
    cursor: pointer;
    transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease;
  }
  .lemb-pill:hover {
    background: var(--muted);
  }
  .lemb-pill[aria-pressed='true'] {
    background: var(--foreground);
    border-color: var(--foreground);
    color: var(--background);
  }
  .lemb-pill:focus-visible {
    outline: 2px solid var(--brand);
    outline-offset: 2px;
  }
  .lemb-hint {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--muted-foreground);
  }
  .lemb-disclosure {
    border-radius: 14px;
    border: 1px solid var(--border);
    background: var(--card);
    overflow: hidden;
  }
  .lemb-disclosure-trigger {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 12px 14px;
    background: transparent;
    border: 0;
    color: var(--foreground);
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
    text-align: left;
  }
  .lemb-disclosure-trigger:hover {
    background: var(--muted);
  }
  .lemb-disclosure-trigger:focus-visible {
    outline: 2px solid var(--brand);
    outline-offset: -2px;
  }
  .lemb-disclosure-left {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .lemb-disclosure-left :global(svg) {
    color: var(--muted-foreground);
  }
  .lemb-disclosure-trigger :global(svg.is-open) {
    transform: rotate(180deg);
  }
  .lemb-disclosure-body {
    padding: 0 14px 14px;
    display: grid;
    gap: 8px;
    font-size: 13px;
    line-height: 1.55;
    color: var(--muted-foreground);
  }
  .lemb-disclosure-body p {
    margin: 0;
  }
  .lemb-disclosure-link {
    color: var(--foreground);
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 3px;
    justify-self: start;
  }
  .lemb-error {
    margin: 0;
    font-size: 13.5px;
    color: var(--destructive);
  }
  .lemb-form :global(.lemb-pill-submit),
  .lemb-signin :global(.lemb-pill-submit) {
    width: 100%;
    min-height: 48px;
    border-radius: 999px;
    justify-content: space-between;
    padding-inline: 22px;
    font-size: 15px;
    font-weight: 620;
    margin-top: 2px;
  }

  .lemb-preview-pane {
    display: grid;
    place-items: center;
    padding: 40px;
    background: color-mix(in srgb, var(--muted) 55%, var(--background));
    border-left: 1px solid var(--border);
  }
  .lemb-preview-stage {
    width: 100%;
    max-width: 430px;
  }
  .lemb-preview-card {
    display: grid;
    gap: 16px;
    padding: 24px;
    border-radius: 22px;
    border: 1px solid var(--border);
    background: var(--card);
    box-shadow: 0 24px 64px -32px rgba(0, 0, 0, 0.25);
  }
  .lemb-preview-head {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .lemb-monogram {
    width: 52px;
    height: 52px;
    border-radius: 14px;
    display: grid;
    place-items: center;
    background: var(--foreground);
    color: var(--background);
    font-size: 18px;
    font-weight: 780;
    letter-spacing: -0.03em;
    flex: none;
  }
  .lemb-preview-meta {
    display: grid;
    gap: 6px;
    min-width: 0;
  }
  .lemb-preview-meta strong {
    font-size: 19px;
    font-weight: 750;
    line-height: 1.22;
    word-break: break-word;
  }
  .lemb-preview-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .lemb-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    font-weight: 600;
    padding: 3px 10px;
    border-radius: 999px;
    background: var(--muted);
    color: var(--foreground);
  }
  .lemb-situs-badge {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    justify-self: start;
    padding: 7px 12px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--brand) 14%, var(--background));
    font-size: 13px;
    font-weight: 650;
    color: var(--foreground);
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .lemb-situs-badge :global(svg) {
    color: var(--brand);
    flex: none;
  }
  .lemb-preview-desc {
    margin: 0;
    font-size: 14.5px;
    line-height: 1.55;
    color: var(--muted-foreground);
    word-break: break-word;
  }
  .lemb-preview-features {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding-top: 14px;
    border-top: 1px solid var(--border);
  }
  .lemb-preview-features span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    color: var(--muted-foreground);
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--muted);
  }

  @media (max-width: 899px) {
    .lemb-split {
      display: flex;
      flex-direction: column;
    }
    .lemb-pane {
      flex: none;
      min-height: 0;
      padding: 20px 18px 28px;
    }
    .lemb-body {
      margin: 0;
    }
    .lemb-top {
      margin-bottom: 18px;
    }
    .lemb-preview-pane {
      flex: none;
      display: block;
      border-left: 0;
      border-top: 1px solid var(--border);
      padding: 20px 18px 44px;
    }
    .lemb-preview-stage {
      max-width: none;
    }
    .lemb-preview-card {
      padding: 18px;
    }
  }
</style>
