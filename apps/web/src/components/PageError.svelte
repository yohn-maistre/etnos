<script lang="ts">
  // What the shell shows when a page could not load: "not found" with a way home or to search, or the error with
  // a retry.
  import { RefreshCw } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { OBSERVATORY_NAME } from '../features/knowledge/observatory-name.ts'
  import { m } from '../paraglide/messages.js'
  let { error, missing, wiki, onSearch, onRetry }: { error: string; missing: boolean; wiki: boolean; onSearch: () => void; onRetry: () => void } = $props()
</script>

{#if missing}<div class="page-missing" role="alert">
    <h1>{wiki ? m.missing_title_in({ section: OBSERVATORY_NAME }) : m.missing_title()}</h1>
    <p>{m.missing_text()}</p>
    <div class="page-missing-actions">
      <Button href={wiki ? '/wiki' : '/'} variant="outline">{wiki ? m.missing_back_to({ section: OBSERVATORY_NAME }) : m.common_to_home()}</Button>
      <Button variant="ghost" onclick={onSearch}>{m.missing_search()}</Button>
    </div>
  </div>
{:else}<div class="etnos-card">
    <p class="etnos-alert" role="alert">{error}</p>
    <Button
      class="cx-button small"
      style="margin-top:14px"
      onclick={onRetry}
      type="button"
      variant="outline"
    >
      <RefreshCw size={14} />{m.common_retry()}
    </Button>
  </div>{/if}
