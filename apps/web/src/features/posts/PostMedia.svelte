<script lang="ts">
  import * as Dialog from '$lib/components/ui/dialog/index.js'
  import { Button } from '$lib/components/ui/button/index.js'
  import { ChevronLeft, ChevronRight, X } from '@lucide/svelte'
  import PostText from './PostText.svelte'
  import { m } from '../../paraglide/messages.js'
  import type { MediaAttachment } from '../../lib/api'
  let {
    images,
    caption = '',
    author = '',
    inlineIds = [],
  }: {
    images: MediaAttachment[]
    caption?: string
    author?: string
    inlineIds?: string[]
  } = $props()
  export function showImage(id: string) {
    const index = images.findIndex((i) => i.id === id)
    if (index < 0) return
    selected = index
    open = true
    showAlt = false
  }
  let selected = $state(0),
    open = $state(false),
    showAlt = $state(false),
    failed = $state<Record<string, boolean>>({})
  function move(step: number) {
    selected = (selected + step + images.length) % images.length
    showAlt = false
  }
</script>

{#if images.some((i) => !inlineIds.includes(i.id))}<div
    class="post-gallery"
    data-count={images.filter((i) => !inlineIds.includes(i.id)).length}
  >
    {#each images.filter((i) => !inlineIds.includes(i.id)) as image, i (image.id)}
      <button
        class="post-image"
        type="button"
        aria-label={image.alt ? m.media_open_image_alt({ n: i + 1, alt: image.alt }) : m.media_open_image({ n: i + 1 })}
        onclick={() => {
          selected = images.findIndex((x) => x.id === image.id)
          open = true
          showAlt = false
        }}
      >
        <img
          src={image.url}
          alt={image.alt || m.media_image_alt()}
          width={image.width}
          height={image.height}
          loading="lazy"
          decoding="async"
          onerror={() => (failed[image.id] = true)}
        />
        {#if failed[image.id]}<span class="image-failed-label"
            >{m.media_image_failed()}</span
          >{/if}
        {#if image.alt}<span class="image-alt-label">ALT</span>{/if}
      </button>
    {/each}
  </div>{/if}
<Dialog.Root bind:open>
  <Dialog.Content
    class="media-viewer"
    showCloseButton={false}
    onkeydown={(e) => {
      if (e.key === 'ArrowLeft') move(-1)
      if (e.key === 'ArrowRight') move(1)
    }}
  >
    <Dialog.Title class="sr-only">
      {m.media_viewer_title({ n: selected + 1, total: images.length })}
    </Dialog.Title>
    <Dialog.Description class="sr-only">
      {m.media_viewer_hint()}
    </Dialog.Description>
    <div class="viewer-bar">
      <span>{selected + 1} / {images.length}</span>
      <Dialog.Close aria-label={m.media_close()} class="viewer-close">
        <X size={20} />
      </Dialog.Close>
    </div>
    <div class="viewer-image-stage">
      <img
        src={images[selected].url}
        alt={images[selected].alt}
        width={images[selected].width}
        height={images[selected].height}
      />
    </div>
    <div class="viewer-caption">
      {#if author}<strong>{author}</strong>{/if}{#if caption}<p>
          <PostText text={caption} />
        </p>{/if}
    </div>
    <div class="viewer-controls">
      {#if images.length > 1}<Button
          variant="ghost"
          size="icon"
          aria-label={m.media_previous()}
          onclick={() => move(-1)}
        >
          <ChevronLeft size={20} />
        </Button>{/if}
      {#if images[selected].alt}<Button
          variant="ghost"
          aria-pressed={showAlt}
          onclick={() => (showAlt = !showAlt)}
        >
          {m.media_alt_text()}
        </Button>{/if}
      {#if images.length > 1}<Button
          variant="ghost"
          size="icon"
          aria-label={m.media_next()}
          onclick={() => move(1)}
        >
          <ChevronRight size={20} />
        </Button>{/if}
    </div>
    {#if showAlt}<p class="viewer-alt">{images[selected].alt}</p>{/if}
  </Dialog.Content>
</Dialog.Root>
