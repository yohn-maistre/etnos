<script lang="ts">
  import {
    Hash,
    ImagePlus,
    LoaderCircle,
    Maximize2,
    Mic,
    Vote,
    X,
  } from '@lucide/svelte'
  import { onMount } from 'svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { avatarTone } from '../../lib/avatar-tone'
  import { bootReady } from '../../lib/boot-ready.svelte'
  import { notifyError } from '../../lib/notifications.svelte'
  import {
    initials,
    request,
    type Actor,
    type Community,
    type Membership,
    type Post,
  } from '../../lib/api'
  import { searchNames, type NameEntry } from '../../shared/tentang-match.ts'
  import { loadNames, type Tag } from './tentang.svelte.ts'
  import { m } from '../../paraglide/messages.js'

  let {
    actor,
    communities,
    memberships,
    onExpand,
    onPosted,
  }: {
    actor: Actor
    communities: Community[]
    memberships: Membership[]
    onExpand: (preset: {
      communityId: string
      text: string
      kind?: string
      place?: { id: string; title: string } | null
    }) => void
    onPosted: () => Promise<void>
  } = $props()

  const memberRooms = $derived(
    communities.filter((c) => memberships.some((row) => row.community_id === c.id)),
  )

  let selectedRoom = $state('')
  let draft = $state('')
  let busy = $state(false)
  let tags = $state<Tag[]>([])
  let tagPickerOpen = $state(false)
  let tagQuery = $state('')
  let bracketActive = $state(false)
  let entries = $state<NameEntry[]>([])
  let namesLoaded = false
  let textareaEl = $state<HTMLTextAreaElement | null>(null)
  onMount(() => {
    bootReady.mark('composer')
  })

  const communityId = $derived(
    selectedRoom && memberRooms.some((c) => c.id === selectedRoom)
      ? selectedRoom
      : (memberRooms[0]?.id ?? communities[0]?.id ?? ''),
  )
  const chosenSlugs = $derived(new Set(tags.map((t) => t.slug)))
  const matches = $derived(
    (tagPickerOpen || bracketActive) && entries.length
      ? searchNames(tagQuery, entries)
          .filter((e) => !chosenSlugs.has(e.slug))
          .slice(0, 6)
      : [],
  )
  const canSend = $derived(!busy && draft.trim().length > 0 && Boolean(communityId))

  async function ensureNames() {
    if (namesLoaded) return
    namesLoaded = true
    try {
      const loaded = await loadNames()
      entries = loaded.list
    } catch {
      namesLoaded = false
    }
  }

  function autoGrow() {
    if (!textareaEl) return
    textareaEl.style.height = 'auto'
    textareaEl.style.height = `${Math.min(220, Math.max(52, textareaEl.scrollHeight))}px`
  }

  function handleInput() {
    autoGrow()
    const pos = textareaEl?.selectionStart ?? draft.length
    const before = draft.slice(0, pos)
    const bracket = before.match(/\[\[([^\[\]\n]{0,40})$/)
    if (bracket) {
      bracketActive = true
      tagQuery = bracket[1]
      void ensureNames()
    } else {
      bracketActive = false
      if (!tagPickerOpen) tagQuery = ''
    }
  }

  function pickEntry(entry: NameEntry) {
    if (!chosenSlugs.has(entry.slug) && tags.length < 4) {
      tags = [...tags, { slug: entry.slug, title: entry.title, label: entry.label }]
    }
    if (bracketActive && textareaEl) {
      const pos = textareaEl.selectionStart ?? draft.length
      const before = draft.slice(0, pos).replace(/\[\[[^\[\]\n]{0,40}$/, '')
      const after = draft.slice(pos)
      draft = (before + after).replace(/\s{2,}/g, ' ')
    }
    bracketActive = false
    tagPickerOpen = false
    tagQuery = ''
    queueMicrotask(() => {
      autoGrow()
      textareaEl?.focus()
    })
  }

  function removeTag(slug: string) {
    tags = tags.filter((t) => t.slug !== slug)
  }

  function toggleTagPicker() {
    tagPickerOpen = !tagPickerOpen
    if (tagPickerOpen) {
      tagQuery = ''
      void ensureNames()
    }
  }

  function expandToModal(kind = '') {
    const firstTag = tags[0]
    onExpand({
      communityId,
      text: draft,
      ...(kind ? { kind } : {}),
      ...(firstTag ? { place: { id: firstTag.slug, title: firstTag.title } } : {}),
    })
  }

  async function submitInline() {
    if (!canSend) return
    busy = true
    try {
      await request<Post>('/v1/posts', {
        communityId,
        text: draft.trim(),
        ...(tags.length ? { tentang: tags.map((t) => t.slug) } : {}),
      })
      draft = ''
      tags = []
      tagPickerOpen = false
      bracketActive = false
      if (textareaEl) textareaEl.style.height = 'auto'
      await onPosted()
    } catch (e) {
      notifyError(e instanceof Error ? e.message : m.app_load_failed())
    } finally {
      busy = false
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && canSend) {
      e.preventDefault()
      void submitInline()
    } else if (e.key === 'Escape' && (bracketActive || tagPickerOpen)) {
      bracketActive = false
      tagPickerOpen = false
    }
  }
</script>

<section class="inline-composer" aria-label={m.shell_new_post()}>
  <div class="inline-composer-top">
    <span class="cx-avatar sage avatar-tinted" style={avatarTone(actor.id)} aria-hidden="true">
      {initials(actor.name)}
    </span>
    <div class="inline-composer-field">
      <textarea
        bind:this={textareaEl}
        bind:value={draft}
        rows={2}
        class="inline-composer-textarea"
        placeholder={m.inline_composer_placeholder()}
        aria-label={m.shell_new_post()}
        disabled={busy}
        oninput={handleInput}
        onkeydown={handleKeydown}
      ></textarea>

      {#if tags.length}
        <div class="inline-composer-tags">
          {#each tags as tag (tag.slug)}
            <span class="inline-tag-chip">
              <span>{tag.title}</span>
              <button
                type="button"
                class="inline-tag-remove"
                aria-label={tag.title}
                onclick={() => removeTag(tag.slug)}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          {/each}
        </div>
      {/if}

      {#if tagPickerOpen || bracketActive}
        <div class="inline-tag-popover" role="listbox" aria-label={m.inline_composer_tag()}>
          {#if tagPickerOpen && !bracketActive}
            <input
              type="search"
              class="inline-tag-input"
              bind:value={tagQuery}
              placeholder={m.inline_composer_tag_search()}
              aria-label={m.inline_composer_tag_search()}
            />
          {/if}
          {#if matches.length}
            <div class="inline-tag-results">
              {#each matches as entry (entry.slug)}
                <button
                  type="button"
                  role="option"
                  aria-selected="false"
                  class="inline-tag-option"
                  onclick={() => pickEntry(entry)}
                >
                  <strong>{entry.title}</strong>
                  {#if entry.label}<span>{entry.label}</span>{/if}
                </button>
              {/each}
            </div>
          {/if}
        </div>
      {/if}
    </div>
  </div>

  <div class="inline-composer-foot">
    <div class="inline-composer-tools">
      <button
        type="button"
        class="inline-tool-btn"
        title={m.inline_composer_photo()}
        aria-label={m.inline_composer_photo()}
        onclick={() => expandToModal()}
      >
        <ImagePlus size={16} strokeWidth={2} aria-hidden="true" />
      </button>
      <button
        type="button"
        class="inline-tool-btn"
        title={m.inline_composer_voice()}
        aria-label={m.inline_composer_voice()}
        onclick={() => expandToModal()}
      >
        <Mic size={16} strokeWidth={2} aria-hidden="true" />
      </button>
      <button
        type="button"
        class="inline-tool-btn"
        title={m.inline_composer_poll()}
        aria-label={m.inline_composer_poll()}
        onclick={() => expandToModal('poll')}
      >
        <Vote size={16} strokeWidth={2} aria-hidden="true" />
      </button>
      <button
        type="button"
        class="inline-tool-btn"
        class:active={tagPickerOpen || bracketActive}
        title={m.inline_composer_tag()}
        aria-label={m.inline_composer_tag()}
        aria-pressed={tagPickerOpen || bracketActive}
        onclick={toggleTagPicker}
      >
        <Hash size={16} strokeWidth={2} aria-hidden="true" />
      </button>
      <button
        type="button"
        class="inline-tool-btn"
        title={m.inline_composer_expand()}
        aria-label={m.inline_composer_expand()}
        onclick={() => expandToModal()}
      >
        <Maximize2 size={15} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>

    <div class="inline-composer-actions">
      {#if memberRooms.length}
        <select
          class="inline-room-select"
          aria-label={m.inline_composer_community()}
          value={communityId}
          onchange={(e) => (selectedRoom = (e.currentTarget as HTMLSelectElement).value)}
          disabled={busy}
        >
          {#each memberRooms as room (room.id)}
            <option value={room.id}>{room.title}</option>
          {/each}
        </select>
      {/if}
      <Button
        type="button"
        variant="default"
        size="sm"
        class="inline-send-btn"
        disabled={!canSend}
        onclick={submitInline}
      >
        {#if busy}<LoaderCircle size={14} class="animate-spin" aria-hidden="true" />{/if}
        <span>{m.inline_composer_send()}</span>
      </Button>
    </div>
  </div>
</section>

<style>
  .inline-composer {
    padding: 14px 18px 12px;
    border-bottom: 1px solid var(--surface-hairline, var(--reading-line));
    display: grid;
    gap: 10px;
  }
  .inline-composer-top {
    display: flex;
    align-items: flex-start;
    gap: 12px;
  }
  .inline-composer-field {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 8px;
  }
  .inline-composer-textarea {
    width: 100%;
    min-height: 52px;
    max-height: 220px;
    resize: none;
    border: 0;
    background: transparent;
    color: var(--foreground);
    font-size: 15px;
    line-height: 1.5;
    padding: 4px 0 0;
    outline: none;
  }
  .inline-composer-textarea::placeholder {
    color: var(--muted-foreground);
  }
  .inline-composer-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .inline-tag-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 9px;
    border-radius: var(--r-pill);
    background: var(--brand-soft);
    color: var(--brand);
    font-size: 12px;
    font-weight: 600;
  }
  .inline-tag-remove {
    display: inline-flex;
    align-items: center;
    border: 0;
    background: transparent;
    color: inherit;
    padding: 0;
  }
  .inline-tag-popover {
    border: 1px solid var(--border);
    border-radius: var(--r-field);
    background: var(--popover);
    padding: 8px;
    display: grid;
    gap: 6px;
    animation: vibe-enter 220ms var(--ease-swing, ease) both;
  }
  .inline-tag-input {
    width: 100%;
    min-height: 36px;
    padding: 0 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--background);
    color: var(--foreground);
    font-size: 13px;
  }
  .inline-tag-results {
    display: grid;
    gap: 2px;
  }
  .inline-tag-option {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    text-align: left;
    padding: 7px 9px;
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--foreground);
    font-size: 13px;
  }
  .inline-tag-option:hover {
    background: var(--secondary);
  }
  .inline-tag-option span {
    font-size: 12px;
    color: var(--muted-foreground);
  }
  .inline-composer-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding-left: 48px;
  }
  .inline-composer-tools {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }
  .inline-tool-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    border: 0;
    border-radius: var(--r-pill);
    background: transparent;
    color: var(--muted-foreground);
    transition: background-color 140ms ease, color 140ms ease;
  }
  .inline-tool-btn:hover,
  .inline-tool-btn.active {
    background: var(--secondary);
    color: var(--foreground);
  }
  .inline-composer-actions {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
  }
  .inline-room-select {
    max-width: 164px;
    min-height: 32px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--r-pill);
    background: transparent;
    color: var(--muted-foreground);
    font-size: 12.5px;
    font-weight: 550;
  }
  .inline-room-select:hover,
  .inline-room-select:focus-visible {
    background: var(--secondary);
    color: var(--foreground);
  }
  :global(.inline-send-btn) {
    min-height: 34px !important;
    border-radius: var(--r-pill) !important;
    padding-inline: 16px !important;
  }
  @media (max-width: 767px) {
    .inline-composer {
      padding: 12px 14px;
    }
    .inline-composer-foot {
      padding-left: 0;
    }
    .inline-tool-btn {
      width: 40px;
      height: 40px;
    }
  }
</style>
