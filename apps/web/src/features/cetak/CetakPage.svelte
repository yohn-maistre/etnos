<script lang="ts">
  // /cetak/<kind>/<id>: a public book from /v1/cetak, set on paper, with its takeout. Closing goes back to where the
  // reader came from, or to the live page the book was made from.
  import { m } from '../../paraglide/messages.js'
  import { request, ApiError } from '../../lib/api'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import CetakShell from './CetakShell.svelte'
  import BookView from './BookView.svelte'
  import type { Book, PageSize } from './book.ts'

  let { kind, id, navigate }: { kind: string; id: string; navigate: (href: string) => void } = $props()
  let book = $state<Book | null>(null), failed = $state(''), size = $state<PageSize>('A4')
  const bebasNc = $derived(kind === 'kamus' && typeof location !== 'undefined' && new URLSearchParams(location.search).get('bebas_nc') === '1')
  const api = $derived(`/v1/cetak/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`)
  const bookUrl = $derived(bebasNc ? api + '?bebas_nc=1' : api)
  const takeoutSuffix = $derived(bebasNc ? '&bebas_nc=1' : '')
  $effect(() => {
    const path = bookUrl
    book = null
    failed = ''
    request<Book>(path, undefined, undefined, true).then((b) => { if (path === bookUrl) book = b }).catch((e) => { failed = e instanceof ApiError && e.status === 404 ? m.cetak_missing() : m.cetak_failed() })
  })
  $effect(() => { if (book) document.title = book.title + ' · etnos' })
  function close() {
    if (history.length > 1 && document.referrer.startsWith(location.origin)) history.back()
    else navigate(book ? new URL(book.url).pathname + new URL(book.url).search : '/')
  }
</script>

<CetakShell label={book?.title ?? m.cetak_print()} bind:size canPrint={!!book} onClose={close}
  downloads={book ? [{ href: api + '?unduh=yaml' + takeoutSuffix, label: m.cetak_download_yaml() }, { href: api + '?unduh=json' + takeoutSuffix, label: m.cetak_download_json() }] : []}>
  {#if failed}<p class="ck-state" role="alert">{failed}</p>
  {:else if !book}<div class="ck-state"><ContentSkeleton /></div>
  {:else}<BookView {book} {size} />{/if}
</CetakShell>

<style>
  .ck-state { max-width: 760px; margin: 24px auto; color: var(--muted-foreground); font-size: 15px; }
</style>
