<script lang="ts">
  import type { Snippet } from 'svelte'
  import * as Sidebar from '$lib/components/ui/sidebar/index.js'
  import ShellContent from './ShellContent.svelte'
  import type { Auth, Community, Membership } from '../lib/api'
  let {
    children,
    rail,
    path,
    heading,
    auth,
    communities = [],
    memberships = [],
    stewards = false,
    unread = 0,
    onBack,
    onCompose,
    onSearch,
    onRefresh,
    onLogout,
    feedMode,
    onFeedChange,
  }: {
    children: Snippet
    rail: Snippet
    path: string
    heading: string
    auth: Auth
    communities?: Community[]
    memberships?: Membership[]
    stewards?: boolean
    unread?: number
    onBack: () => void
    onCompose: () => void
    onSearch: (q: string) => void
    onRefresh: () => void
    onLogout?: () => void
    feedMode: 'new' | 'mine' | 'following'
    onFeedChange: (mode: 'new' | 'mine' | 'following') => void
  } = $props()
</script>

<Sidebar.Provider style="--sidebar-width: 15rem;">
  <ShellContent
    {path}
    {heading}
    {auth}
    {communities}
    {memberships}
    {stewards}
    {unread}
    {onBack}
    {onCompose}
    {onSearch}
    {onRefresh}
    {onLogout}
    {feedMode}
    {onFeedChange}
    {rail}
  >
    {@render children()}
  </ShellContent>
</Sidebar.Provider>
