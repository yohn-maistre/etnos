<script lang="ts">
  import '../../styles/screens/thread.css'
  import { m } from '../../paraglide/messages.js'
  import { tick } from 'svelte'
  import PostCard from './PostCard.svelte'
  import ThreadBranch from './ThreadBranch.svelte'
  import PostComposer from './PostComposer.svelte'
  import Choice from '../../components/Choice.svelte'
  import ThreadWork from '../community/ThreadWork.svelte'
  import DecisionSuggestions from '../aksara/DecisionSuggestions.svelte'
  import ResidentRequests from '../aksara/ResidentRequests.svelte'
  import ThreadEvents from '../events/ThreadEvents.svelte'
  import KamusThreadCard from '../kamus/KamusThreadCard.svelte'
  import * as Dialog from '$lib/components/ui/dialog/index.js'
  import { Button } from '$lib/components/ui/button/index.js'
  import { LoaderCircle, ArrowUpLeft } from '@lucide/svelte'
  import { replyTree } from './thread'
  import { request, type Post, type Community, type Actor, type KamusThreadCards } from '../../lib/api'
  let {
    post,
    replies,
    cursor,
    community,
    actor,
    member,
    onError,
    onRefresh,
    onWikiDraft,
    reviewRequested = false,
  }: {
    post: Post
    replies: Post[]
    cursor: string | null
    community?: Community
    actor: Actor | null
    member: boolean
    onError: (message: string) => void
    onRefresh: () => Promise<void>
    reviewRequested?: boolean
    onWikiDraft?: () => void
  } = $props()
  let knowledgeOpen = $state(false),
    reviewedPost = $state('')
  $effect(() => {
    if (reviewRequested && onWikiDraft && reviewedPost !== post.id) {
      reviewedPost = post.id
      knowledgeOpen = true
    }
  })
  function draftWiki() {
    knowledgeOpen = false
    onWikiDraft?.()
  }
  let sort = $state<'old' | 'new' | 'top'>('old'),
    target = $state<Post | null>(null),
    composer = $state<PostComposer | null>(null),
    extra = $state<Post[]>([]),
    next = $state<string | null>(null),
    busy = $state(false)
  $effect(() => {
    extra = []
    next = cursor
    void post.id
  })
  const nodes = $derived(replyTree([...replies, ...extra], post.id, sort))
  // Kamus cards (src/kamus/kamus-card.ts) for members: one under each post that holds words from a written source.
  let kamusCards = $state<KamusThreadCards | null>(null)
  $effect(() => {
    const id = post.id
    void post.replies
    kamusCards = null
    if (!actor || !member) return
    const abort = new AbortController()
    request<KamusThreadCards>(`/v1/posts/${id}/kamus-cards`, undefined, abort.signal, true)
      .then((next) => { if (!abort.signal.aborted) kamusCards = next.cards.length ? next : null })
      .catch(() => {})
    return () => abort.abort()
  })
  const rootCard = $derived(kamusCards?.cards.find((c) => c.postId === post.id))
  async function replyTo(reply: Post) {
    target = reply
    await tick()
    composer?.focus()
  }
  async function more() {
    if (!next || busy) return
    busy = true
    try {
      const page = await request<{ items: Post[]; nextCursor: string | null }>(
        `/v1/posts/${post.id}/replies?cursor=${next}`,
      )
      const known = new Set([...replies, ...extra].map((p) => p.id))
      extra = [...extra, ...page.items.filter((p) => !known.has(p.id))]
      next = page.nextCursor
    } catch (e) {
      onError(e instanceof Error ? e.message : m.thread_replies_failed())
    } finally {
      busy = false
    }
  }
</script>

<div class="conversation-view">
  {#if post.parent_id}<a
      href={'/square/' + post.parent_id}
      class="thread-parent-link"
    >
      <ArrowUpLeft size={16} />{m.thread_previous_reply()}
    </a>{/if}
  <PostCard
    {post}
    {community}
    loggedIn={!!actor}
    canVote={member}
    detail
    onKnowledge={onWikiDraft
      ? () => {
          knowledgeOpen = true
        }
      : undefined}
    onReply={replyTo}
    onAnswered={() => void onRefresh()}
    {onError}
  />
  {#if rootCard && kamusCards?.lines}<KamusThreadCard communityId={post.community_id} postId={rootCard.postId} text={rootCard.text} words={rootCard.words} lines={kamusCards.lines} />{/if}
  <div class="thread-reply-dock" id="reply">
    {#if post.locked}<p class="thread-empty">
        {m.thread_locked()}
      </p>{:else if actor && member && community}{#key post.id}<PostComposer
          bind:this={composer}
          {actor}
          communities={[community]}
          initialCommunity={community.id}
          parentId={target?.id ?? post.id}
          replyingTo={target?.author.name}
          askAgent={(target ?? post).author.kind === 'agent' ? (target ?? post).author.id : undefined}
          onCancelReply={() => (target = null)}
          compact
          onPosted={async () => {
            target = null
            await onRefresh()
          }}
        />{/key}
    {:else}<Button
        href={actor ? '/communities/' + post.community_id : '/login'}
        variant="ghost"
        class="reply-signin"
      >
        {actor ? m.thread_join_to_reply() : m.thread_login_to_reply()}
      </Button>{/if}
  </div>
  <section id="replies" aria-label={m.thread_replies()} class="thread-discussion">
    {#if community?.visibility==='public'&&community?.publication==='local'}<ResidentRequests postId={post.id} replyCount={post.replies} onAnswered={onRefresh}/>{/if}
    <ThreadEvents postId={post.id} replyCount={post.replies}/>
    <div class="thread-toolbar">
      <h2>
        {m.thread_replies()} <span>
          {post.parent_id ? post.directReplies : post.replies}
        </span>
      </h2>
      <Choice
        aria-label={m.thread_sort()}
        compact
        bind:value={sort}
        items={[
          { value: 'old', label: m.thread_sort_old() },
          { value: 'new', label: m.scope_feed_new() },
          { value: 'top', label: m.thread_sort_top() },
        ]}
      />
    </div>
    {#each nodes as node (node.post.id)}<ThreadBranch
        {node}
        {community}
        loggedIn={!!actor}
        canVote={member}
        rootAuthor={post.author.id}
        {kamusCards}
        onReply={replyTo}
        {onError}
      />{/each}
    {#if next}<div class="thread-more">
        <Button variant="ghost" disabled={busy} onclick={more}>
          {#if busy}<LoaderCircle size={16} class="animate-spin" />{/if}{m.thread_load_earlier()}
        </Button>
        <span>{m.thread_sort_note()}</span>
      </div>{:else if !replies.length}<p class="thread-empty">
        {m.thread_start()}
      </p>{/if}
  </section>
  {#if community?.visibility === 'public'}
    <ThreadWork postId={post.id} />
    {#await import('./RelatedPublicStrip.svelte') then module}<module.default postId={post.id} />{/await}
  {/if}
</div>

{#if onWikiDraft && community?.visibility === 'public'}<Dialog.Root
    bind:open={knowledgeOpen}
  >
    <Dialog.Content class="platform-dialog knowledge-dialog">
      <Dialog.Header>
        <Dialog.Title>{m.thread_wiki_material()}</Dialog.Title><Dialog.Description>
          {m.thread_wiki_material_hint()}
        </Dialog.Description>
      </Dialog.Header>
      <blockquote class="knowledge-source">
        {post.content?.title || post.text.slice(0, 200)}
      </blockquote>
      <DecisionSuggestions postId={post.id} onDraft={draftWiki} /><Button
        variant="outline"
        onclick={draftWiki}
      >
        {m.thread_wiki_draft()}
      </Button>
    </Dialog.Content>
  </Dialog.Root>{/if}
