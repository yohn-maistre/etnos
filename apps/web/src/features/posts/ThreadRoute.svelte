<script lang="ts">
  // A conversation (/square/:id). The shell (App.svelte) loads the post and its first replies; a steward of a public
  // community can start a wiki page from it.
  import ThreadView from './ThreadView.svelte'
  import { notifyError } from '../../lib/notifications.svelte'
  import type { Auth, Community, Membership, Post } from '../../lib/api'
  import { m } from '../../paraglide/messages.js'
  import type { DialogKind, DialogPreset } from './AppDialogs.svelte'

  let {
    post,
    replies,
    cursor,
    auth,
    communities,
    memberships,
    search,
    loading,
    onLoad,
    onOpen,
  }: {
    post: Post | null
    replies: Post[]
    cursor: string | null
    auth: Auth
    communities: Community[]
    memberships: Membership[]
    search: string
    loading: boolean
    onLoad: () => Promise<void>
    onOpen: (kind: DialogKind, id?: string, preset?: DialogPreset) => void
  } = $props()
  const isMember = (id: string) => memberships.some((m) => m.community_id === id)
  const isSteward = (id: string) =>
    memberships.some(
      (m) => m.community_id === id && ['owner', 'moderator'].includes(m.role),
    )
</script>

{#if post}<ThreadView
    {post}
    {replies}
    {cursor}
    community={communities.find((c) => c.id === post.community_id)}
    actor={auth.actor}
    member={isMember(post.community_id)}
    onError={notifyError}
    onRefresh={onLoad}
    reviewRequested={new URLSearchParams(search).get('review') === 'wiki'}
    onWikiDraft={isSteward(post.community_id) &&
    communities.some((c) => c.id === post.community_id && c.visibility === 'public')
      ? () =>
          onOpen('wiki', post.community_id, {
            title: post.content?.title || post.text.slice(0, 80),
            text: post.text,
            citations: location.origin + '/square/' + post.id,
          })
      : undefined}
  />{:else if !loading}<div class="etnos-nodata">
    <h2>{m.thread_unavailable()}</h2>
  </div>{/if}
