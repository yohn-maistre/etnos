<script lang="ts">
  // Single lazy router entry for /silsilah, /silsilah/jalur, /silsilah/nama/:slug, and /silsilah/:slug.
  import type { Auth } from '../../lib/api'
  import SilsilahHome from './SilsilahHome.svelte'
  import SilsilahJalur from './SilsilahJalur.svelte'
  import SilsilahNama from './SilsilahNama.svelte'
  import SilsilahPage from './SilsilahPage.svelte'

  let {
    parts,
    search,
    auth,
    navigate,
  }: {
    parts: string[]
    search: string
    auth: Auth
    navigate: (href: string) => void
  } = $props()

  const sub = $derived(parts[1] ? decodeURIComponent(parts[1]) : '')
  const third = $derived(parts[2] ? decodeURIComponent(parts[2]) : '')
</script>

{#if !sub}
  <SilsilahHome {navigate} />
{:else if sub === 'jalur' && !third}
  <SilsilahJalur {search} {navigate} />
{:else if sub === 'nama' && third && !parts[3]}
  <SilsilahNama slug={third} />
{:else if !third}
  <SilsilahPage slug={sub} {auth} />
{:else}
  <SilsilahHome {navigate} />
{/if}
