<script module lang="ts">
  export type DialogKind = 'compose' | 'community' | 'wiki' | 'proposal' | 'manage' | 'join'
  /** Fields a caller fills in when it opens a dialog: the kind of post, a shared link, the entry a post is about, or
   * a wiki draft taken from a thread. */
  export type DialogPreset = {
    kind?: string
    url?: string
    place?: { id: string; title: string } | null
    title?: string
    text?: string
    citations?: string
  }
</script>

<script lang="ts">
  // The shell's dialogs: the composer, a new community, a wiki page or a proposed change, a join request, and the
  // manage dialog of a community, with the draft guard that asks before a draft is thrown away.
  import { untrack } from 'svelte'
  import { X, ArrowUpRight, Send, LoaderCircle } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js'
  import * as Dialog from '$lib/components/ui/dialog/index.js'
  import type PostComposer from './PostComposer.svelte'
  import type { LabelCtx } from '../community/CommunityLabels.svelte'
  import { rememberLink } from '../community/founding-links'
  import { communityUi } from '../community/community-ui.svelte.ts'
  import { readWikiDraft, saveWikiDraft, removeWikiDraft, clearWikiDrafts } from '../knowledge/wiki/wiki-drafts'
  import { screens } from '../../lib/lazy-screens'
  import { notify, dismissNotifications } from '../../lib/notifications.svelte'
  import { mutate, work } from '../../lib/busy.svelte'
  import { request, type Auth, type Community, type Membership, type Post, type WikiPage } from '../../lib/api'
  import { m } from '../../paraglide/messages.js'

  let {
    modal = $bindable(null),
    communities = $bindable(),
    auth,
    memberships,
    selectedPage,
    contextCommunity,
    navigate,
    onLoad,
  }: {
    modal: DialogKind | null
    communities: Community[]
    auth: Auth
    memberships: Membership[]
    selectedPage: WikiPage | null
    /** The community a new post starts in: the community or thread on screen, when the reader is a member. */
    contextCommunity: string | undefined
    navigate: (href: string) => void
    onLoad: () => Promise<void>
  } = $props()
  const isMember = (id: string) => memberships.some((m) => m.community_id === id)
  const isSteward = (id: string) =>
    memberships.some(
      (m) => m.community_id === id && ['owner', 'moderator'].includes(m.role),
    )
  let composeUrl = $state(''),
    composeKind = $state('')
  let composerApi = $state<PostComposer | null>(null)
  let wikiRequestKey = $state('')
  // A story started from a place lands in that place once published.
  // The entry a new post starts out about (Percakapan): an entry's address, or a context id, which is an alias of one.
  let composePlace = $state<{ id: string; title: string } | null>(null)
  let communityAdmission = $state<'open' | 'approval'>('open')
  let communityKind = $state('')
  // The three optional creation fields (CommunityLabels.svelte): Tentang apa atau di mana, Bahasa yang dipakai, Dikelola oleh.
  let communityAbout = $state<LabelCtx[]>([]),
    communityLanguages = $state<LabelCtx[]>([]),
    communityGroup = $state('')
  let composeState = $state({ dirty: false, busy: false, canSubmit: false }),
    discardDraft = $state(false)
  function closeModal() {
    if (modal === 'wiki' || modal === 'proposal') {
      if (work.busy) return
      if (wikiDirty) {
        discardDraft = true
        return
      }
    }
    if (modal === 'compose') {
      if (composeState.busy) return
      if (composeState.dirty) {
        discardDraft = true
        return
      }
    }
    modal = null
  }
  let text = $state(''),
    title = $state(''),
    description = $state(''),
    visibility = $state<Community['visibility'] | ''>(''),
    communityId = $state(''),
    citations = $state(''),
    language = $state('id'),
    perspective = $state(''),
    modalError = $state('')
  let wikiDraftPage = $state(''),
    wikiDraftOwner = $state(''),
    wikiBase = $state<string | null>(null),
    wikiBaseline = $state(''),
    wikiDraftStatus = $state(''),
    wikiRestored = $state(false)
  const wikiSignature = $derived(
    JSON.stringify({
      text,
      title,
      citations,
      language,
      perspective,
      communityId,
    }),
  )
  const wikiDirty = $derived(
    (modal === 'wiki' || modal === 'proposal') &&
      wikiSignature !== wikiBaseline,
  )
  const wikiConflict = $derived(
    modal === 'proposal' && wikiBase !== selectedPage?.revision_id,
  )
  $effect(() => {
    if (
      (modal === 'wiki' || modal === 'proposal') &&
      wikiDirty &&
      wikiDraftOwner &&
      wikiDraftOwner === auth.actor?.id
    ) {
      const draft = {
        page: wikiDraftPage,
        community: communityId,
        base: wikiBase,
        text,
        title,
        citations,
        language,
        perspective,
        requestKey: wikiRequestKey,
        saved: Date.now(),
      }
      wikiDraftStatus = saveWikiDraft(wikiDraftOwner, draft)
        ? m.app_draft_saved()
        : m.app_draft_unsaved()
    }
  })
  let previousDraftActor: string | undefined
  $effect(() => {
    const current = auth.actor?.id
    if (previousDraftActor && previousDraftActor !== current) {
      clearWikiDrafts(previousDraftActor)
      untrack(() => {
        if (modal === 'wiki' || modal === 'proposal') modal = null
      })
    }
    previousDraftActor = current
  })
  function forgetWikiDraft() {
    if (wikiDraftOwner && wikiDraftPage)
      removeWikiDraft(wikiDraftOwner, wikiDraftPage)
  }
  let joinRequests = $state<
      { actor_id: string; message: string; state: string }[]
    >([]),
    reports = $state<
      { id: string; post_id: string; reason: string; state: string }[]
    >([])
  let moderation = $state<{
    posts: {
      id: string
      text: string
      hidden: number
      locked: number
      pinned: number
    }[]
    events: {
      post_id: string
      action: string
      reason: string
      created: number
    }[]
  }>({ posts: [], events: [] })
  export function open(kind: DialogKind, id = '', preset: DialogPreset = {}) {
    if (!auth.actor) {
      navigate('/login')
      return
    }
    composeState = { dirty: false, busy: false, canSubmit: false }
    composeUrl = ''
    composeKind = ''
    composePlace = null
    communityAdmission = 'open'
    communityKind = ''
    communityAbout = []
    communityLanguages = []
    communityGroup = ''
    dismissNotifications()
    modal = kind
    wikiRequestKey = crypto.randomUUID()
    const contextual=kind==='compose'?contextCommunity:undefined
    communityId = id || (contextual&&isMember(contextual)?contextual:'') || memberships[0]?.community_id || communities[0]?.id || ''
    text = ''
    title = ''
    description = ''
    citations = ''
    perspective = auth.actor?.name ?? ''
    modalError = ''
    visibility = ''
    if (kind === 'wiki' || kind === 'proposal') {
      wikiDraftOwner = auth.actor.id
      wikiDraftPage = kind === 'proposal' ? selectedPage!.id : 'new'
      wikiBase =
        kind === 'proposal' ? (selectedPage?.revision_id ?? null) : null
      if (kind === 'proposal') {
        communityId = selectedPage!.community_id
        text = selectedPage?.revision?.text ?? ''
        language = selectedPage?.revision?.language ?? 'id'
        citations = selectedPage?.revision?.citations.join('\n') ?? ''
      }
      wikiBaseline = JSON.stringify({
        text,
        title,
        citations,
        language,
        perspective,
        communityId,
      })
      wikiRestored = false
      wikiDraftStatus = ''
      const draft = readWikiDraft(wikiDraftOwner, wikiDraftPage)
      if (
        draft &&
        communities.some(
          (c) =>
            c.id === draft.community &&
            c.visibility === 'public' &&
            isMember(c.id),
        )
      ) {
        communityId = draft.community
        wikiBase = draft.base
        text = draft.text
        title = draft.title
        citations = draft.citations
        language = draft.language
        perspective = draft.perspective
        wikiRequestKey = draft.requestKey
        wikiRestored = true
      }
    }
    if (kind === 'manage') void manage(id)
    // What the caller fills in after opening, as it did when this lived in App.svelte: a thread's text for a wiki
    // draft is set after any saved draft was restored.
    if (preset.kind !== undefined) composeKind = preset.kind
    if (preset.url !== undefined) composeUrl = preset.url
    if (preset.place !== undefined) composePlace = preset.place
    if (preset.title !== undefined) title = preset.title
    if (preset.text !== undefined) text = preset.text
    if (preset.citations !== undefined) citations = preset.citations
  }
  async function manage(id: string) {
    try {
      ;[joinRequests, reports, moderation] = await Promise.all([
        request<typeof joinRequests>(`/v1/communities/${id}/requests`),
        request<typeof reports>(`/v1/communities/${id}/reports`),
        request<typeof moderation>(`/v1/communities/${id}/moderation`),
      ])
    } catch (e) {
      modalError =
        e instanceof Error ? e.message : m.app_queue_failed()
    }
  }
  async function submit() {
    if (work.busy) return
    work.busy = true
    modalError = ''
    try {
      if (modal === 'compose') {
        const p = await request<Post>('/v1/posts', { communityId, text })
        modal = null
        navigate('/square/' + p.id)
      } else if (modal === 'community') {
        if (!visibility) return
        // A new community waits for a second person before anyone else can see it (founding.ts). Its labels, its
        // languages and its lembaga go in the same request; a hidden community takes no labels.
        const kind = communityKind && visibility !== 'hidden-private' ? await request<{ id: string }>('/v1/contexts/' + communityKind).catch(() => null) : null
        const listed = visibility !== 'hidden-private'
        const c = await request<Community & { token: string }>('/v1/communities', {
          title,
          description,
          visibility,
          admission: visibility === 'public' ? communityAdmission : 'invite',
          forming: true,
          about: listed ? [...new Set([...communityAbout.map((x) => x.id), ...(kind ? [kind.id] : [])])].slice(0, 10) : [],
          languages: listed ? communityLanguages.map((x) => x.id) : [],
          groupId: communityGroup || null,
        })
        rememberLink(c.id, c.token)
        modal = null
        navigate('/communities/' + c.id)
      } else if (modal === 'join') {
        await request(`/v1/communities/${communityId}/requests`, {
          message: text,
        })
        modal = null
        notify(m.app_join_requested())
      } else if (modal === 'wiki') {
        const p = await request<WikiPage>(
          `/v1/communities/${communityId}/wiki`,
          {
            title,
            requestKey: wikiRequestKey,
            draft: {
              text,
              citations: citations
                .split('\n')
                .map((x) => x.trim())
                .filter(Boolean),
              language,
              perspective:
                perspective || auth.actor?.name || m.app_community_contribution(),
            },
          },
        )
        forgetWikiDraft()
        modal = null
        navigate('/wiki/' + p.id)
      } else if (modal === 'proposal' && selectedPage) {
        if (wikiConflict)
          throw Error(
            m.app_revision_changed(),
          )
        await request(`/v1/wiki/${selectedPage.id}/proposals`, {
          baseRevision: wikiBase,
          text,
          citations: citations
            .split('\n')
            .map((x) => x.trim())
            .filter(Boolean),
          language,
          perspective,
        })
        forgetWikiDraft()
        modal = null
        await onLoad()
        notify(m.app_proposal_sent())
      }
    } catch (e) {
      modalError =
        e instanceof Error
          ? e.message
          : m.app_status_unknown()
    } finally {
      work.busy = false
    }
  }
  /** Whether leaving the page now would lose a draft or a write in progress. */
  export function blocksUnload() {
    return wikiDirty || ((modal === 'wiki' || modal === 'proposal') && work.busy) || (modal === 'compose' && (composeState.dirty || composeState.busy))
  }
</script>

<Dialog.Root
  open={modal !== null}
  onOpenChange={(value) => {
    if (!value) closeModal()
  }}
>
  <Dialog.Content
    class={'platform-dialog' + (modal === 'compose' ? ' compose-dialog' : '')}
    showCloseButton={modal !== 'compose'}
    springEntrance={modal === 'compose'}
    onEscapeKeydown={(event) => {
      if (modal === 'compose' || modal === 'wiki' || modal === 'proposal') {
        event.preventDefault()
        closeModal()
      }
    }}
    onInteractOutside={(event) => {
      if (modal === 'compose' || modal === 'wiki' || modal === 'proposal') {
        event.preventDefault()
        if (!discardDraft) closeModal()
      }
    }}
  >
    <Dialog.Header>
      {#if modal === 'compose'}<Button
          variant="ghost"
          size="icon"
          class="compose-cancel"
          aria-label={m.modal_close_composer()}
          disabled={composeState.busy}
          onclick={closeModal}
        >
          <X size={19} />
        </Button>
        <Button
          class="compose-submit"
          disabled={!composeState.canSubmit}
          onclick={() => composerApi?.send()}
        >
          {m.shell_post()}
        </Button>{/if}
      <Dialog.Title>
        {modal === 'compose'
          ? m.shell_new_post()
          : modal === 'community'
            ? m.modal_new_community()
            : modal === 'wiki'
              ? m.modal_wiki_page()
              : modal === 'proposal'
                ? m.modal_propose()
                : modal === 'join'
                  ? m.community_request_join()
                  : m.modal_manage()}
      </Dialog.Title><Dialog.Description class="sr-only">
        {m.modal_description()}
      </Dialog.Description>
    </Dialog.Header>
    {#if modal === 'manage'}<div class="etnos-stack" style="margin-top:20px">
        {#if communities.find((c) => c.id === communityId)}{#await screens.settings() then panel}<panel.default
            community={communities.find((c) => c.id === communityId)!}
            onSaved={(next) => (communities = communities.map((c) => (c.id === next.id ? { ...c, ...next } : c)))}
          />{/await}<section class="community-labels-settings" aria-label={m.modal_labels()}><h3 style="font-size:15px;margin:0 0 10px">{m.modal_labels()}</h3>{#await screens.labels() then panel}<panel.default {communityId} hidden={communities.find((c) => c.id === communityId)?.visibility === 'hidden-private'} onSaved={() => { communityUi.labelsTick++; delete communityUi.kamusStarted[communityId] }} />{/await}</section>{#await screens.seasons() then panel}<panel.default {communityId} />{/await}{/if}
        <h3 style="font-size:15px">{m.modal_join_requests()}</h3>
        {#each joinRequests.filter((r) => r.state === 'pending') as r}<article
            class="etnos-review"
          >
            <p>{r.message}</p>
            <div class="cx-actions">
              <Button
                class="cx-button small"
                disabled={work.busy}
                onclick={() =>
                  mutate(async () => {
                    await request(`/v1/communities/${communityId}/decide`, {
                      actorId: r.actor_id,
                      approve: true,
                    })
                    await manage(communityId)
                  })}
                type="button"
                variant="outline"
              >
                {m.modal_accept()}
              </Button>
              <Button
                class="cx-button small"
                disabled={work.busy}
                onclick={() =>
                  mutate(async () => {
                    await request(`/v1/communities/${communityId}/decide`, {
                      actorId: r.actor_id,
                      approve: false,
                    })
                    await manage(communityId)
                  })}
                type="button"
                variant="outline"
              >
                {m.modal_decline()}
              </Button>
            </div>
          </article>{/each}{#if !joinRequests.some((r) => r.state === 'pending')}<p
            class="cx-hint"
          >
            {m.modal_no_requests()}
          </p>{/if}
        <h3 style="font-size:15px">{m.modal_reports()}</h3>
        {#each reports.filter((r) => r.state === 'open') as r}<article
            class="etnos-review"
          >
            <a
              href={'/square/' + r.post_id}
              class="cx-text-link"
              onclick={() => (modal = null)}
            >
              {m.modal_see_post()}<ArrowUpRight size={13} />
            </a>
            <p>{r.reason}</p>
            <Button
              class="cx-button small"
              disabled={work.busy}
              onclick={() =>
                mutate(async () => {
                  await request(`/v1/reports/${r.id}/decide`, {
                    state: 'resolved',
                    decision: 'Ditinjau pengelola melalui ETNOS',
                  })
                  await manage(communityId)
                })}
              type="button"
              variant="outline"
            >
              {m.modal_mark_reviewed()}
            </Button>
          </article>{/each}{#if !reports.some((r) => r.state === 'open')}<p
            class="cx-hint"
          >
            {m.modal_no_reports()}
          </p>{/if}
      </div>
      <details class="form-details">
        <summary>{m.modal_moderation()}</summary>
        {#each moderation.posts as item}<div class="etnos-review">
            <a href={'/square/' + item.id}>
              {item.text.slice(0, 120) || m.shell_post()}
            </a>
            <small>
              {item.hidden ? m.modal_hidden() : ''}
              {item.locked ? m.modal_locked() : ''}
              {item.pinned ? m.modal_pinned() : ''}
            </small>
            {#if item.hidden}<Button
                variant="outline"
                size="sm"
                onclick={async () => {
                  try {
                    await request(`/v1/posts/${item.id}/moderate`, {
                      action: 'restore',
                      reason: 'Ditinjau melalui antrean moderator',
                    })
                    await manage(communityId)
                  } catch (e) {
                    modalError =
                      e instanceof Error ? e.message : m.common_not_saved()
                  }
                }}
              >
                {m.modal_restore()}
              </Button>{/if}
          </div>{/each}{#each moderation.events.slice(0, 20) as event}<p
            class="cx-hint"
          >
            {event.action} · {event.reason}
          </p>{/each}{#if !moderation.events.length}<p class="cx-hint">
            {m.modal_no_actions()}
          </p>{/if}
      </details>
    {:else if modal === 'compose' && auth.actor}{#await screens.composer() then panel}<panel.default
        bind:this={composerApi}
        onStateChange={(state) => (composeState = state)}
        actor={auth.actor}
        communities={communities.filter((c) => isMember(c.id))}
        initialCommunity={communityId}
        initialUrl={composeUrl}
        initialKind={composeKind}
        initialTentang={composePlace ? [{ slug: composePlace.id, title: composePlace.title, label: '' }] : []}
        onPosted={async (post) => {
          composeState = { dirty: false, busy: false, canSubmit: false }
          try {
            sessionStorage.setItem('etnos.asked.' + post.id, '1')
          } catch {
            /* Optional: only decides whether this tab follows an Aksara request. */
          }
          modal = null
          composePlace = null
          navigate('/square/' + post.id)
        }}
      />{/await}{:else}<form
        class="cx-form creation-form"
        style="margin-top:18px"
        onsubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        {#if modal === 'wiki'}<Label>
            {m.shell_nav_communities()}
            {#await screens.choice() then panel}<panel.default
              bind:value={communityId}
              required
              items={communities
                .filter((c) => isSteward(c.id) && c.visibility === 'public')
                .map((c) => ({ value: c.id, label: m.modal_public_suffix({ name: c.title }) }))}
            />{/await}
          </Label>{/if}
        {#if modal === 'community'}{#await screens.kindPicker() then panel}<panel.default
            bind:value={communityKind}
            onPick={(k) => {
              if (!k) return
              visibility = k.visibility
              if (k.admission !== 'invite') communityAdmission = k.admission
            }}
          />{/await}{/if}
        {#if modal === 'community' || modal === 'wiki'}<Label>
            {m.modal_name()}
            <Input bind:value={title} maxlength={160} required />
          </Label>{/if}
        {#if modal === 'community'}<Label>
            {m.modal_about_community()}
            <Textarea
              bind:value={description}
              maxlength={2000}
              rows={3}
              placeholder={m.modal_about_placeholder()}
              required
            ></Textarea>
          </Label>
          <Label>
            {m.modal_who_reads()}
            {#await screens.choice() then panel}<panel.default
              bind:value={visibility}
              required
              aria-label={m.modal_who_reads()}
              items={[
                {
                  value: 'public',
                  label: m.modal_reads_public(),
                },
                {
                  value: 'listed-private',
                  label: m.modal_reads_listed(),
                },
                { value: 'hidden-private', label: m.modal_reads_hidden() },
              ]}
            />{/await}
          </Label>
          {#if visibility === 'public'}<Label>
              {m.modal_who_joins()}
              {#await screens.choice() then panel}<panel.default
                bind:value={communityAdmission}
                aria-label={m.modal_who_joins()}
                items={[
                  { value: 'open', label: m.modal_joins_open() },
                  { value: 'approval', label: m.modal_joins_approval() },
                ]}
              />{/await}
            </Label>{/if}
          {#if visibility}<div class="audience-notice" role="status">
              <strong>
                {visibility === 'public'
                  ? m.modal_notice_public()
                  : visibility === 'listed-private'
                    ? m.modal_notice_listed()
                    : m.modal_notice_hidden()}
              </strong>
              <p>
                {visibility === 'public'
                  ? communityAdmission === 'open'
                    ? m.modal_notice_open()
                    : m.modal_notice_approval()
                  : m.modal_notice_invite()}
              </p>
            </div>{/if}
          {#await screens.labels() then panel}<panel.default hidden={visibility === 'hidden-private'} bind:about={communityAbout} bind:languages={communityLanguages} bind:groupId={communityGroup} />{/await}{/if}
        {#if modal === 'join'}<Label>
            {m.modal_join_message()}<Textarea
              bind:value={text}
              maxlength={500}
              placeholder={m.modal_join_placeholder()}
              required
              rows={5}
            />
          </Label>{/if}
        {#if modal === 'wiki' || modal === 'proposal'}
          <div class="wiki-draft-notice">
            <p>{m.wiki_draft_notice()}</p>
            {#if wikiRestored}<strong>
                {m.wiki_draft_restored()}
              </strong>{/if}
            {#if wikiDraftStatus}<small role="status">
                {wikiDraftStatus}
              </small>{/if}
            {#if wikiConflict}<p role="alert">
                {m.wiki_draft_conflict()}
              </p>
              <a
                href={'/wiki/' + selectedPage?.id}
                target="_blank"
                rel="noopener"
              >
                {m.wiki_open_latest()}
              </a>
              <Button
                type="button"
                variant="outline"
                onclick={() => (wikiBase = selectedPage?.revision_id ?? null)}
              >
                {m.wiki_use_latest()}
              </Button>{/if}
          </div>
          <div class="wiki-editor-field">
            <Label>
              {m.wiki_body()}
            </Label>{#await import('./DocumentEditor.svelte') then module}<module.default
                bind:value={text}
                label={m.wiki_body_label()}
                max={50000}
                disabled={work.busy}
              />{/await}
          </div>
          <details class="wiki-draft-details" open>
            <summary>{m.wiki_sources_details()}</summary>
            <Label>
              {m.wiki_sources()}<Textarea
                bind:value={citations}
                placeholder={m.wiki_sources_placeholder()}
                rows={3}
              />
            </Label><Label>
              {m.wiki_language()}<Input bind:value={language} maxlength={40} required />
            </Label><Label>
              {m.wiki_attribution()}<Input
                bind:value={perspective}
                maxlength={300}
                required
              />
            </Label>
          </details>
          <p class="cx-hint">
            {m.wiki_draft_private()}
          </p>
        {/if}
        {#if modalError}<p class="cx-form-error" role="alert">
            {modalError}
          </p>{/if}
        <div class="creation-submit">
          <Button
            class="cx-button primary"
            disabled={work.busy ||
              wikiConflict ||
              (modal === 'community' && !visibility) ||
              ((modal === 'wiki' || modal === 'proposal') &&
                (!text.trim() || text.length > 50000)) ||
              (modal === 'wiki' && !communityId)}
            type="submit"
            variant="default"
          >
            {#if work.busy}<LoaderCircle size={15} />{/if}{modal === 'join'
              ? m.modal_send_request()
              : modal === 'proposal' || modal === 'wiki'
                ? m.modal_submit_review()
                : m.modal_create()}<Send size={14} />
          </Button>
        </div>
      </form>{/if}
  </Dialog.Content>
</Dialog.Root>

<AlertDialog.Root bind:open={discardDraft}>
  <AlertDialog.Content class="draft-confirm">
    <AlertDialog.Header>
      <AlertDialog.Title>{m.draft_discard_title()}</AlertDialog.Title><AlertDialog.Description
      >
        {modal === 'wiki' || modal === 'proposal'
          ? m.draft_discard_wiki()
          : m.draft_discard_post()}
      </AlertDialog.Description>
    </AlertDialog.Header><AlertDialog.Footer>
      <AlertDialog.Cancel>{m.draft_keep_writing()}</AlertDialog.Cancel><AlertDialog.Action
        onclick={() => {
          if (modal === 'wiki' || modal === 'proposal') forgetWikiDraft()
          composeState = { dirty: false, busy: false, canSubmit: false }
          modal = null
          discardDraft = false
        }}
      >
        {m.draft_discard()}
      </AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>

