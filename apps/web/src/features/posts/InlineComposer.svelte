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
  import * as Avatar from '$lib/components/ui/avatar/index.js'
  import { Badge } from '$lib/components/ui/badge/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import Choice from '../../components/Choice.svelte'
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
    <Avatar.Root class="size-9 shrink-0">
      <Avatar.Fallback class="avatar-tinted" style={avatarTone(actor.id)}>
        {initials(actor.name)}
      </Avatar.Fallback>
    </Avatar.Root>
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
            <Badge variant="secondary" class="inline-tag-badge">
              <span>{tag.title}</span>
              <button
                type="button"
                class="inline-tag-remove"
                aria-label={tag.title}
                onclick={() => removeTag(tag.slug)}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </Badge>
          {/each}
        </div>
      {/if}

      {#if tagPickerOpen || bracketActive}
        <div class="inline-tag-popover" role="listbox" aria-label={m.inline_composer_tag()}>
          {#if tagPickerOpen && !bracketActive}
            <Input
              type="search"
              class="h-9 text-sm"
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
      <Button
        type="button"
        variant="ghost"
        size="icon"
        class="inline-tool-btn"
        title={m.inline_composer_photo()}
        aria-label={m.inline_composer_photo()}
        onclick={() => expandToModal()}
      >
        <ImagePlus size={16} strokeWidth={2} aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        class="inline-tool-btn"
        title={m.inline_composer_voice()}
        aria-label={m.inline_composer_voice()}
        onclick={() => expandToModal()}
      >
        <Mic size={16} strokeWidth={2} aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        class="inline-tool-btn"
        title={m.inline_composer_poll()}
        aria-label={m.inline_composer_poll()}
        onclick={() => expandToModal('poll')}
      >
        <Vote size={16} strokeWidth={2} aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        class={'inline-tool-btn' + (tagPickerOpen || bracketActive ? ' active' : '')}
        title={m.inline_composer_tag()}
        aria-label={m.inline_composer_tag()}
        aria-pressed={tagPickerOpen || bracketActive}
        onclick={toggleTagPicker}
      >
        <Hash size={16} strokeWidth={2} aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        class="inline-tool-btn"
        title={m.inline_composer_expand()}
        aria-label={m.inline_composer_expand()}
        onclick={() => expandToModal()}
      >
        <Maximize2 size={15} strokeWidth={2} aria-hidden="true" />
      </Button>
    </div>

    <div class="inline-composer-actions">
      {#if memberRooms.length}
        <Choice
          compact
          aria-label={m.inline_composer_community()}
          value={communityId}
          onchange={(next) => (selectedRoom = next)}
          disabled={busy}
          items={memberRooms.map((room) => ({ value: room.id, label: room.title }))}
        />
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
    min-height: 46px;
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
  :global(.inline-tag-badge) {
    gap: 5px;
  }
  .inline-tag-remove {
    display: inline-flex;
    align-items: center;
    border: 0;
    background: transparent;
    color: inherit;
    padding: 0;
    cursor: pointer;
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
    cursor: pointer;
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
  :global(.inline-tool-btn) {
    width: 34px !important;
    height: 34px !important;
    border-radius: var(--r-pill) !important;
    color: var(--muted-foreground) !important;
  }
  :global(.inline-tool-btn:hover),
  :global(.inline-tool-btn.active) {
    color: var(--foreground) !important;
  }
  .inline-composer-actions {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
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
    :global(.inline-tool-btn) {
      width: 40px !important;
      height: 40px !important;
    }
  }
</style>
