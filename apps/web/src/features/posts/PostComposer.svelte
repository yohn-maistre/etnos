<script lang="ts">
  import '../../styles/screens/composer.css'
  import { m } from '../../paraglide/messages.js'
  import { intlLocale } from '../../lib/i18n.ts'
  import { avatarTone } from '../../lib/avatar-tone'
  import { firstPostUrl } from './post-links'
  import { onDestroy, tick, untrack } from 'svelte'
  import {
    ShoppingBag,
    ImagePlus,
    Bold,
    Globe,
    LockKeyhole,
    X,
    LoaderCircle,
    Link,
    Heading,
    ShieldAlert,
    Vote,
    CalendarDays,
    Code,
    Plus,
    ArrowUp,
    Sparkle,
    Mic,
    Briefcase,
    Luggage,
    Smile,
    FileText,
    MapPin,
    SlidersHorizontal,
    ChevronRight,
    Check,
    Eye,
    Pencil,
  } from '@lucide/svelte'
  import * as Avatar from '$lib/components/ui/avatar/index.js'
  import Choice from '../../components/Choice.svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import {
    request,
    ApiError,
    initials,
    type Actor,
    type Community,
    type Post,
    type PostContent,
    type PostGif,
    type PostLongText,
    type ResidentChoice,
    type Season,
  } from '../../lib/api'
  import PostText from './PostText.svelte'
  import TentangPicker from './TentangPicker.svelte'
  import { askTandai, type Tag } from './tentang.svelte.ts'
  import { markdown, videoEmbed, directVideo } from '../../lib/markdown'
  import VideoPreview from './VideoPreview.svelte'
  import { OBSERVATORY_NAME } from '../knowledge/observatory-name.ts'
  import { eventAsk } from '../events/event-time'
  import LinkPreview from './LinkPreview.svelte'
  import * as Dropdown from '$lib/components/ui/dropdown-menu/index.js'
  import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js'
  import { prepareImage, uploadImages, type ImageDraft } from './media'
  import VoiceRecorder from './VoiceRecorder.svelte'
  import { uploadVoiceDraft, consumeSharedVoice, clearSharedVoice, prepareVoiceFile, type VoiceDraft } from './voice'
  import type DocumentEditor from './DocumentEditor.svelte'

  type ThreadPartDraft = { id: string; text: string }
  type PendingThreadPart = {
    key: string
    endpoint: string
    payload: Record<string, unknown>
    postedId?: string
  }

  let documentEditor = $state<DocumentEditor | null>(null)
  async function insertImage(image: ImageDraft) {
    processing = true
    try {
      await uploadImages(communityId, [image])
      documentEditor?.insertImage(image.uploaded!.url, image.alt)
    } catch (e) {
      error = e instanceof Error ? e.message : m.composer_image_insert_failed()
    } finally {
      processing = false
    }
  }
  let {
    actor,
    communities,
    initialCommunity,
    parentId,
    replyingTo,
    askAgent,
    onCancelReply,
    onPosted,
    onStateChange,
    compact = false,
    initialUrl = '',
    initialKind = '',
    initialText = '',
    initialTentang = [],
  }: {
    actor: Actor
    communities: Community[]
    initialCommunity: string
    parentId?: string
    replyingTo?: string
    /** Aksara identity that wrote the post being replied to; a reply to it asks it by default. */
    askAgent?: string
    onCancelReply?: () => void
    onPosted: (post: Post) => void | Promise<void>
    onStateChange?: (state: {
      dirty: boolean
      busy: boolean
      canSubmit: boolean
    }) => void
    initialUrl?: string
    initialKind?: string
    initialText?: string
    /** Entries the post starts out about, such as the entry page it was written from. */
    initialTentang?: Tag[]
    compact?: boolean
  } = $props()

  let communityId = $state(untrack(() => initialCommunity)),
    text = $state(untrack(() => initialText)),
    title = $state(''),
    url = $state(untrack(() => initialUrl)),
    warning = $state(''),
    showTitle = $state(untrack(() => initialKind === 'offering')),
    showUrl = $state(false),
    showWarning = $state(false),
    format = $state(untrack(() => communities.find((c) => c.id === initialCommunity)?.publication === 'local')),
    showFormatting = $state(false),
    preview = $state(false),
    kind = $state(untrack(() => initialKind)),
    pollOptions = $state(['', '']),
    pollDays = $state('3'),
    pollMode = $state<'standard' | 'pilih-satu' | 'tebak-dulu'>('standard'),
    pollCategory = $state<'' | 'bahasa' | 'budaya' | 'layanan-publik' | 'riset'>(''),
    pollEntrySlug = $state(''),
    pollRevealStat = $state(''),
    pollRevealSource = $state(''),
    pollRevealUrl = $state(''),
    pollRevealAnswer = $state(''),
    kiosRulesList = $state<{ key: string; label: string }[]>([]),
    offerKind = $state('offer'),
    offerPrice = $state(''),
    offerUnit = $state(''),
    offerDays = $state('30'),
    eventTime = $state(''),
    eventLocation = $state(''),
    peluangCat = $state<'beasiswa' | 'hibah' | 'kerja' | 'pelatihan'>('beasiswa'),
    peluangOrg = $state(''),
    peluangLoc = $state(''),
    peluangDeadline = $state(''),
    peluangUrl = $state(''),
    bagasiKind = $state<'bawa' | 'titip'>('bawa'),
    bagasiFrom = $state(''),
    bagasiTo = $state(''),
    bagasiDate = $state(''),
    bagasiCap = $state(''),
    gifDraft = $state<PostGif | null>(null),
    longTextDraft = $state<PostLongText | null>(null),
    longTextOpen = $state(false),
    longTextLoaded = $state(false),
    activePicker = $state<'gif' | 'emoji' | null>(null),
    showTentang = $state(false),
    continuations = $state<ThreadPartDraft[]>([]),
    activeTarget = $state<string>('root'),
    pendingThread = $state<{ parts: PendingThreadPart[] } | null>(null),
    images = $state<ImageDraft[]>([]),
    showVoice = $state(false),
    voiceDraft = $state<VoiceDraft | null>(null),
    busy = $state(false),
    processing = $state(false),
    error = $state(''),
    altKey = $state(''),
    field = $state<HTMLTextAreaElement | null>(null),
    picker = $state<HTMLInputElement | null>(null),
    form = $state<HTMLFormElement | null>(null)
  let kiosRulesLoaded = false
  $effect(() => {
    if (kind !== 'offering' || kiosRulesLoaded) return
    kiosRulesLoaded = true
    request<{ key: string; label: string }[]>('/v1/kios/rules', undefined, undefined, true)
      .then((rules) => {
        if (Array.isArray(rules)) kiosRulesList = rules
      })
      .catch(() => {
        kiosRulesLoaded = false
      })
  })

  const continuationFields = new Map<string, HTMLTextAreaElement>()
  const pending = $derived(!!pendingThread)
  const canThread = $derived(!parentId && !compact && kind !== 'offering')
  const totalParts = $derived(1 + continuations.length)

  const detectedUrl = $derived(url.trim() || firstPostUrl(text, format))
  const destination = $derived(communities.find((c) => c.id === communityId))
  // Percakapan: what the post is about. Only an opening post in a public community carries tags.
  let tentangTags = $state<Tag[]>(untrack(() => initialTentang))
  const tentangOn = $derived(!parentId && !compact && kind !== 'offering' && destination?.visibility === 'public')

  // Seasons the destination community named; the picker shows only when it has some.
  let seasons = $state<Season[]>([]),
    season = $state('')
  const seasonCache = new Map<string, Season[]>()
  $effect(() => {
    const id = communityId
    season = ''
    if (!id || parentId) return void (seasons = [])
    const known = seasonCache.get(id)
    if (known) return void (seasons = known)
    seasons = []
    request<Season[]>(`/v1/communities/${id}/seasons`)
      .then((rows) => {
        const usable = rows.filter((s) => !s.archived)
        seasonCache.set(id, usable)
        if (communityId === id) seasons = usable
      })
      .catch(() => {})
  })

  // In a community with a Kamus, a post may carry its Indonesian translation (Artinya).
  let kamusOn = $state(false),
    artinya = $state(''),
    artinyaOpen = $state(false)
  const kamusCache = new Map<string, boolean>()
  $effect(() => {
    const id = communityId
    kamusOn = false
    if (!id) return
    if (kamusCache.has(id)) return void (kamusOn = kamusCache.get(id)!)
    request<{ settings: { language: string } }>(`/v1/communities/${encodeURIComponent(id)}/kamus?limit=0`, undefined, undefined, true)
      .then((k) => {
        kamusCache.set(id, !!k.settings.language)
        if (communityId === id) kamusOn = !!k.settings.language
      })
      .catch(() => {})
  })

  let sharedVoice = $state(false)
  let checkedSharedVoice = false
  // PWA share_target ("Titip Suara"): load forwarded audio with community protocol and explicit speaker-consent reminder.
  $effect(() => {
    if (parentId || compact || checkedSharedVoice || typeof window === 'undefined') return
    checkedSharedVoice = true
    void consumeSharedVoice().then(async (shared) => {
      if (!shared) return
      try {
        const prepared = await prepareVoiceFile(shared.file)
        prepared.protocol = 'community'
        voiceDraft = prepared
        sharedVoice = true
        showVoice = true
        if (shared.text && !text.trim()) text = shared.text
        if (shared.title && !title.trim()) {
          title = shared.title
          showTitle = true
        }
      } catch (e) {
        void clearSharedVoice()
        error = e instanceof Error ? e.message : m.composer_shared_recording_failed()
      }
    })
  })
  $effect(() => {
    if (sharedVoice && !voiceDraft) sharedVoice = false
  })

  let mentionChoices = $state<ResidentChoice[]>([]),
    mentionLoading = $state(false),
    mentionError = $state(''),
    selectedMention = $state<(ResidentChoice & { communityId: string; implicit?: boolean; bare?: boolean }) | null>(null),
    implicitDeclined = $state(false)
  const mentionEligible = $derived(
    destination?.visibility === 'public' &&
      destination?.publication === 'local' &&
      actor.kind === 'human' &&
      kind !== 'offering' &&
      !warning.trim(),
  )
  const askedEvent = $derived(actor.kind === 'human' && kind !== 'offering' ? eventAsk(text) : null)
  const strayAksara = $derived(mentionEligible && !selectedMention && !askedEvent && /@aksara/i.test(text))
  const strayChoice = $derived(strayAksara ? mentionChoices.find((c) => c.available && c.choiceKey) : undefined)
  const textLimit = $derived(selectedMention ? 4000 : destination?.publication === 'atproto' ? 6000 : 20000)

  $effect(() => {
    const id = communityId,
      enabled = mentionEligible,
      controller = new AbortController()
    mentionChoices = []
    mentionError = ''
    mentionLoading = enabled
    if (enabled)
      request<ResidentChoice[]>('/v1/resident/choices?community=' + encodeURIComponent(id), undefined, controller.signal, true)
        .then((result) => {
          if (!controller.signal.aborted) mentionChoices = result
        })
        .catch(() => {
          if (!controller.signal.aborted) mentionError = m.composer_aksara_check_failed()
        })
        .finally(() => {
          if (!controller.signal.aborted) mentionLoading = false
        })
    return () => controller.abort()
  })
  $effect(() => {
    if (
      selectedMention &&
      (!mentionEligible ||
        selectedMention.communityId !== communityId ||
        (!selectedMention.implicit && !selectedMention.bare && !text.includes('](/people/' + selectedMention.actor.id + ')')))
    )
      selectedMention = null
  })
  // A reply under an Aksara post is a question to that Aksara unless the person turns it off.
  $effect(() => {
    if (!askAgent || selectedMention || implicitDeclined || !parentId) return
    const choice = mentionChoices.find((c) => c.actor.id === askAgent && c.available && c.choiceKey)
    if (choice) selectedMention = { ...choice, communityId, implicit: true }
  })
  $effect(() => {
    void askAgent
    implicitDeclined = false
  })

  const continuationsOverLimit = $derived(continuations.some((part) => part.text.length > textLimit))
  const hasContent = $derived(
    !!(
      text.trim() ||
      title.trim() ||
      url.trim() ||
      images.length ||
      voiceDraft ||
      gifDraft ||
      longTextDraft?.body.trim() ||
      kind
    ),
  )

  $effect(() => {
    onStateChange?.({
      dirty: hasContent || continuations.some((p) => p.text.trim().length > 0),
      busy: busy || processing,
      canSubmit:
        hasContent &&
        text.length <= textLimit &&
        !continuationsOverLimit &&
        !!destination &&
        !busy &&
        !processing,
    })
  })

  let lastCommunity = untrack(() => initialCommunity),
    audiencePending = $state('')
  function changeDestination(next: string) {
    const before = communities.find((c) => c.id === lastCommunity),
      after = communities.find((c) => c.id === next)
    if (after?.publication === 'atproto' && format && text.trim()) {
      error = m.composer_format_local_only()
      return false
    }
    if (hasContent && before && before.visibility !== 'public' && after?.visibility === 'public') {
      audiencePending = next
      return false
    }
    if (!hasContent) format = after?.publication === 'local'
    lastCommunity = next
    return true
  }

  onDestroy(() => {
    images.forEach((image) => URL.revokeObjectURL(image.preview))
    if (voiceDraft) URL.revokeObjectURL(voiceDraft.previewUrl)
    if (sharedVoice) void clearSharedVoice()
  })

  function remove(key: string) {
    const image = images.find((i) => i.key === key)
    if (image?.uploaded) documentEditor?.removeImage(image.uploaded.url)
    if (image) URL.revokeObjectURL(image.preview)
    images = images.filter((i) => i.key !== key)
  }

  async function add(files: FileList | null) {
    if (!files || processing || busy || pending) return
    processing = true
    error = ''
    try {
      if (images.length + files.length > 4) throw Error(m.composer_max_images())
      for (const file of Array.from(files)) images = [...images, await prepareImage(file)]
    } catch (e) {
      error = e instanceof Error ? e.message : m.composer_image_add_failed()
    } finally {
      processing = false
      if (picker) picker.value = ''
    }
  }

  function resize(el: HTMLTextAreaElement | null = field) {
    if (el) {
      el.style.height = 'auto'
      el.style.height = el.scrollHeight + 'px'
    }
  }

  export function focus() {
    if (format) documentEditor?.focus()
    else field?.focus()
  }
  export function send() {
    form?.requestSubmit()
  }

  function callAksara() {
    if (!documentEditor?.openMention()) error = m.composer_call_aksara_hint()
  }

  function openLongText() {
    longTextLoaded = true
    longTextOpen = true
    activePicker = null
  }

  function insertIntoActive(chunk: string) {
    if (!chunk || busy || pending) return
    if (activeTarget !== 'root') {
      const idx = continuations.findIndex((p) => p.id === activeTarget)
      if (idx >= 0) {
        const el = continuationFields.get(activeTarget)
        const current = continuations[idx].text
        if (el) {
          const start = el.selectionStart ?? current.length
          const end = el.selectionEnd ?? current.length
          continuations[idx].text = current.slice(0, start) + chunk + current.slice(end)
          void tick().then(() => {
            el.focus()
            el.setSelectionRange(start + chunk.length, start + chunk.length)
            resize(el)
          })
        } else {
          continuations[idx].text = current + chunk
        }
        return
      }
    }
    if (format && documentEditor) {
      documentEditor.insertText(chunk)
      return
    }
    if (field) {
      const start = field.selectionStart ?? text.length
      const end = field.selectionEnd ?? text.length
      text = text.slice(0, start) + chunk + text.slice(end)
      void tick().then(() => {
        field?.focus()
        field?.setSelectionRange(start + chunk.length, start + chunk.length)
        resize(field)
      })
    } else {
      text += chunk
    }
  }

  function addContinuation() {
    if (!canThread || continuations.length >= 4 || busy || pending) return
    const nextId = crypto.randomUUID()
    continuations = [...continuations, { id: nextId, text: '' }]
    activeTarget = nextId
    void tick().then(() => continuationFields.get(nextId)?.focus())
  }

  function removeContinuation(id: string) {
    if (busy || pending) return
    continuations = continuations.filter((p) => p.id !== id)
    continuationFields.delete(id)
    if (activeTarget === id) activeTarget = 'root'
  }

  function registerContinuationField(node: HTMLTextAreaElement, id: string) {
    continuationFields.set(id, node)
    return {
      destroy() {
        continuationFields.delete(id)
      },
    }
  }

  async function submit() {
    if (busy || processing || !hasContent || !destination || text.length > textLimit || continuationsOverLimit) return
    busy = true
    error = ''
    try {
      if (!pendingThread) {
        const content: PostContent = {
          ...(title.trim() ? { title } : {}),
          ...(detectedUrl ? { url: detectedUrl } : {}),
          ...(warning.trim() ? { warning } : {}),
          ...(format ? { format: 'markdown' } : {}),
          ...(gifDraft ? { gif: gifDraft } : {}),
          ...(longTextDraft?.body.trim() ? { longText: longTextDraft } : {}),
          ...(season && kind !== 'offering' ? { season } : {}),
        }
        if (kind === 'poll') {
          const opts = pollMode === 'pilih-satu' ? pollOptions.slice(0, 2) : pollOptions
          const entrySlug = pollEntrySlug.trim().toLowerCase()
          const answerIdx = pollRevealAnswer !== '' && Number.isInteger(Number(pollRevealAnswer)) ? Number(pollRevealAnswer) : undefined
          content.poll = {
            options: opts,
            closesAt: Date.now() + Number(pollDays) * 86400000,
            ...(pollMode !== 'standard' ? { mode: pollMode } : {}),
            consent: 'totals-only',
            ...(entrySlug ? { entrySlug } : {}),
            ...(pollCategory ? { category: pollCategory } : {}),
            ...(pollMode === 'tebak-dulu'
              ? {
                  reveal: {
                    stat: pollRevealStat.trim(),
                    source: pollRevealSource.trim(),
                    ...(pollRevealUrl.trim() ? { sourceUrl: pollRevealUrl.trim() } : {}),
                    ...(answerIdx !== undefined ? { answerIndex: answerIdx } : {}),
                  },
                }
              : {}),
          }
        }
        if (kind === 'event') {
          if (!eventTime) throw Error(m.composer_event_time_needed())
          content.event = {
            startsAt: new Date(eventTime).getTime(),
            location: eventLocation,
          }
        }
        if (kind === 'peluang') {
          if (!peluangOrg.trim()) throw Error(m.composer_peluang_org_needed())
          content.peluang = {
            category: peluangCat,
            organizer: peluangOrg.trim(),
            location: peluangLoc.trim(),
            ...(peluangDeadline ? { deadline: new Date(peluangDeadline + 'T23:59:00').getTime() } : {}),
            ...(peluangUrl.trim() ? { applyUrl: peluangUrl.trim() } : {}),
          }
        }
        if (kind === 'bagasi') {
          if (!bagasiFrom.trim() || !bagasiTo.trim()) throw Error(m.composer_bagasi_cities_needed())
          content.bagasi = {
            kind: bagasiKind,
            from: bagasiFrom.trim(),
            to: bagasiTo.trim(),
            capacity: bagasiCap.trim(),
            ...(bagasiDate ? { departAt: new Date(bagasiDate + 'T09:00:00').getTime() } : {}),
          }
        }

        const mediaIds = await uploadImages(communityId, images)
        const voiceIds = voiceDraft ? [(await uploadVoiceDraft(communityId, voiceDraft)).id] : []
        const inlineIds = mediaIds.filter((id) => text.includes('/v1/media/' + id))
        if (format && inlineIds.length) content.inlineMedia = { version: 1, ids: inlineIds }

        const parts: PendingThreadPart[] = [
          {
            key: crypto.randomUUID(),
            endpoint: kind === 'offering' ? '/v1/offerings' : '/v1/posts',
            payload: {
              communityId,
              text,
              ...(parentId ? { parentId } : {}),
              mediaIds,
              ...(voiceIds.length ? { voiceIds } : {}),
              content,
              ...(selectedMention
                ? { agentMention: { actorId: selectedMention.actor.id, choiceKey: selectedMention.choiceKey, ...(selectedMention.implicit ? { implicit: true } : {}) } }
                : {}),
              ...(tentangOn && tentangTags.length ? { tentang: tentangTags.map((t) => t.slug) } : {}),
              ...(kamusOn && kind !== 'offering' && !selectedMention && artinya.trim()
                ? { artinya: artinya.trim() }
                : {}),
              ...(kind === 'offering'
                ? {
                    kind: offerKind,
                    price: String(offerPrice ?? '').trim() ? Number(offerPrice) : null,
                    unit: offerUnit,
                    durationDays: Number(offerDays),
                  }
                : {}),
            },
          },
        ]

        if (canThread) {
          for (const extra of continuations) {
            const clean = extra.text.trim()
            if (!clean) continue
            parts.push({
              key: crypto.randomUUID(),
              endpoint: '/v1/posts',
              payload: {
                communityId,
                text: clean,
                mediaIds: [],
                content: format ? { format: 'markdown' } : {},
              },
            })
          }
        }

        pendingThread = { parts }
      }

      let rootPost: Post | null = null
      let prevId = pendingThread.parts[0]?.postedId ?? ''
      const total = pendingThread.parts.length

      for (let i = 0; i < total; i++) {
        const part = pendingThread.parts[i]!
        if (part.postedId) {
          prevId = part.postedId
          continue
        }
        try {
          const payload =
            i === 0
              ? { ...part.payload, requestKey: part.key }
              : { ...part.payload, parentId: prevId, requestKey: part.key }
          const created = await request<Post>(part.endpoint, payload)
          part.postedId = created.id
          prevId = created.id
          if (i === 0) rootPost = created
        } catch (partErr) {
          const done = pendingThread.parts.filter((p) => !!p.postedId).length
          if (done > 0) {
            error = m.composer_thread_partial_error({ done, total, failed: i + 1 })
            return
          }
          throw partErr
        }
      }

      if (!rootPost && pendingThread.parts[0]?.postedId) {
        rootPost = await request<Post>('/v1/posts/' + pendingThread.parts[0].postedId)
      }

      const ask = !parentId && kind !== 'offering' && destination?.visibility === 'public'
      if (parentId && rootPost && selectedMention)
        try {
          sessionStorage.setItem('etnos.asked.' + rootPost.id, '1')
        } catch {
          /* Optional: only decides whether this tab follows an Aksara request. */
        }
      pendingThread = null
      tentangTags = []
      showTentang = false
      title = ''
      url = ''
      warning = ''
      season = ''
      kind = ''
      gifDraft = null
      longTextDraft = null
      longTextOpen = false
      activePicker = null
      continuations = []
      activeTarget = 'root'
      offerKind = 'offer'
      offerPrice = ''
      offerUnit = ''
      offerDays = '30'
      peluangOrg = ''
      peluangLoc = ''
      peluangDeadline = ''
      peluangUrl = ''
      bagasiFrom = ''
      bagasiTo = ''
      bagasiDate = ''
      bagasiCap = ''
      pollOptions = ['', '']
      pollMode = 'standard'
      pollCategory = ''
      pollEntrySlug = ''
      pollRevealStat = ''
      pollRevealSource = ''
      pollRevealUrl = ''
      pollRevealAnswer = ''
      format = destination?.publication === 'local'
      showFormatting = false
      preview = false
      text = ''
      selectedMention = null
      artinya = ''
      artinyaOpen = false
      images.forEach((image) => URL.revokeObjectURL(image.preview))
      images = []
      if (voiceDraft) URL.revokeObjectURL(voiceDraft.previewUrl)
      voiceDraft = null
      sharedVoice = false
      showVoice = false
      resize(field)
      if (rootPost) {
        await onPosted(rootPost)
        if (ask) void askTandai(rootPost.id)
      }
    } catch (e) {
      if (
        e instanceof ApiError &&
        e.status >= 400 &&
        e.status < 500 &&
        !pendingThread?.parts.some((p) => p.postedId)
      ) {
        pendingThread = null
      }
      error = e instanceof Error ? e.message : m.composer_not_sent()
    } finally {
      busy = false
    }
  }
</script>

<form
  bind:this={form}
  class="post-composer"
  class:compact
  onsubmit={(e) => {
    e.preventDefault()
    void submit()
  }}
>
  {#if replyingTo}<div class="reply-target">
      <span>{m.composer_replying_to({ name: replyingTo })}</span>
      {#if onCancelReply}<Button
          variant="ghost"
          size="icon"
          aria-label={m.composer_cancel_reply()}
          onclick={onCancelReply}
        >
          <X size={16} />
        </Button>{/if}
    </div>{/if}

  <div class="composer-body-scroll">
    <div class="composer-writing" class:has-thread-line={canThread}>
      <div class="composer-avatar-col">
        <Avatar.Root class="composer-avatar">
          <Avatar.Fallback class="avatar-tinted" style={avatarTone(actor.id)}>
            {initials(actor.name)}
          </Avatar.Fallback>
        </Avatar.Root>
        {#if canThread}<span class="composer-thread-spine" aria-hidden="true"></span>{/if}
      </div>

      <div class="composer-content">
        {#if !compact}
          <div class="composer-identity">
            <strong>{actor.name}</strong>
            <ChevronRight size={14} class="composer-crumb" aria-hidden="true" />
            <span class="composer-destination">
              <Choice
                aria-label={m.composer_community()}
                bind:value={communityId}
                onbeforechange={changeDestination}
                disabled={busy || pending || images.length > 0}
                items={communities.map((c) => ({
                  value: c.id,
                  label: c.title + (c.visibility === 'public' ? '' : m.composer_private_suffix()),
                }))}
              />
            </span>
            {#if continuations.length > 0}
              <span class="composer-part-pill" aria-label={m.composer_thread_part_label({ n: 1, total: totalParts })}>
                1/{totalParts}
              </span>
            {/if}
          </div>
          <p class="composer-scope">
            {#if destination?.visibility === 'public'}<Globe size={13} />
              <span>
                {destination.publication === 'atproto' ? m.composer_scope_public_at() : m.composer_scope_public()}
              </span>{:else}<LockKeyhole size={13} />
              <span>
                {m.composer_scope_private({ community: destination?.title ?? '' })}
              </span>{/if}
          </p>
        {/if}

        {#if showTitle}<Input
            aria-label={m.composer_post_title_label()}
            placeholder={m.composer_title_optional()}
            bind:value={title}
            maxlength={180}
            disabled={busy || pending}
          />{/if}

        <div
          class="composer-editor"
          hidden={preview}
          onfocusin={() => (activeTarget = 'root')}
        >
          {#if format}
            {#await import('./DocumentEditor.svelte')}
              <p role="status" class="composer-editor-loading">{m.composer_editor_loading()}</p>
            {:then module}
              <module.default
                bind:this={documentEditor}
                bind:value={text}
                label={compact ? m.composer_reply_label() : m.composer_post_label()}
                max={textLimit}
                disabled={busy || pending}
                toolbar={showFormatting}
                {compact}
                autofocus={!compact}
                placeholder={compact
                  ? m.composer_reply_placeholder()
                  : kind === 'offering'
                    ? m.composer_offer_placeholder()
                    : m.composer_placeholder()}
                onSubmit={send}
                mentionChoices={mentionEligible ? mentionChoices : undefined}
                {mentionLoading}
                {mentionError}
                onMentionSelect={(choice) => (selectedMention = { ...choice, communityId })}
              />
            {/await}
          {:else}
            <Textarea
              bind:ref={field}
              bind:value={text}
              class="composer-text"
              aria-label={compact ? m.composer_reply_label() : m.composer_post_label()}
              placeholder={compact ? m.composer_reply_placeholder() : m.composer_placeholder()}
              rows={compact ? 1 : 3}
              maxlength={textLimit}
              disabled={busy || pending}
              oninput={() => resize(field)}
              onkeydown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.isComposing) {
                  e.preventDefault()
                  send()
                }
              }}
            />
          {/if}
        </div>

        {#if preview}<div class="composer-preview post-markdown">
            {#if format}{@html markdown(text)}{:else}<PostText {text} />{/if}
          </div>{/if}

        {#if kamusOn && kind !== 'offering' && !preview}<div class="composer-artinya">
            {#if artinyaOpen || artinya}<label for="composer-artinya"
                >{m.composer_artinya_label()} <small>{m.composer_optional()}</small></label
              >
              <Textarea
                id="composer-artinya"
                bind:value={artinya}
                rows={compact ? 1 : 2}
                maxlength={4000}
                disabled={busy || pending}
                placeholder={m.composer_artinya_placeholder()}
              />
            {:else}<button
                type="button"
                class="composer-artinya-open"
                onclick={() => (artinyaOpen = true)}>{m.composer_artinya_open()}</button
              >{/if}
          </div>{/if}

        {#if longTextDraft}
          <div class="composer-long-text-card">
            <div class="composer-long-text-head">
              <span class="composer-long-text-label">
                <FileText size={15} aria-hidden="true" />
                <strong>{longTextDraft.title || m.composer_long_text()}</strong>
              </span>
              <div class="composer-long-text-actions">
                <button
                  type="button"
                  class="composer-card-action"
                  disabled={busy || pending}
                  onclick={openLongText}
                >
                  <Pencil size={13} aria-hidden="true" />{m.composer_long_text_edit()}
                </button>
                <button
                  type="button"
                  class="composer-card-remove"
                  aria-label={m.composer_long_text_remove()}
                  disabled={busy || pending}
                  onclick={() => (longTextDraft = null)}
                >
                  <X size={15} />
                </button>
              </div>
            </div>
            <p class="composer-long-text-excerpt">{longTextDraft.body}</p>
          </div>
        {/if}

        {#if gifDraft}
          <div class="composer-gif-draft">
            <img
              src={gifDraft.url}
              alt={gifDraft.alt || m.gif_alt_default()}
              width={gifDraft.width}
              height={gifDraft.height}
              referrerpolicy="no-referrer"
            />
            <span class="gif-badge">GIF</span>
            <Button
              class="draft-remove"
              variant="secondary"
              size="icon"
              aria-label={m.composer_gif_remove()}
              disabled={busy || pending}
              onclick={() => (gifDraft = null)}
            >
              <X size={16} />
            </Button>
          </div>
        {/if}

        {#if tentangOn && !preview}
          <TentangPicker
            bind:value={tentangTags}
            bind:open={showTentang}
            hideTrigger
            text={title + '\n' + text}
            disabled={busy || pending}
          />
        {:else if tentangTags.length && !parentId && kind !== 'offering' && destination && destination.visibility !== 'public'}
          <p class="composer-tentang-note">
            {m.composer_private_untagged({ observatory: OBSERVATORY_NAME })}
          </p>
        {/if}

        {#if text.length > textLimit}<p role="alert" class="document-editor-error">
            {m.composer_too_long({ limit: textLimit.toLocaleString(intlLocale()) })}
          </p>{/if}
        {#if strayAksara}<p class="composer-aksara-hint" role="status">
            {#if strayChoice}{m.composer_stray_aksara_ask()}
              <button
                type="button"
                class="composer-aksara-hint-action"
                disabled={busy || pending}
                onclick={() => strayChoice && (selectedMention = { ...strayChoice, communityId, bare: true })}
                >{m.composer_stray_aksara_button({ name: strayChoice.actor.name })}</button
              >{:else}{m.composer_stray_aksara()}{/if}
          </p>{/if}
        {#if askedEvent}<p class="composer-aksara-hint" role="status">
            {askedEvent === 'draft'
              ? parentId
                ? m.composer_event_draft_thread()
                : m.composer_event_draft_post()
              : m.composer_event_list()}
          </p>{/if}
        {#if selectedMention && !askedEvent}<div
            class="composer-aksara-request"
            role="group"
            aria-label={m.composer_aksara_request()}
          >
            <Sparkle size={16} /><span
              ><strong>{selectedMention.actor.name}</strong><small
                >{selectedMention.scope === 'sitewide'
                  ? m.composer_aksara_asked_site()
                  : m.composer_aksara_asked_community()}</small
              ></span
            ><button
              type="button"
              disabled={busy || pending}
              aria-label={m.composer_send_without_aksara()}
              title={m.composer_send_without_aksara()}
              onclick={() => {
                if (selectedMention?.implicit) implicitDeclined = true
                selectedMention = null
              }}><X size={16} /></button
            >
          </div>{/if}

        {#if showUrl}<Input
            aria-label={m.composer_link_label()}
            type="url"
            placeholder="https://…"
            bind:value={url}
            disabled={busy || pending}
          />{/if}
        {#if !warning && (videoEmbed(detectedUrl) || directVideo(detectedUrl))}<VideoPreview
            url={detectedUrl}
          />{:else if !warning && detectedUrl && destination?.visibility === 'public'}<div
            class="post-link-card"
          >
            <LinkPreview url={detectedUrl} />
          </div>{/if}

        {#if showWarning}<Input
            aria-label={m.composer_warning_label()}
            placeholder={m.composer_warning_label()}
            bind:value={warning}
            maxlength={160}
            disabled={busy || pending}
          />{/if}

        {#if seasons.length && kind !== 'offering'}<label class="composer-season"
            ><span>{m.composer_season()}</span><select bind:value={season} disabled={busy || pending}
              ><option value="">{m.composer_no_season()}</option>{#each seasons as s (s.id)}<option
                  value={s.id}>{s.name}</option
                >{/each}</select
            ></label
          >{/if}

        {#if kind === 'offering'}<fieldset class="composer-extras offering-create" disabled={busy || pending}>
            <legend>{m.composer_offer_legend()}</legend>
            <Choice
              aria-label={m.composer_offer_kind()}
              bind:value={offerKind}
              items={[
                { value: 'offer', label: m.composer_offering() },
                { value: 'request', label: m.composer_looking() },
              ]}
            />
            <div class="offering-form-pair">
              <Input
                aria-label={offerKind === 'request'
                  ? m.composer_offer_budget_label()
                  : m.composer_offer_price_label()}
                type="number"
                min="0"
                step="1"
                bind:value={offerPrice}
                placeholder={offerKind === 'request'
                  ? m.composer_offer_budget()
                  : m.composer_offer_price()}
              />
              <Input
                aria-label={m.composer_offer_unit_label()}
                bind:value={offerUnit}
                maxlength={60}
                placeholder={m.composer_offer_unit()}
              />
            </div>
            <Choice
              aria-label={m.composer_offer_period()}
              bind:value={offerDays}
              items={[
                { value: '7', label: m.composer_offer_7() },
                { value: '30', label: m.composer_offer_30() },
                { value: '90', label: m.composer_offer_90() },
              ]}
            />
            <p class="cx-hint">{m.composer_offer_hint()}</p>
            {#if kiosRulesList.length}
              <div class="composer-kios-rules">
                <strong>{m.composer_kios_rules_title()}</strong>
                <ul>
                  {#each kiosRulesList as rule (rule.key)}
                    <li>{rule.label}</li>
                  {/each}
                </ul>
              </div>
            {/if}
            <Button variant="ghost" size="sm" onclick={() => (kind = '')}>{m.composer_offer_remove()}</Button>
          </fieldset>{/if}

        {#if kind === 'poll'}<fieldset class="composer-extras composer-poll-card" disabled={busy || pending}>
            <legend>{m.composer_poll()}</legend>
            <div class="offering-form-pair">
              <Choice
                compact
                aria-label={m.poll_mode_label()}
                value={pollMode}
                items={[
                  { value: 'standard', label: m.poll_mode_standard() },
                  { value: 'pilih-satu', label: m.poll_mode_pairwise() },
                  { value: 'tebak-dulu', label: m.poll_mode_guess() },
                ]}
                onchange={(v) => {
                  pollMode = v as 'standard' | 'pilih-satu' | 'tebak-dulu'
                  if (pollMode === 'pilih-satu' && pollOptions.length > 2) pollOptions = pollOptions.slice(0, 2)
                }}
              />
              <Choice
                compact
                aria-label={m.poll_cat_label()}
                bind:value={pollCategory}
                items={[
                  { value: '', label: m.poll_cat_none() },
                  { value: 'bahasa', label: m.poll_cat_bahasa() },
                  { value: 'budaya', label: m.poll_cat_budaya() },
                  { value: 'layanan-publik', label: m.poll_cat_layanan() },
                  { value: 'riset', label: m.poll_cat_riset() },
                ]}
              />
            </div>
            <div class="poll-choice-list">
              {#each pollOptions.keys() as i}<div class="poll-choice-row">
                  <span>{i + 1}</span>
                  <Input
                    aria-label={m.composer_poll_option({ n: i + 1 })}
                    placeholder={m.composer_poll_option({ n: i + 1 })}
                    bind:value={pollOptions[i]}
                    maxlength={100}
                    required
                  />{#if pollOptions.length > 2}<Button
                      variant="ghost"
                      size="icon"
                      aria-label={m.composer_poll_remove({ n: i + 1 })}
                      onclick={() => (pollOptions = pollOptions.filter((_, n) => n !== i))}
                    >
                      <X size={15} />
                    </Button>{/if}
                </div>{/each}
            </div>
            {#if pollMode === 'tebak-dulu'}
              <Input
                aria-label={m.poll_reveal_stat()}
                placeholder={m.poll_reveal_stat()}
                bind:value={pollRevealStat}
                maxlength={300}
                required
              />
              <div class="offering-form-pair">
                <Input
                  aria-label={m.poll_reveal_source()}
                  placeholder={m.poll_reveal_source()}
                  bind:value={pollRevealSource}
                  maxlength={200}
                  required
                />
                <Input
                  aria-label={m.poll_reveal_url()}
                  placeholder={m.poll_reveal_url()}
                  type="url"
                  bind:value={pollRevealUrl}
                  maxlength={2048}
                />
              </div>
              <Choice
                compact
                aria-label={m.poll_reveal_answer()}
                bind:value={pollRevealAnswer}
                items={[
                  { value: '', label: m.poll_reveal_none() },
                  ...pollOptions.map((opt, idx) => ({ value: String(idx), label: `${idx + 1}. ${opt.trim() || m.composer_poll_option({ n: idx + 1 })}` })),
                ]}
              />
            {/if}
            <Input
              aria-label={m.poll_entry_placeholder()}
              placeholder={m.poll_entry_placeholder()}
              bind:value={pollEntrySlug}
              maxlength={120}
            />
            <p class="cx-hint">{m.poll_consent_note()}</p>
            <div class="poll-choice-controls">
              {#if pollMode !== 'pilih-satu'}<Button
                variant="ghost"
                size="sm"
                disabled={pollOptions.length >= 6}
                onclick={() => (pollOptions = [...pollOptions, ''])}
              >
                <Plus size={14} />{m.composer_poll_add()}
              </Button>{/if}<Choice
                compact
                aria-label={m.composer_poll_duration()}
                bind:value={pollDays}
                items={[
                  { value: '1', label: m.composer_days_1() },
                  { value: '3', label: m.composer_days_3() },
                  { value: '7', label: m.composer_days_7() },
                ]}
              /><Button variant="ghost" size="sm" onclick={() => (kind = '')}>
                {m.composer_remove()}
              </Button>
            </div>
          </fieldset>{/if}

        {#if kind === 'event'}<fieldset class="composer-extras" disabled={busy || pending}>
            <legend>{m.composer_event()}</legend>
            <Input
              aria-label={m.composer_event_time()}
              type="datetime-local"
              bind:value={eventTime}
              required
            /><Input
              aria-label={m.composer_event_place()}
              placeholder={m.composer_place_optional()}
              bind:value={eventLocation}
              maxlength={200}
            /><Button variant="ghost" size="sm" onclick={() => (kind = '')}>
              {m.composer_event_remove()}
            </Button>
          </fieldset>{/if}

        {#if kind === 'peluang'}<fieldset class="composer-extras" disabled={busy || pending}>
            <legend>{m.composer_peluang()}</legend>
            <Choice
              aria-label={m.composer_peluang_kind()}
              bind:value={peluangCat}
              items={[
                { value: 'beasiswa', label: m.composer_peluang_beasiswa() },
                { value: 'hibah', label: m.composer_peluang_hibah() },
                { value: 'kerja', label: m.composer_peluang_kerja() },
                { value: 'pelatihan', label: m.composer_peluang_pelatihan() },
              ]}
            />
            <div class="offering-form-pair">
              <Input
                aria-label={m.composer_peluang_org_label()}
                placeholder={m.composer_peluang_org()}
                bind:value={peluangOrg}
                maxlength={140}
                required
              />
              <Input
                aria-label={m.composer_peluang_place()}
                placeholder={m.composer_place_optional()}
                bind:value={peluangLoc}
                maxlength={140}
              />
            </div>
            <div class="offering-form-pair">
              <Input aria-label={m.composer_peluang_deadline()} type="date" bind:value={peluangDeadline} />
              <Input
                aria-label={m.composer_peluang_url()}
                type="url"
                placeholder={m.composer_url_optional()}
                bind:value={peluangUrl}
                maxlength={2048}
              />
            </div>
            <Button variant="ghost" size="sm" onclick={() => (kind = '')}>{m.composer_peluang_remove()}</Button>
          </fieldset>{/if}

        {#if kind === 'bagasi'}<fieldset class="composer-extras" disabled={busy || pending}>
            <legend>{m.composer_bagasi()}</legend>
            <Choice
              aria-label={m.composer_bagasi_kind()}
              bind:value={bagasiKind}
              items={[
                { value: 'bawa', label: m.composer_bagasi_carry() },
                { value: 'titip', label: m.composer_bagasi_find() },
              ]}
            />
            <div class="offering-form-pair">
              <Input
                aria-label={m.composer_bagasi_from_label()}
                placeholder={m.composer_bagasi_from()}
                bind:value={bagasiFrom}
                maxlength={120}
                required
              />
              <Input
                aria-label={m.composer_bagasi_to_label()}
                placeholder={m.composer_bagasi_to()}
                bind:value={bagasiTo}
                maxlength={120}
                required
              />
            </div>
            <div class="offering-form-pair">
              <Input aria-label={m.composer_bagasi_date()} type="date" bind:value={bagasiDate} />
              <Input
                aria-label={m.composer_bagasi_capacity_label()}
                placeholder={m.composer_bagasi_capacity()}
                bind:value={bagasiCap}
                maxlength={100}
              />
            </div>
            <p class="cx-hint">{m.composer_bagasi_hint()}</p>
            <Button variant="ghost" size="sm" onclick={() => (kind = '')}>{m.composer_bagasi_remove()}</Button>
          </fieldset>{/if}

        {#if images.length}<div class="composer-images">
            {#each images as image (image.key)}<div class="composer-image-draft">
                <img
                  src={image.preview}
                  alt={image.alt || m.composer_image_preview()}
                  width={image.width}
                  height={image.height}
                />
                <Button
                  class="draft-remove"
                  variant="secondary"
                  size="icon"
                  aria-label={m.composer_image_remove()}
                  disabled={busy || pending}
                  onclick={() => remove(image.key)}
                >
                  <X size={16} />
                </Button><Button
                  class="draft-alt"
                  variant="secondary"
                  disabled={busy || !!image.uploaded}
                  onclick={() => (altKey = altKey === image.key ? '' : image.key)}
                >
                  ALT{image.alt ? ' ✓' : ''}
                </Button>{#if format}<Button
                    class="draft-insert"
                    variant="secondary"
                    size="sm"
                    disabled={busy || processing || pending || !documentEditor}
                    onclick={() => insertImage(image)}
                  >
                    {m.composer_insert_inline()}
                  </Button>{/if}{#if altKey === image.key}<Input
                    aria-label={m.composer_alt_label()}
                    placeholder={m.composer_alt_placeholder()}
                    maxlength={1000}
                    disabled={busy || !!image.uploaded}
                    bind:value={image.alt}
                  />{/if}
              </div>{/each}
          </div>{/if}

        {#if (showVoice || voiceDraft) && destination?.publication === 'local'}
          {#if sharedVoice && voiceDraft}
            <p class="composer-voice-consent" role="note">{m.composer_shared_voice_consent()}</p>
          {/if}
          <VoiceRecorder
            bind:draft={voiceDraft}
            allowProtocol={destination?.visibility === 'public'}
            onError={(x) => (error = x)}
          />
        {/if}

        <div class="composer-tools" role="toolbar" aria-label={m.composer_content_options()}>
          <input
            bind:this={picker}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            class="sr-only"
            tabindex="-1"
            aria-label={m.composer_choose_image()}
            onchange={(e) => void add(e.currentTarget.files)}
          />
          <Button
            variant="ghost"
            size="icon"
            aria-label={m.composer_add_image()}
            title={m.composer_add_image()}
            disabled={busy || pending || processing || images.length >= 4 || destination?.publication !== 'local'}
            onclick={() => picker?.click()}
          >
            {#if processing}<LoaderCircle size={18} class="animate-spin" />{:else}<ImagePlus size={18} />{/if}
          </Button>

          {#if destination?.publication === 'local'}
            <Button
              variant="ghost"
              size="icon"
              aria-label={m.composer_add_gif()}
              title={m.composer_add_gif()}
              aria-pressed={activePicker === 'gif' || !!gifDraft}
              disabled={busy || pending}
              onclick={() => (activePicker = activePicker === 'gif' ? null : 'gif')}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="2.5" y="4.5" width="19" height="15" rx="3.5" />
                <path d="M8.5 9.5H6.5a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1h2v-2.2H7.4" />
                <path d="M11.7 9.5v5" />
                <path d="M14.7 14.5v-5h3.3" />
                <path d="M14.7 12h2.4" />
              </svg>
            </Button>
          {/if}

          <Button
            variant="ghost"
            size="icon"
            aria-label={m.composer_add_emoji()}
            title={m.composer_add_emoji()}
            aria-pressed={activePicker === 'emoji'}
            disabled={busy || pending}
            onclick={() => (activePicker = activePicker === 'emoji' ? null : 'emoji')}
          >
            <Smile size={18} />
          </Button>

          {#if !compact && !parentId && destination?.publication === 'local'}
            <Button
              variant="ghost"
              size="icon"
              aria-label={m.composer_add_poll()}
              title={m.composer_poll()}
              aria-pressed={kind === 'poll'}
              disabled={busy || pending}
              onclick={() => (kind = kind === 'poll' ? '' : 'poll')}
            >
              <Vote size={18} />
            </Button>
          {/if}

          {#if destination?.publication === 'local'}
            <Button
              variant="ghost"
              size="icon"
              aria-label={m.composer_voice_label()}
              title={m.composer_voice_title()}
              aria-pressed={showVoice || !!voiceDraft}
              disabled={busy || pending}
              onclick={() => (showVoice = !showVoice)}
            >
              <Mic size={18} />
            </Button>
          {/if}

          {#if !compact && destination?.publication === 'local'}
            <Button
              variant="ghost"
              size="icon"
              aria-label={m.composer_add_long_text()}
              title={m.composer_long_text()}
              aria-pressed={!!longTextDraft}
              disabled={busy || pending}
              onclick={openLongText}
            >
              <FileText size={18} />
            </Button>
          {/if}

          {#if tentangOn}
            <Button
              variant="ghost"
              size="icon"
              aria-label={m.composer_add_place_topic()}
              title={m.composer_add_place_topic()}
              aria-pressed={showTentang || tentangTags.length > 0}
              disabled={busy || pending}
              onclick={() => (showTentang = !showTentang)}
            >
              <MapPin size={18} />
            </Button>
          {/if}

          {#if destination?.publication === 'local'}
            <Dropdown.Root>
              <Dropdown.Trigger
                class="composer-tool"
                aria-label={m.composer_more_types()}
                title={m.composer_more_types()}
                disabled={busy || pending}
              >
                <Plus size={18} />
              </Dropdown.Trigger>
              <Dropdown.Content align="start">
                {#if !compact && !parentId}
                  <Dropdown.Item
                    onSelect={() => {
                      kind = kind === 'offering' ? '' : 'offering'
                      if (kind === 'offering') showTitle = true
                    }}
                  >
                    <ShoppingBag size={16} />{m.composer_offer_legend()}
                  </Dropdown.Item>
                  <Dropdown.Item onSelect={() => (kind = kind === 'event' ? '' : 'event')}>
                    <CalendarDays size={16} />{m.composer_event()}
                  </Dropdown.Item>
                  <Dropdown.Item onSelect={() => (kind = kind === 'peluang' ? '' : 'peluang')}>
                    <Briefcase size={16} />{m.composer_peluang()}
                  </Dropdown.Item>
                  <Dropdown.Item onSelect={() => (kind = kind === 'bagasi' ? '' : 'bagasi')}>
                    <Luggage size={16} />{m.composer_bagasi()}
                  </Dropdown.Item>
                  <Dropdown.Separator />
                {/if}
                <Dropdown.Item onSelect={() => (showUrl = !showUrl)}>
                  <Link size={16} />{m.composer_link_video()}
                </Dropdown.Item>
                <Dropdown.Item onSelect={() => (showTitle = !showTitle)}>
                  <Heading size={16} />{m.composer_title()}
                </Dropdown.Item>
                {#if compact}
                  <Dropdown.Item onSelect={() => (showWarning = !showWarning)}>
                    <ShieldAlert size={16} />{m.composer_warning()}
                  </Dropdown.Item>
                {/if}
              </Dropdown.Content>
            </Dropdown.Root>
          {/if}

          {#if !format && text.length > textLimit - 500}
            <span class="composer-count">{textLimit - text.length}</span>
          {/if}
        </div>

        {#if activePicker === 'gif'}
          {#await import('./GifPicker.svelte')}
            <p role="status" class="composer-picker-loading">{m.gif_loading()}</p>
          {:then module}
            <module.default
              disabled={busy || pending}
              onSelect={(gif) => {
                gifDraft = gif
                activePicker = null
              }}
              onInsertText={(snippet) => insertIntoActive(snippet)}
              onClose={() => (activePicker = null)}
            />
          {/await}
        {:else if activePicker === 'emoji'}
          {#await import('./EmojiPicker.svelte')}
            <p role="status" class="composer-picker-loading">{m.composer_editor_loading()}</p>
          {:then module}
            <module.default
              disabled={busy || pending}
              onSelect={(emoji) => insertIntoActive(emoji)}
              onClose={() => (activePicker = null)}
            />
          {/await}
        {/if}
      </div>

      {#if compact}<Button
          class="composer-send"
          aria-label={m.composer_send_reply()}
          type="submit"
          size="sm"
          disabled={busy || processing || !hasContent || text.length > textLimit}
        >
          {#if busy}<LoaderCircle size={16} class="animate-spin" />{:else}<ArrowUp size={20} />{/if}
        </Button>{/if}
    </div>

    {#if canThread}
      {#each continuations as part, idx (part.id)}
        <div class="composer-thread-part">
          <div class="composer-avatar-col">
            <Avatar.Root class="composer-avatar composer-avatar-part">
              <Avatar.Fallback class="avatar-tinted" style={avatarTone(actor.id)}>
                {initials(actor.name)}
              </Avatar.Fallback>
            </Avatar.Root>
            {#if idx < continuations.length - 1 || continuations.length < 4}
              <span class="composer-thread-spine" aria-hidden="true"></span>
            {/if}
          </div>
          <div class="composer-content">
            <div class="composer-part-head">
              <strong>{actor.name}</strong>
              <span class="composer-part-pill" aria-label={m.composer_thread_part_label({ n: idx + 2, total: totalParts })}>
                {idx + 2}/{totalParts}
              </span>
              <button
                type="button"
                class="composer-card-remove"
                aria-label={m.composer_thread_part_remove({ n: idx + 2 })}
                disabled={busy || pending}
                onclick={() => removeContinuation(part.id)}
              >
                <X size={15} />
              </button>
            </div>
            <textarea
              use:registerContinuationField={part.id}
              bind:value={part.text}
              class="composer-part-textarea"
              aria-label={m.composer_thread_part_label({ n: idx + 2, total: totalParts })}
              placeholder={m.composer_thread_part_placeholder()}
              rows={2}
              maxlength={textLimit}
              disabled={busy || pending}
              onfocus={() => (activeTarget = part.id)}
              oninput={(e) => resize(e.currentTarget)}
              onkeydown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.isComposing) {
                  e.preventDefault()
                  send()
                }
              }}
            ></textarea>
            {#if part.text.length > textLimit}
              <p role="alert" class="document-editor-error">
                {m.composer_too_long({ limit: textLimit.toLocaleString(intlLocale()) })}
              </p>
            {/if}
          </div>
        </div>
      {/each}

      {#if continuations.length < 4}
        <div class="composer-add-thread-row">
          <div class="composer-avatar-col">
            <Avatar.Root class="composer-avatar composer-avatar-mini">
              <Avatar.Fallback class="avatar-tinted" style={avatarTone(actor.id)}>
                {initials(actor.name)}
              </Avatar.Fallback>
            </Avatar.Root>
          </div>
          <button
            type="button"
            class="composer-add-thread-btn"
            disabled={busy || pending}
            onclick={addContinuation}
          >
            <Plus size={15} aria-hidden="true" />{m.composer_add_thread()}
          </button>
        </div>
      {/if}
    {/if}

    {#if pending && !busy}<p class="composer-retry-note">{m.composer_unconfirmed()}</p>{/if}
    {#if error}<p class="cx-form-error" role="alert">{error}</p>{/if}
  </div>

  {#if !compact}
    <div class="composer-footer">
      <Dropdown.Root>
        <Dropdown.Trigger
          class="composer-options-trigger"
          disabled={busy || pending}
        >
          <SlidersHorizontal size={15} aria-hidden="true" />
          <span>{m.composer_options()}</span>
        </Dropdown.Trigger>
        <Dropdown.Content align="start" side="top">
          <Dropdown.Item onSelect={() => (showWarning = !showWarning)}>
            <ShieldAlert size={16} />
            <span>{m.composer_warning()}</span>
            {#if showWarning}<Check size={14} class="ml-auto" />{/if}
          </Dropdown.Item>
          {#if destination?.publication === 'local'}
            <Dropdown.Item
              onSelect={() => {
                if (!format) {
                  format = true
                  showFormatting = true
                } else {
                  showFormatting = !showFormatting
                }
              }}
            >
              <Bold size={16} />
              <span>{m.composer_markdown_label()}</span>
              {#if format && showFormatting}<Check size={14} class="ml-auto" />{/if}
            </Dropdown.Item>
            {#if format}
              <Dropdown.Item onSelect={() => documentEditor?.toggleSource()}>
                <Code size={16} />
                <span>{m.composer_markdown_source()}</span>
              </Dropdown.Item>
            {/if}
          {/if}
          {#if text.trim()}
            <Dropdown.Item onSelect={() => (preview = !preview)}>
              <Eye size={16} />
              <span>{preview ? m.composer_write() : m.composer_preview()}</span>
            </Dropdown.Item>
          {/if}
          {#if format && mentionEligible}
            <Dropdown.Separator />
            <Dropdown.Item disabled={!documentEditor} onSelect={callAksara}>
              <Sparkle size={16} />
              <span>{m.composer_call_aksara()}</span>
            </Dropdown.Item>
            <div class="composer-options-hint">{m.composer_aksara_hint_menu()}</div>
          {/if}
        </Dropdown.Content>
      </Dropdown.Root>

      <Button
        class="compose-submit"
        type="submit"
        disabled={busy ||
          processing ||
          !hasContent ||
          !destination ||
          text.length > textLimit ||
          continuationsOverLimit}
      >
        {#if busy}<LoaderCircle size={16} class="animate-spin" />{/if}{m.composer_post()}
      </Button>
    </div>
  {/if}
</form>

{#if longTextLoaded}
  {#await import('./LongTextAttachment.svelte') then module}
    <module.default
      bind:open={longTextOpen}
      initial={longTextDraft}
      onSave={(next) => (longTextDraft = next)}
      onRemove={() => (longTextDraft = null)}
    />
  {/await}
{/if}

<AlertDialog.Root
  open={!!audiencePending}
  onOpenChange={(open) => {
    if (!open) audiencePending = ''
  }}
>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>{m.composer_move_public_title()}</AlertDialog.Title>
      <AlertDialog.Description>
        {m.composer_move_public_body({
          community: communities.find((c) => c.id === audiencePending)?.title ?? '',
        })}
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>{m.composer_keep_private()}</AlertDialog.Cancel><AlertDialog.Action
        onclick={() => {
          communityId = audiencePending
          lastCommunity = audiencePending
          audiencePending = ''
        }}
      >
        {m.composer_move_public()}
      </AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>

<style>
  .composer-tentang-note {
    margin: 10px 0 0;
    font-size: 13.5px;
    line-height: 1.45;
    color: var(--muted-foreground);
  }
  .composer-voice-consent {
    margin: 8px 0 6px;
    padding: 8px 11px;
    border: 1px solid color-mix(in oklab, var(--brand) 24%, var(--border));
    border-radius: var(--r-field);
    background: color-mix(in oklab, var(--brand) 6%, transparent);
    font-size: 13px;
    line-height: 1.4;
    color: var(--foreground);
  }
  .composer-artinya {
    display: grid;
    gap: 6px;
    margin-top: 8px;
  }
  .composer-artinya label {
    font-size: 13.5px;
    font-weight: 600;
  }
  .composer-artinya label small {
    margin-left: 4px;
    font-weight: 400;
    color: var(--muted-foreground);
  }
  .composer-artinya-open {
    justify-self: start;
    min-height: 36px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--muted-foreground);
    font: inherit;
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
    text-decoration: underline dotted;
    text-underline-offset: 3px;
  }
  .composer-artinya-open:hover {
    color: var(--foreground);
  }
  .composer-artinya-open:focus-visible {
    outline: 2px solid var(--ring, var(--brand));
    outline-offset: 2px;
  }
</style>
