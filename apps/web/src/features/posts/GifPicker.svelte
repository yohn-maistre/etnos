<script lang="ts">
  import { Search, X, Link, Sparkles } from '@lucide/svelte'
  import { m } from '../../paraglide/messages.js'
  import { request, type GifItem, type GifSearchResponse, type PostGif } from '../../lib/api'
  import { cleanGifUrl } from '../../shared/gif-url.ts'

  let {
    onSelect,
    onInsertText,
    onClose,
    disabled = false,
  }: {
    onSelect: (gif: PostGif) => void
    onInsertText?: (text: string) => void
    onClose: () => void
    disabled?: boolean
  } = $props()

  let query = $state('')
  let loading = $state(true)
  let configured = $state<boolean | null>(null)
  let items = $state<GifItem[]>([])
  let fallbackTab = $state<'stamps' | 'link'>('stamps')
  let linkValue = $state('')
  let linkError = $state('')
  let searchInput = $state<HTMLInputElement | null>(null)

  const stamps: { icon: string; label: () => string }[] = [
    { icon: '🔥', label: () => m.gif_stamp_mantap() },
    { icon: '👏', label: () => m.gif_stamp_salut() },
    { icon: '🙌', label: () => m.gif_stamp_semangat() },
    { icon: '❤️', label: () => m.gif_stamp_terima_kasih() },
    { icon: '☕', label: () => m.gif_stamp_ngopi() },
    { icon: '✨', label: () => m.gif_stamp_setuju() },
    { icon: '🎉', label: () => m.gif_stamp_selamat() },
    { icon: '🤔', label: () => m.gif_stamp_menarik() },
    { icon: '😂', label: () => m.gif_stamp_aduh() },
    { icon: '🌿', label: () => m.gif_stamp_keren() },
  ]

  const cleanedLink = $derived(linkValue.trim() ? cleanGifUrl(linkValue) : null)

  $effect(() => {
    const q = query.trim()
    const abort = new AbortController()
    loading = true
    const timer = setTimeout(() => {
      const target = '/v1/media/gif' + (q ? '?q=' + encodeURIComponent(q) : '')
      request<GifSearchResponse>(target, undefined, abort.signal, true)
        .then((res) => {
          if (abort.signal.aborted) return
          configured = res.configured
          items = res.items
        })
        .catch(() => {
          if (abort.signal.aborted) return
          if (configured === null) configured = false
          items = []
        })
        .finally(() => {
          if (!abort.signal.aborted) loading = false
        })
    }, q ? 250 : 0)
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  })

  $effect(() => {
    queueMicrotask(() => searchInput?.focus())
  })

  function attachFromLink() {
    if (disabled) return
    const clean = cleanGifUrl(linkValue)
    if (!clean) {
      linkError = m.gif_link_invalid()
      return
    }
    linkError = ''
    onSelect({ url: clean, previewUrl: clean })
  }

  function pickStamp(icon: string, label: string) {
    if (disabled) return
    onInsertText?.(`${icon} ${label}`)
    onClose()
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="gif-picker"
  role="region"
  aria-label={m.gif_picker_title()}
  onkeydown={(e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
  }}
>
  <div class="gif-picker-head">
    {#if configured !== false}
      <div class="gif-search-wrap">
        <Search size={15} aria-hidden="true" />
        <input
          bind:this={searchInput}
          type="search"
          bind:value={query}
          placeholder={m.gif_search_placeholder()}
          aria-label={m.gif_search_label()}
          autocomplete="off"
          {disabled}
        />
      </div>
    {:else}
      <div class="gif-fallback-tabs" role="tablist" aria-label={m.gif_picker_title()}>
        <button
          type="button"
          role="tab"
          class="gif-tab-pill"
          aria-selected={fallbackTab === 'stamps'}
          onclick={() => (fallbackTab = 'stamps')}
        >
          <Sparkles size={14} aria-hidden="true" />{m.gif_tab_stamps()}
        </button>
        <button
          type="button"
          role="tab"
          class="gif-tab-pill"
          aria-selected={fallbackTab === 'link'}
          onclick={() => (fallbackTab = 'link')}
        >
          <Link size={14} aria-hidden="true" />{m.gif_tab_link()}
        </button>
      </div>
    {/if}
    <button
      type="button"
      class="gif-close"
      aria-label={m.gif_close()}
      onclick={onClose}
    >
      <X size={16} />
    </button>
  </div>

  {#if loading && configured === null}
    <div class="gif-skeleton-grid" role="status" aria-label={m.gif_loading()}>
      <div class="gif-skeleton"></div>
      <div class="gif-skeleton"></div>
      <div class="gif-skeleton"></div>
      <div class="gif-skeleton"></div>
    </div>
  {:else if configured}
    {#if loading}
      <div class="gif-skeleton-grid" role="status" aria-label={m.gif_loading()}>
        <div class="gif-skeleton"></div>
        <div class="gif-skeleton"></div>
        <div class="gif-skeleton"></div>
        <div class="gif-skeleton"></div>
      </div>
    {:else if items.length}
      <div class="gif-grid">
        {#each items as item (item.id)}
          <button
            type="button"
            class="gif-tile"
            aria-label={item.title || m.gif_alt_default()}
            {disabled}
            onclick={() =>
              onSelect({
                url: item.url,
                previewUrl: item.previewUrl,
                alt: item.title || undefined,
                width: item.width,
                height: item.height,
              })}
          >
            <img
              src={item.previewUrl}
              alt={item.title || m.gif_alt_default()}
              width={item.width}
              height={item.height}
              loading="lazy"
              decoding="async"
              referrerpolicy="no-referrer"
            />
          </button>
        {/each}
      </div>
      <p class="gif-foot">{m.gif_powered_by()}</p>
    {:else}
      <p class="gif-empty">{m.gif_empty()}</p>
    {/if}
  {:else}
    {#if fallbackTab === 'stamps'}
      <div class="gif-stamps">
        {#each stamps as stamp (stamp.icon)}
          <button
            type="button"
            class="gif-stamp-chip"
            {disabled}
            onclick={() => pickStamp(stamp.icon, stamp.label())}
          >
            <span aria-hidden="true">{stamp.icon}</span>
            <span>{stamp.label()}</span>
          </button>
        {/each}
      </div>
    {:else}
      <div class="gif-link-form">
        <input
          type="url"
          bind:value={linkValue}
          placeholder={m.gif_link_placeholder()}
          aria-label={m.gif_tab_link()}
          {disabled}
          oninput={() => (linkError = '')}
          onkeydown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              attachFromLink()
            }
          }}
        />
        <button
          type="button"
          class="gif-link-submit"
          disabled={disabled || !linkValue.trim()}
          onclick={attachFromLink}
        >
          {m.gif_link_attach()}
        </button>
      </div>
      {#if linkError}<p class="gif-link-error" role="alert">{linkError}</p>{/if}
      {#if cleanedLink}
        <div class="gif-link-preview">
          <img src={cleanedLink} alt={m.gif_alt_default()} loading="lazy" referrerpolicy="no-referrer" />
        </div>
      {/if}
    {/if}
    <p class="gif-foot">{m.gif_unconfigured_note()}</p>
  {/if}
</div>

<style>
  .gif-picker {
    margin-top: 10px;
    border: 1px solid var(--reading-line, var(--border));
    border-radius: var(--r-card);
    background: var(--reading-surface, var(--card));
    padding: 10px;
    display: grid;
    gap: 10px;
    max-width: 100%;
    min-width: 0;
  }
  .gif-picker-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
  }
  .gif-search-wrap {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 38px;
    padding: 0 12px;
    border: 1px solid var(--reading-line, var(--border));
    border-radius: var(--r-field);
    background: var(--background);
    color: var(--muted-foreground);
  }
  .gif-search-wrap:focus-within {
    outline: 2px solid var(--brand);
    outline-offset: 1px;
  }
  .gif-search-wrap input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--foreground);
    font-size: 14.5px;
    outline: none;
  }
  .gif-fallback-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
  }
  .gif-tab-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 34px;
    padding: 0 12px;
    border: 1px solid var(--reading-line, var(--border));
    border-radius: var(--r-pill);
    background: transparent;
    color: var(--muted-foreground);
    font-size: 13px;
    font-weight: 550;
  }
  .gif-tab-pill:hover {
    background: color-mix(in oklab, var(--foreground) 4%, transparent);
    color: var(--foreground);
  }
  .gif-tab-pill[aria-selected='true'] {
    border-color: var(--foreground);
    background: var(--foreground);
    color: var(--background);
  }
  .gif-close {
    flex: none;
    display: inline-grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border: 0;
    border-radius: var(--r-pill);
    background: transparent;
    color: var(--muted-foreground);
  }
  .gif-close:hover {
    background: color-mix(in oklab, var(--foreground) 4%, transparent);
    color: var(--foreground);
  }
  .gif-grid,
  .gif-skeleton-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    max-height: 240px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .gif-skeleton {
    height: 104px;
    border-radius: var(--r-field);
    background: var(--muted);
  }
  .gif-tile {
    padding: 0;
    border: 1px solid var(--reading-line, var(--border));
    border-radius: var(--r-field);
    overflow: hidden;
    background: var(--muted);
    min-width: 0;
  }
  .gif-tile img {
    display: block;
    width: 100%;
    height: 112px;
    object-fit: cover;
  }
  .gif-stamps {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .gif-stamp-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    padding: 0 12px;
    border: 1px solid var(--reading-line, var(--border));
    border-radius: var(--r-pill);
    background: transparent;
    color: var(--foreground);
    font-size: 13.5px;
    font-weight: 550;
  }
  .gif-stamp-chip:hover {
    background: color-mix(in oklab, var(--foreground) 4%, transparent);
  }
  .gif-link-form {
    display: flex;
    gap: 8px;
    min-width: 0;
  }
  .gif-link-form input {
    flex: 1;
    min-width: 0;
    min-height: 40px;
    padding: 0 12px;
    border: 1px solid var(--reading-line, var(--border));
    border-radius: var(--r-field);
    background: var(--background);
    color: var(--foreground);
    font-size: 14px;
  }
  .gif-link-form input:focus-visible {
    outline: 2px solid var(--brand);
    outline-offset: 1px;
  }
  .gif-link-submit {
    flex: none;
    min-height: 40px;
    padding: 0 16px;
    border: 0;
    border-radius: var(--r-pill);
    background: var(--foreground);
    color: var(--background);
    font-size: 13.5px;
    font-weight: 600;
  }
  .gif-link-submit:disabled {
    opacity: 0.45;
  }
  .gif-link-error {
    margin: 0;
    font-size: 12.5px;
    color: var(--destructive);
  }
  .gif-link-preview {
    border: 1px solid var(--reading-line, var(--border));
    border-radius: var(--r-field);
    overflow: hidden;
    max-width: 240px;
  }
  .gif-link-preview img {
    display: block;
    width: 100%;
    max-height: 150px;
    object-fit: cover;
  }
  .gif-empty,
  .gif-foot {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.45;
    color: var(--muted-foreground);
  }
  .gif-empty {
    padding: 18px 8px;
    text-align: center;
  }
  .gif-picker button:focus-visible {
    outline: 2px solid var(--brand);
    outline-offset: 1px;
  }
  @media (max-width: 767px) {
    .gif-search-wrap input,
    .gif-link-form input {
      font-size: 16px;
    }
    .gif-link-form {
      flex-direction: column;
    }
  }
</style>
