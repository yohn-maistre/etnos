<script lang="ts">
  import * as Dialog from '$lib/components/ui/dialog/index.js'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import { m } from '../../paraglide/messages.js'
  import { intlLocale } from '../../lib/i18n.ts'
  import type { PostLongText } from '../../lib/api'

  let {
    open = $bindable(false),
    initial = null,
    onSave,
    onRemove,
  }: {
    open?: boolean
    initial?: PostLongText | null
    onSave: (value: PostLongText) => void
    onRemove?: () => void
  } = $props()

  let draftTitle = $state('')
  let draftBody = $state('')

  $effect(() => {
    if (open) {
      draftTitle = initial?.title ?? ''
      draftBody = initial?.body ?? ''
    }
  })

  function save() {
    const cleanBody = draftBody.trim()
    if (!cleanBody) return
    const cleanTitle = draftTitle.trim()
    onSave({
      ...(cleanTitle ? { title: cleanTitle } : {}),
      body: cleanBody,
    })
    open = false
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Content class="platform-dialog long-text-dialog">
    <Dialog.Header>
      <Dialog.Title>{m.composer_long_text()}</Dialog.Title>
      <Dialog.Description class="sr-only">{m.composer_long_text_body()}</Dialog.Description>
    </Dialog.Header>
    <div class="long-text-fields">
      <Input
        aria-label={m.composer_long_text_title()}
        placeholder={m.composer_long_text_title()}
        bind:value={draftTitle}
        maxlength={180}
      />
      <Textarea
        aria-label={m.composer_long_text_body()}
        placeholder={m.composer_long_text_placeholder()}
        bind:value={draftBody}
        rows={10}
        maxlength={20000}
      />
      {#if draftBody.length > 15000}
        <p class="long-text-count">
          {draftBody.length.toLocaleString(intlLocale())} / {(20000).toLocaleString(intlLocale())}
        </p>
      {/if}
    </div>
    <div class="long-text-actions">
      {#if initial && onRemove}
        <Button
          type="button"
          variant="ghost"
          onclick={() => {
            onRemove()
            open = false
          }}
        >
          {m.composer_remove()}
        </Button>
      {/if}
      <div class="long-text-actions-right">
        <Button type="button" variant="outline" onclick={() => (open = false)}>
          {m.dm_cancel()}
        </Button>
        <Button type="button" disabled={!draftBody.trim()} onclick={save}>
          {m.composer_long_text_save()}
        </Button>
      </div>
    </div>
  </Dialog.Content>
</Dialog.Root>

<style>
  .long-text-fields {
    display: grid;
    gap: 12px;
    margin-top: 12px;
  }
  .long-text-count {
    margin: 0;
    font-size: 12px;
    color: var(--muted-foreground);
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .long-text-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-top: 16px;
  }
  .long-text-actions-right {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
  }
</style>
