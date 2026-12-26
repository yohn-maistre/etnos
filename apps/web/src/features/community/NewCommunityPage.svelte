<script lang="ts">
  // 15-second split-screen community creation (/komunitas/baru).
  // Respects Calon Komunitas founding rules (src/community/founding.ts).
  import {
    ArrowLeft,
    ArrowRight,
    Check,
    EyeOff,
    Globe,
    LoaderCircle,
    Lock,
    Sparkles,
    Users,
  } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import BrandWordmark from '../../components/BrandWordmark.svelte'
  import { request, type Auth, type Community } from '../../lib/api'
  import { rememberLink } from './founding-links'
  import { m } from '../../paraglide/messages.js'

  let {
    auth,
    navigate,
    onCreated,
  }: {
    auth: Auth
    navigate: (href: string) => void
    onCreated?: () => void
  } = $props()

  type Visibility = 'public' | 'listed-private' | 'hidden-private'
  type Admission = 'open' | 'approval'
  type CategoryKey = 'hobby' | 'place' | 'lang' | 'study' | 'kios'

  let title = $state('')
  let description = $state('')
  let category = $state<CategoryKey>('hobby')
  let visibility = $state<Visibility>('public')
  let admission = $state<Admission>('open')
  let busy = $state(false)
  let error = $state('')

  const categories: { id: CategoryKey; label: () => string }[] = [
    { id: 'hobby', label: () => m.create_comm_cat_hobby() },
    { id: 'place', label: () => m.create_comm_cat_place() },
    { id: 'lang', label: () => m.create_comm_cat_lang() },
    { id: 'study', label: () => m.create_comm_cat_study() },
    { id: 'kios', label: () => m.create_comm_cat_kios() },
  ]

  const categoryLabel = $derived(categories.find((c) => c.id === category)?.label() ?? m.create_comm_cat_hobby())
  const previewTitle = $derived(title.trim() || m.create_comm_preview_sample_name())
  const previewDesc = $derived(description.trim() || m.create_comm_preview_sample_desc())
  const previewInitials = $derived(
    (title.trim() || 'K')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('') || 'K',
  )
  const visLabel = $derived(
    visibility === 'public'
      ? m.create_comm_vis_public()
      : visibility === 'listed-private'
        ? m.create_comm_vis_listed()
        : m.create_comm_vis_hidden(),
  )
  const visNote = $derived(
    visibility === 'public'
      ? m.create_comm_vis_public_note()
      : visibility === 'listed-private'
        ? m.create_comm_vis_listed_note()
        : m.create_comm_vis_hidden_note(),
  )
  const canSubmit = $derived(!!auth.actor && title.trim().length >= 2 && description.trim().length >= 4 && !busy)

  async function submit(e: SubmitEvent) {
    e.preventDefault()
    if (!canSubmit) return
    busy = true
    error = ''
    try {
      const c = await request<Community & { token: string }>('/v1/communities', {
        title: title.trim(),
        description: description.trim(),
        visibility,
        admission: visibility === 'public' ? admission : 'invite',
        forming: true,
        about: [],
        languages: [],
        groupId: null,
      })
      rememberLink(c.id, c.token)
      onCreated?.()
      navigate('/communities/' + c.id)
    } catch (err) {
      error = err instanceof Error ? err.message : m.jf_failed()
    } finally {
      busy = false
    }
  }
</script>

<div class="create-split">
  <section class="create-pane">
    <header class="create-top">
      <a class="create-brand" href="/" aria-label="etnos"><BrandWordmark /></a>
      <Button variant="ghost" size="sm" class="create-back" href="/communities">
        <ArrowLeft size={15} />
        <span>{m.create_back()}</span>
      </Button>
    </header>

    <div class="create-body">
      <h1>{m.create_comm_page_title()}</h1>
      <p class="create-sub">{m.create_comm_subtitle()}</p>

      {#if !auth.actor}
        <div class="create-signin">
          <p>{m.create_signin_needed()}</p>
          <Button class="create-pill-submit" href="/login">{m.shell_login()}</Button>
        </div>
      {:else}
        <form class="create-form" onsubmit={submit}>
          <div class="create-field">
            <label for="comm-title">{m.create_comm_name_label()}</label>
            <Input
              id="comm-title"
              bind:value={title}
              maxlength={100}
              placeholder={m.create_comm_name_placeholder()}
              required
            />
          </div>

          <div class="create-field">
            <span class="create-label">{m.create_comm_category_label()}</span>
            <div class="create-pills">
              {#each categories as item (item.id)}
                <button
                  type="button"
                  class="create-pill"
                  aria-pressed={category === item.id}
                  onclick={() => (category = item.id)}
                >
                  {#if category === item.id}<Check size={13} aria-hidden="true" />{/if}
                  <span>{item.label()}</span>
                </button>
              {/each}
            </div>
          </div>

          <div class="create-field">
            <label for="comm-desc">{m.create_comm_desc_label()}</label>
            <Textarea
              id="comm-desc"
              bind:value={description}
              rows={3}
              maxlength={280}
              placeholder={m.create_comm_desc_placeholder()}
              required
            />
          </div>

          <div class="create-field">
            <span class="create-label">{m.create_comm_vis_label()}</span>
            <div class="create-pills">
              <button type="button" class="create-pill" aria-pressed={visibility === 'public'} onclick={() => (visibility = 'public')}>
                <Globe size={14} aria-hidden="true" />
                <span>{m.create_comm_vis_public()}</span>
              </button>
              <button type="button" class="create-pill" aria-pressed={visibility === 'listed-private'} onclick={() => (visibility = 'listed-private')}>
                <Lock size={14} aria-hidden="true" />
                <span>{m.create_comm_vis_listed()}</span>
              </button>
              <button type="button" class="create-pill" aria-pressed={visibility === 'hidden-private'} onclick={() => (visibility = 'hidden-private')}>
                <EyeOff size={14} aria-hidden="true" />
                <span>{m.create_comm_vis_hidden()}</span>
              </button>
            </div>
            <p class="create-hint">{visNote}</p>
          </div>

          {#if visibility === 'public'}
            <div class="create-field">
              <span class="create-label">{m.create_comm_admission_label()}</span>
              <div class="create-pills">
                <button type="button" class="create-pill" aria-pressed={admission === 'open'} onclick={() => (admission = 'open')}>
                  {#if admission === 'open'}<Check size={13} aria-hidden="true" />{/if}
                  <span>{m.create_comm_admission_open()}</span>
                </button>
                <button type="button" class="create-pill" aria-pressed={admission === 'approval'} onclick={() => (admission = 'approval')}>
                  {#if admission === 'approval'}<Check size={13} aria-hidden="true" />{/if}
                  <span>{m.create_comm_admission_approval()}</span>
                </button>
              </div>
            </div>
          {/if}

          {#if error}
            <p class="create-error" role="alert">{error}</p>
          {/if}

          <Button type="submit" class="create-pill-submit" disabled={!canSubmit}>
            {#if busy}<LoaderCircle size={16} class="animate-spin" />{/if}
            <span>{busy ? m.create_comm_submitting() : m.create_comm_submit()}</span>
            {#if !busy}<ArrowRight size={16} />{/if}
          </Button>
        </form>
      {/if}
    </div>
  </section>

  <aside class="create-preview-pane" aria-label={m.create_comm_preview_note()}>
    <div class="preview-stage">
      <div class="preview-card">
        <div class="preview-head">
          <span class="preview-monogram" aria-hidden="true">{previewInitials}</span>
          <div class="preview-meta">
            <strong>{previewTitle}</strong>
            <div class="preview-chips">
              <span class="preview-chip">{categoryLabel}</span>
              <span class="preview-chip">
                {#if visibility === 'public'}<Globe size={12} aria-hidden="true" />
                {:else if visibility === 'listed-private'}<Lock size={12} aria-hidden="true" />
                {:else}<EyeOff size={12} aria-hidden="true" />{/if}
                {visLabel}
              </span>
            </div>
          </div>
        </div>
        <p class="preview-desc">{previewDesc}</p>
        <div class="preview-status">
          <Sparkles size={14} aria-hidden="true" />
          <span>{m.create_comm_preview_status()}</span>
        </div>
        <div class="preview-footer">
          <span><Users size={13} aria-hidden="true" /> 1 / 2</span>
          <span>{visibility === 'public' ? (admission === 'open' ? m.create_comm_admission_open() : m.create_comm_admission_approval()) : m.create_comm_vis_listed()}</span>
        </div>
      </div>
    </div>
  </aside>
</div>

<style>
  .create-split {
    position: fixed;
    inset: 0;
    z-index: 40;
    display: grid;
    grid-template-columns: 1fr 1fr;
    background: var(--background);
    color: var(--foreground);
    overflow-y: auto;
  }
  .create-pane {
    display: flex;
    flex-direction: column;
    padding: 28px 44px 48px;
    min-height: 100dvh;
  }
  .create-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 28px;
  }
  .create-brand {
    font-size: 28px;
    font-weight: 850;
    letter-spacing: -0.06em;
    line-height: 1;
    color: var(--foreground);
    text-decoration: none;
  }
  .create-brand :global(span) {
    color: var(--brand);
  }
  .create-top :global(.create-back) {
    border-radius: 999px;
    color: var(--muted-foreground);
  }
  .create-body {
    margin: auto 0;
    max-width: 460px;
    width: 100%;
    display: grid;
    gap: 16px;
  }
  .create-body h1 {
    margin: 0;
    font-size: clamp(28px, 3vw, 36px);
    font-weight: 780;
    line-height: 1.14;
    letter-spacing: -0.04em;
    text-wrap: balance;
  }
  .create-sub {
    margin: -6px 0 8px;
    font-size: 15px;
    line-height: 1.55;
    color: var(--muted-foreground);
  }
  .create-signin {
    display: grid;
    gap: 14px;
    padding: 18px;
    border-radius: 16px;
    border: 1px solid var(--border);
    background: var(--card);
  }
  .create-signin p {
    margin: 0;
    color: var(--muted-foreground);
  }
  .create-form {
    display: grid;
    gap: 18px;
  }
  .create-field {
    display: grid;
    gap: 8px;
  }
  .create-field label,
  .create-label {
    font-size: 13.5px;
    font-weight: 620;
    color: var(--foreground);
  }
  .create-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .create-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    padding: 6px 13px;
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
  .create-pill:hover {
    background: var(--muted);
  }
  .create-pill[aria-pressed='true'] {
    background: var(--foreground);
    border-color: var(--foreground);
    color: var(--background);
  }
  .create-pill:focus-visible {
    outline: 2px solid var(--brand);
    outline-offset: 2px;
  }
  .create-hint {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--muted-foreground);
  }
  .create-error {
    margin: 0;
    font-size: 13.5px;
    color: var(--destructive);
  }
  .create-form :global(.create-pill-submit),
  .create-signin :global(.create-pill-submit) {
    width: 100%;
    min-height: 48px;
    border-radius: 999px;
    justify-content: space-between;
    padding-inline: 22px;
    font-size: 15px;
    font-weight: 620;
    margin-top: 4px;
  }

  .create-preview-pane {
    display: grid;
    place-items: center;
    padding: 40px;
    background: color-mix(in srgb, var(--muted) 55%, var(--background));
    border-left: 1px solid var(--border);
  }
  .preview-stage {
    width: 100%;
    max-width: 420px;
  }
  .preview-card {
    display: grid;
    gap: 16px;
    padding: 24px;
    border-radius: 22px;
    border: 1px solid var(--border);
    background: var(--card);
    box-shadow: 0 24px 64px -32px rgba(0, 0, 0, 0.25);
  }
  .preview-head {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .preview-monogram {
    width: 50px;
    height: 50px;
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
  .preview-meta {
    display: grid;
    gap: 6px;
    min-width: 0;
  }
  .preview-meta strong {
    font-size: 18px;
    font-weight: 740;
    line-height: 1.25;
    word-break: break-word;
  }
  .preview-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .preview-chip {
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
  .preview-desc {
    margin: 0;
    font-size: 14.5px;
    line-height: 1.55;
    color: var(--muted-foreground);
    word-break: break-word;
  }
  .preview-status {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 13px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--brand) 12%, var(--background));
    font-size: 13px;
    font-weight: 560;
    color: var(--foreground);
  }
  .preview-status :global(svg) {
    color: var(--brand);
    flex: none;
  }
  .preview-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-top: 12px;
    border-top: 1px solid var(--border);
    font-size: 12.5px;
    color: var(--muted-foreground);
  }
  .preview-footer span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  @media (max-width: 899px) {
    .create-split {
      display: flex;
      flex-direction: column;
    }
    .create-pane {
      flex: none;
      min-height: 0;
      padding: 20px 18px 28px;
    }
    .create-body {
      margin: 0;
    }
    .create-top {
      margin-bottom: 18px;
    }
    .create-preview-pane {
      flex: none;
      display: block;
      border-left: 0;
      border-top: 1px solid var(--border);
      padding: 20px 18px 44px;
    }
    .preview-stage {
      max-width: none;
    }
    .preview-card {
      padding: 18px;
    }
  }
</style>
