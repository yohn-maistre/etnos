<script lang="ts">
  import { Clock, Smile, Hand, Trees, Coffee, Sparkles, Search, X } from '@lucide/svelte'
  import { m } from '../../paraglide/messages.js'
  import { readStored, writeStored } from '../../lib/device-storage.ts'
  import emojiData from './emoji-data.json'

  type CategoryId = 'frequent' | 'faces' | 'people' | 'nature' | 'food' | 'symbols'
  type EmojiEntry = { e: string; k: string }

  const RECENT_KEY = 'ui.recent-emoji.v1'
  const MAX_RECENT = 16

  let {
    onSelect,
    onClose,
    disabled = false,
  }: {
    onSelect: (emoji: string) => void
    onClose: () => void
    disabled?: boolean
  } = $props()

  function loadRecent(): string[] {
    try {
      const parsed = JSON.parse(readStored(RECENT_KEY) ?? 'null')
      if (Array.isArray(parsed)) {
        const clean = parsed.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 16)
        if (clean.length) return clean.slice(0, MAX_RECENT)
      }
    } catch {
      /* Optional device storage. */
    }
    return emojiData.defaults
  }

  let recent = $state<string[]>(loadRecent())
  let activeCat = $state<CategoryId>('frequent')
  let query = $state('')
  let searchInput = $state<HTMLInputElement | null>(null)

  const categories: { id: CategoryId; label: () => string; icon: typeof Smile }[] = [
    { id: 'frequent', label: () => m.emoji_cat_frequent(), icon: Clock },
    { id: 'faces', label: () => m.emoji_cat_faces(), icon: Smile },
    { id: 'people', label: () => m.emoji_cat_people(), icon: Hand },
    { id: 'nature', label: () => m.emoji_cat_nature(), icon: Trees },
    { id: 'food', label: () => m.emoji_cat_food(), icon: Coffee },
    { id: 'symbols', label: () => m.emoji_cat_symbols(), icon: Sparkles },
  ]

  const allEntries: EmojiEntry[] = [
    ...emojiData.categories.faces,
    ...emojiData.categories.people,
    ...emojiData.categories.nature,
    ...emojiData.categories.food,
    ...emojiData.categories.symbols,
  ]

  const entryByChar = new Map<string, EmojiEntry>()
  for (const item of allEntries) {
    if (!entryByChar.has(item.e)) entryByChar.set(item.e, item)
  }

  const visible = $derived.by(() => {
    const q = query.trim().toLowerCase()
    if (q) {
      const tokens = q.split(/\s+/).filter(Boolean)
      const seen = new Set<string>()
      const matches: EmojiEntry[] = []
      for (const item of allEntries) {
        if (seen.has(item.e)) continue
        const hay = item.k.toLowerCase()
        if (tokens.every((t) => hay.includes(t) || item.e === t)) {
          seen.add(item.e)
          matches.push(item)
        }
      }
      return matches
    }
    if (activeCat === 'frequent') {
      return recent.map((e) => entryByChar.get(e) ?? { e, k: e })
    }
    return emojiData.categories[activeCat]
  })

  function pick(emoji: string) {
    if (disabled) return
    const next = [emoji, ...recent.filter((x) => x !== emoji)].slice(0, MAX_RECENT)
    recent = next
    try {
      writeStored(RECENT_KEY, JSON.stringify(next))
    } catch {
      /* Optional device storage. */
    }
    onSelect(emoji)
  }

  $effect(() => {
    queueMicrotask(() => searchInput?.focus())
  })
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="emoji-picker"
  role="region"
  aria-label={m.emoji_picker_title()}
  onkeydown={(e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
  }}
>
  <div class="emoji-picker-head">
    <div class="emoji-search-wrap">
      <Search size={15} aria-hidden="true" />
      <input
        bind:this={searchInput}
        type="search"
        bind:value={query}
        placeholder={m.emoji_search_placeholder()}
        aria-label={m.emoji_search_label()}
        autocomplete="off"
        {disabled}
      />
    </div>
    <button
      type="button"
      class="emoji-close"
      aria-label={m.emoji_close()}
      onclick={onClose}
    >
      <X size={16} />
    </button>
  </div>

  {#if !query.trim()}
    <div class="emoji-tabs" role="tablist" aria-label={m.emoji_picker_title()}>
      {#each categories as cat (cat.id)}
        <button
          type="button"
          role="tab"
          class="emoji-tab"
          aria-selected={activeCat === cat.id}
          aria-label={cat.label()}
          title={cat.label()}
          onclick={() => (activeCat = cat.id)}
        >
          <cat.icon size={16} />
        </button>
      {/each}
    </div>
  {/if}

  <div class="emoji-grid-wrap">
    {#if visible.length}
      <div class="emoji-grid">
        {#each visible as item (item.e + '-' + activeCat)}
          <button
            type="button"
            class="emoji-cell"
            title={item.k.split(' ').slice(0, 3).join(', ')}
            aria-label={item.e}
            {disabled}
            onclick={() => pick(item.e)}
          >
            {item.e}
          </button>
        {/each}
      </div>
    {:else}
      <p class="emoji-empty">{m.emoji_empty()}</p>
    {/if}
  </div>
</div>

<style>
  .emoji-picker {
    margin-top: 10px;
    border: 1px solid var(--reading-line, var(--border));
    border-radius: var(--r-card);
    background: var(--reading-surface, var(--card));
    padding: 10px;
    display: grid;
    gap: 8px;
    max-width: 100%;
    min-width: 0;
  }
  .emoji-picker-head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .emoji-search-wrap {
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
  .emoji-search-wrap:focus-within {
    outline: 2px solid var(--brand);
    outline-offset: 1px;
  }
  .emoji-search-wrap input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--foreground);
    font-size: 14.5px;
    outline: none;
  }
  .emoji-close {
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
  .emoji-close:hover {
    background: color-mix(in oklab, var(--foreground) 4%, transparent);
    color: var(--foreground);
  }
  .emoji-tabs {
    display: flex;
    align-items: center;
    gap: 4px;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .emoji-tabs::-webkit-scrollbar {
    display: none;
  }
  .emoji-tab {
    flex: 1;
    min-width: 36px;
    height: 34px;
    display: inline-grid;
    place-items: center;
    border: 0;
    border-radius: var(--r-pill);
    background: transparent;
    color: var(--muted-foreground);
  }
  .emoji-tab:hover {
    background: color-mix(in oklab, var(--foreground) 4%, transparent);
    color: var(--foreground);
  }
  .emoji-tab[aria-selected='true'] {
    background: var(--foreground);
    color: var(--background);
  }
  .emoji-grid-wrap {
    max-height: 210px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .emoji-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(38px, 1fr));
    gap: 2px;
  }
  .emoji-cell {
    display: inline-grid;
    place-items: center;
    height: 38px;
    border: 0;
    border-radius: var(--r-field);
    background: transparent;
    font-size: 21px;
    line-height: 1;
  }
  .emoji-cell:hover {
    background: color-mix(in oklab, var(--foreground) 6%, transparent);
  }
  .emoji-picker button:focus-visible {
    outline: 2px solid var(--brand);
    outline-offset: 1px;
  }
  .emoji-empty {
    margin: 0;
    padding: 20px 8px;
    text-align: center;
    font-size: 13.5px;
    color: var(--muted-foreground);
  }
  @media (max-width: 767px) {
    .emoji-search-wrap input {
      font-size: 16px;
    }
    .emoji-cell {
      height: 42px;
      font-size: 22px;
    }
  }
</style>
