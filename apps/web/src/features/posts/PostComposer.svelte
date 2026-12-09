<script lang="ts">
  import '../../styles/screens/composer.css'
  import { m } from '../../paraglide/messages.js'
  import { intlLocale } from '../../lib/i18n.ts'
  import {avatarTone} from '../../lib/avatar-tone'
  import {firstPostUrl} from './post-links'
  import { onDestroy, untrack } from 'svelte'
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
    AtSign, Sparkle, Mic, Briefcase, Luggage,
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
    onCancelReply,
    onPosted,
    onStateChange,
    compact = false,
    initialUrl = '',
    initialKind = '',
    initialTentang = [],
  }: {
    actor: Actor
    communities: Community[]
    initialCommunity: string
    parentId?: string
    replyingTo?: string
    onCancelReply?: () => void
    onPosted: (post: Post) => void | Promise<void>
    onStateChange?: (state: {
      dirty: boolean
      busy: boolean
      canSubmit: boolean
    }) => void
    initialUrl?: string
    initialKind?: string
    /** Entries the post starts out about, such as the entry page it was written from. */
    initialTentang?: Tag[]
    compact?: boolean
  } = $props()
  let communityId = $state(untrack(() => initialCommunity)),
    text = $state(''),
    title = $state(''),
    url = $state(untrack(() => initialUrl)),
    warning = $state(''),
    showTitle = $state(untrack(()=>initialKind==='offering')),
    showUrl = $state(false),
    showWarning = $state(false),
    format = $state(untrack(()=>communities.find(c=>c.id===initialCommunity)?.publication==='local')),
    showFormatting = $state(true),
    preview = $state(false),
    kind = $state(untrack(() => initialKind)),
    pollOptions = $state(['', '']),
    pollDays = $state('3'),
    offerKind = $state('offer'),offerPrice = $state(''),offerUnit = $state(''),offerDays = $state('30'),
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
    pending = $state<{ key: string; payload: Record<string, unknown> } | null>(
      null,
    ),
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
  const detectedUrl = $derived(
    url.trim() ||
      firstPostUrl(text,format),
  )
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
  // In a community with a Kamus, a post may carry its Indonesian translation (Artinya). It helps readers who do not
  // speak the language, and it is the Kamus's best evidence for meanings.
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
      .then((k) => { kamusCache.set(id, !!k.settings.language); if (communityId === id) kamusOn = !!k.settings.language })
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
        if (shared.title && !title.trim()) { title = shared.title; showTitle = true }
      } catch (e) {
        void clearSharedVoice()
        error = e instanceof Error ? e.message : m.composer_shared_recording_failed()
      }
    })
  })
  $effect(() => {
    if (sharedVoice && !voiceDraft) sharedVoice = false
  })
  let mentionChoices=$state<ResidentChoice[]>([]),mentionLoading=$state(false),mentionError=$state(''),selectedMention=$state<(ResidentChoice&{communityId:string})|null>(null)
  const mentionEligible=$derived(destination?.visibility==='public'&&destination?.publication==='local'&&actor.kind==='human'&&kind!=='offering'&&!warning.trim())
  const askedEvent=$derived(actor.kind==='human'&&kind!=='offering'?eventAsk(text):null)
  const strayAksara=$derived(mentionEligible&&!selectedMention&&!askedEvent&&/@aksara/i.test(text))
  const textLimit=$derived(selectedMention?4000:destination?.publication==='atproto'?6000:20000)
  $effect(()=>{
    const id=communityId,enabled=mentionEligible,controller=new AbortController()
    mentionChoices=[];mentionError='';mentionLoading=enabled
    if(enabled)request<ResidentChoice[]>('/v1/resident/choices?community='+encodeURIComponent(id),undefined,controller.signal,true).then(result=>{if(!controller.signal.aborted)mentionChoices=result}).catch(()=>{if(!controller.signal.aborted)mentionError=m.composer_aksara_check_failed()}).finally(()=>{if(!controller.signal.aborted)mentionLoading=false})
    return()=>controller.abort()
  })
  $effect(()=>{if(selectedMention&&(!mentionEligible||selectedMention.communityId!==communityId||!text.includes('](/people/'+selectedMention.actor.id+')')))selectedMention=null})
  const hasContent = $derived(
    !!(text.trim() || title.trim() || url.trim() || images.length || voiceDraft || kind),
  )
  $effect(() => {
    onStateChange?.({
      dirty: hasContent,
      busy: busy || processing,
      canSubmit: hasContent && text.length<=textLimit && !!destination && !busy && !processing,
    })
  })
  let lastCommunity = untrack(() => initialCommunity),
    audiencePending = $state('')
  function changeDestination(next: string) {
    const before = communities.find((c) => c.id === lastCommunity),
      after = communities.find((c) => c.id === next)
    if(after?.publication==='atproto'&&format&&text.trim()){error=m.composer_format_local_only();return false}
    if (
      hasContent &&
      before &&
      before.visibility !== 'public' &&
      after?.visibility === 'public'
    ) {
      audiencePending = next
      return false
    }
    if(!hasContent)format=after?.publication==='local'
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
      if (images.length + files.length > 4)
        throw Error(m.composer_max_images())
      for (const file of Array.from(files))
        images = [...images, await prepareImage(file)]
    } catch (e) {
      error = e instanceof Error ? e.message : m.composer_image_add_failed()
    } finally {
      processing = false
      if (picker) picker.value = ''
    }
  }
  function resize() {
    if (field) {
      field.style.height = 'auto'
      field.style.height = field.scrollHeight + 'px'
    }
  }
  export function focus() {
    if(format)documentEditor?.focus();else field?.focus()
  }
  export function send() {
    form?.requestSubmit()
  }
  function callAksara(){if(!documentEditor?.openMention())error=m.composer_call_aksara_hint()}
  async function submit() {
    if (busy || processing || !hasContent || !destination || text.length>textLimit) return
    busy = true
    error = ''
    try {
      const content: PostContent = {
        ...(title.trim() ? { title } : {}),
        ...(detectedUrl ? { url: detectedUrl } : {}),
        ...(warning.trim() ? { warning } : {}),
        ...(format ? { format: 'markdown' } : {}),
        ...(season && kind !== 'offering' ? { season } : {}),
      }
      if (kind === 'poll')
        content.poll = {
          options: pollOptions,
          closesAt: Date.now() + Number(pollDays) * 86400000,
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
      if (!pending) {
        const mediaIds = await uploadImages(communityId, images)
        const voiceIds = voiceDraft ? [(await uploadVoiceDraft(communityId, voiceDraft)).id] : []
        const inlineIds = mediaIds.filter((id) =>
          text.includes('/v1/media/' + id),
        )
        if (format && inlineIds.length)
          content.inlineMedia = { version: 1, ids: inlineIds }
        pending = {
          key: crypto.randomUUID(),
          payload: {
            communityId,
            text,
            ...(parentId ? { parentId } : {}),
            mediaIds,
            ...(voiceIds.length ? { voiceIds } : {}),
            content,
            ...(selectedMention?{agentMention:{actorId:selectedMention.actor.id,choiceKey:selectedMention.choiceKey}}:{}),
            ...(tentangOn&&tentangTags.length?{tentang:tentangTags.map(t=>t.slug)}:{}),
            ...(kamusOn&&kind!=='offering'&&!selectedMention&&artinya.trim()?{artinya:artinya.trim()}:{}),
            ...(kind==='offering'?{kind:offerKind,price:String(offerPrice??'').trim()?Number(offerPrice):null,unit:offerUnit,durationDays:Number(offerDays)}:{}),
          },
        }
      }
      const post = await request<Post>(kind==='offering'?'/v1/offerings':'/v1/posts', {
        ...pending.payload,
        requestKey: pending.key,
      })
      const ask = !!pending && !parentId && kind !== 'offering' && destination?.visibility === 'public'
      pending = null
      tentangTags = []
      title = ''
      url = ''
      warning = ''
      season = ''
      kind = ''
      offerKind='offer';offerPrice='';offerUnit='';offerDays='30'
      peluangOrg='';peluangLoc='';peluangDeadline='';peluangUrl=''
      bagasiFrom='';bagasiTo='';bagasiDate='';bagasiCap=''
      pollOptions = ['', '']
      format = destination?.publication==='local'
      preview = false
      text = ''
      selectedMention=null
      artinya = ''
      artinyaOpen = false
      images.forEach((image) => URL.revokeObjectURL(image.preview))
      images = []
      if (voiceDraft) URL.revokeObjectURL(voiceDraft.previewUrl)
      voiceDraft = null
      sharedVoice = false
      showVoice = false
      resize()
      await onPosted(post)
      if (ask) void askTandai(post.id)
    } catch (e) {
      if (e instanceof ApiError && e.status >= 400 && e.status < 500)
        pending = null
      error =
        e instanceof Error
          ? e.message
          : m.composer_not_sent()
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
  <div class="composer-writing">
    <Avatar.Root class="composer-avatar">
      <Avatar.Fallback class="avatar-tinted" style={avatarTone(actor.id)}>{initials(actor.name)}</Avatar.Fallback>
    </Avatar.Root>
    <div class="composer-content">
      {#if !compact}<div class="composer-identity">
          <strong>{actor.name}</strong>
          <span class="composer-destination">
            <Choice
              aria-label={m.composer_community()}
              bind:value={communityId}
              onbeforechange={changeDestination}
              disabled={busy || !!pending || images.length > 0}
              items={communities.map((c) => ({
                value: c.id,
                label: c.title + (c.visibility === 'public' ? '' : m.composer_private_suffix()),
              }))}
            />
          </span>
        </div>
        <p class="composer-scope">
          {#if destination?.visibility === 'public'}<Globe size={14} />
            <span>
              {destination.publication === 'atproto' ? m.composer_scope_public_at() : m.composer_scope_public()}
            </span>{:else}<LockKeyhole size={14} />
            <span>
              {m.composer_scope_private({ community: destination?.title ?? '' })}
            </span>{/if}
        </p>{/if}
      {#if showTitle}<Input
          aria-label={m.composer_post_title_label()}
          placeholder={m.composer_title_optional()}
          bind:value={title}
          maxlength={180}
          disabled={busy || !!pending}
        />{/if}
      <div class="composer-editor" hidden={preview}>
      {#if format}{#await import('./DocumentEditor.svelte')}<p role="status" class="composer-editor-loading">{m.composer_editor_loading()}</p>{:then module}<module.default bind:this={documentEditor} bind:value={text} label={compact?m.composer_reply_label():m.composer_post_label()} max={textLimit} disabled={busy||!!pending} toolbar={showFormatting} {compact} autofocus={!compact} placeholder={compact?m.composer_reply_placeholder():kind==='offering'?m.composer_offer_placeholder():m.composer_placeholder()} onSubmit={send} mentionChoices={mentionEligible?mentionChoices:undefined} {mentionLoading} {mentionError} onMentionSelect={choice=>selectedMention={...choice,communityId}}/>{/await}
      {:else}<Textarea bind:ref={field} bind:value={text} class="composer-text" aria-label={compact?m.composer_reply_label():m.composer_post_label()} placeholder={compact?m.composer_reply_placeholder():m.composer_placeholder()} rows={compact?1:4} maxlength={textLimit} disabled={busy||!!pending} oninput={resize} onkeydown={e=>{if((e.metaKey||e.ctrlKey)&&e.key==='Enter'&&!e.isComposing){e.preventDefault();send()}}}/>{/if}
      </div>
      {#if preview}<div class="composer-preview post-markdown">{#if format}{@html markdown(text)}{:else}<PostText {text}/>{/if}</div>{/if}
      {#if kamusOn && kind !== 'offering' && !preview}<div class="composer-artinya">
          {#if artinyaOpen || artinya}<label for="composer-artinya">{m.composer_artinya_label()} <small>{m.composer_optional()}</small></label>
            <Textarea id="composer-artinya" bind:value={artinya} rows={compact ? 1 : 2} maxlength={4000} disabled={busy || !!pending} placeholder={m.composer_artinya_placeholder()} />
          {:else}<button type="button" class="composer-artinya-open" onclick={() => (artinyaOpen = true)}>{m.composer_artinya_open()}</button>{/if}
        </div>{/if}
      {#if tentangOn && !preview}<TentangPicker bind:value={tentangTags} text={title + '\n' + text} disabled={busy || !!pending} />
      {:else if tentangTags.length && !parentId && kind !== 'offering' && destination && destination.visibility !== 'public'}<p class="composer-tentang-note">{m.composer_private_untagged({ observatory: OBSERVATORY_NAME })}</p>{/if}
      {#if text.length>textLimit}<p role="alert" class="document-editor-error">{m.composer_too_long({ limit: textLimit.toLocaleString(intlLocale()) })}</p>{/if}
      {#if strayAksara}<p class="composer-aksara-hint" role="status">{m.composer_stray_aksara()}</p>{/if}
      {#if askedEvent}<p class="composer-aksara-hint" role="status">{askedEvent==='draft'?(parentId?m.composer_event_draft_thread():m.composer_event_draft_post()):m.composer_event_list()}</p>{/if}
      {#if selectedMention && !askedEvent}<div class="composer-aksara-request" role="group" aria-label={m.composer_aksara_request()}><Sparkle size={16}/><span><strong>{selectedMention.actor.name}</strong><small>{selectedMention.scope==='sitewide'?m.composer_aksara_asked_site():m.composer_aksara_asked_community()}</small></span><button type="button" disabled={busy||!!pending} aria-label={m.composer_send_without_aksara()} title={m.composer_send_without_aksara()} onclick={()=>selectedMention=null}><X size={16}/></button></div>{/if}
      {#if showUrl}<Input
          aria-label={m.composer_link_label()}
          type="url"
          placeholder="https://…"
          bind:value={url}
          disabled={busy || !!pending}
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
          disabled={busy || !!pending}
        />{/if}
      {#if seasons.length && kind !== 'offering'}<label class="composer-season"
          ><span>{m.composer_season()}</span><select bind:value={season} disabled={busy || !!pending}
            ><option value="">{m.composer_no_season()}</option>{#each seasons as s (s.id)}<option value={s.id}>{s.name}</option>{/each}</select
          ></label
        >{/if}
      {#if kind === 'offering'}<fieldset class="composer-extras offering-create" disabled={busy||!!pending}><legend>{m.composer_offer_legend()}</legend><Choice aria-label={m.composer_offer_kind()} bind:value={offerKind} items={[{value:'offer',label:m.composer_offering()},{value:'request',label:m.composer_looking()}]}/><div class="offering-form-pair"><Input aria-label={offerKind==='request'?m.composer_offer_budget_label():m.composer_offer_price_label()} type="number" min="0" step="1" bind:value={offerPrice} placeholder={offerKind==='request'?m.composer_offer_budget():m.composer_offer_price()}/><Input aria-label={m.composer_offer_unit_label()} bind:value={offerUnit} maxlength={60} placeholder={m.composer_offer_unit()}/></div><Choice aria-label={m.composer_offer_period()} bind:value={offerDays} items={[{value:'7',label:m.composer_offer_7()},{value:'30',label:m.composer_offer_30()},{value:'90',label:m.composer_offer_90()}]}/><p class="cx-hint">{m.composer_offer_hint()}</p><Button variant="ghost" size="sm" onclick={()=>kind=''}>{m.composer_offer_remove()}</Button></fieldset>{/if}
      {#if kind === 'poll'}<fieldset
          class="composer-extras"
          disabled={busy || !!pending}
        >
          <legend>{m.composer_poll()}</legend>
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
                    onclick={() =>
                      (pollOptions = pollOptions.filter((_, n) => n !== i))}
                  >
                    <X size={15} />
                  </Button>{/if}
              </div>{/each}
          </div>
          <div>
            <Button
              variant="ghost"
              size="sm"
              disabled={pollOptions.length >= 6}
              onclick={() => (pollOptions = [...pollOptions, ''])}
            >
              {m.composer_poll_add()}
            </Button><Choice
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
      {#if kind === 'event'}<fieldset
          class="composer-extras"
          disabled={busy || !!pending}
        >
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
      {#if kind === 'peluang'}<fieldset class="composer-extras" disabled={busy || !!pending}>
          <legend>{m.composer_peluang()}</legend>
          <Choice aria-label={m.composer_peluang_kind()} bind:value={peluangCat} items={[{ value: 'beasiswa', label: m.composer_peluang_beasiswa() }, { value: 'hibah', label: m.composer_peluang_hibah() }, { value: 'kerja', label: m.composer_peluang_kerja() }, { value: 'pelatihan', label: m.composer_peluang_pelatihan() }]} />
          <div class="offering-form-pair">
            <Input aria-label={m.composer_peluang_org_label()} placeholder={m.composer_peluang_org()} bind:value={peluangOrg} maxlength={140} required />
            <Input aria-label={m.composer_peluang_place()} placeholder={m.composer_place_optional()} bind:value={peluangLoc} maxlength={140} />
          </div>
          <div class="offering-form-pair">
            <Input aria-label={m.composer_peluang_deadline()} type="date" bind:value={peluangDeadline} />
            <Input aria-label={m.composer_peluang_url()} type="url" placeholder={m.composer_url_optional()} bind:value={peluangUrl} maxlength={2048} />
          </div>
          <Button variant="ghost" size="sm" onclick={() => (kind = '')}>{m.composer_peluang_remove()}</Button>
        </fieldset>{/if}
      {#if kind === 'bagasi'}<fieldset class="composer-extras" disabled={busy || !!pending}>
          <legend>{m.composer_bagasi()}</legend>
          <Choice aria-label={m.composer_bagasi_kind()} bind:value={bagasiKind} items={[{ value: 'bawa', label: m.composer_bagasi_carry() }, { value: 'titip', label: m.composer_bagasi_find() }]} />
          <div class="offering-form-pair">
            <Input aria-label={m.composer_bagasi_from_label()} placeholder={m.composer_bagasi_from()} bind:value={bagasiFrom} maxlength={120} required />
            <Input aria-label={m.composer_bagasi_to_label()} placeholder={m.composer_bagasi_to()} bind:value={bagasiTo} maxlength={120} required />
          </div>
          <div class="offering-form-pair">
            <Input aria-label={m.composer_bagasi_date()} type="date" bind:value={bagasiDate} />
            <Input aria-label={m.composer_bagasi_capacity_label()} placeholder={m.composer_bagasi_capacity()} bind:value={bagasiCap} maxlength={100} />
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
                disabled={busy || !!pending}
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
                  disabled={busy || processing || !!pending || !documentEditor}
                  onclick={() => insertImage(image)}
                >
                  Sisipkan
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
      <div class="composer-tools">
        {#if format&&mentionEligible}<Button variant="ghost" size="icon" aria-label={m.composer_call_aksara()} title={m.composer_call_aksara_title()} disabled={busy||!!pending||!documentEditor} onclick={callAksara}><AtSign size={20}/><span class="composer-tool-label">Aksara</span></Button>{/if}
        {#if !compact && !parentId && destination?.publication === 'local'}<Button variant="ghost" size="icon" aria-label={m.composer_add_offer()} title={m.composer_offer_legend()} aria-pressed={kind==='offering'} disabled={busy||!!pending} onclick={()=>{kind=kind==='offering'?'':'offering';if(kind==='offering')showTitle=true}}><ShoppingBag size={20}/><span class="composer-tool-label">{m.composer_offer_tool()}</span></Button>{/if}
        {#if !compact && destination?.publication === 'local'}<Button
          variant="ghost" size="icon" aria-label={m.composer_format_label()} title={m.composer_format_title()}
          aria-pressed={format&&showFormatting} disabled={busy || !!pending} onclick={() => {if(!format)format=true;else showFormatting=!showFormatting}}
        ><Bold size={20}/><span class="composer-tool-label">Format</span></Button>{/if}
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
          disabled={busy ||
            !!pending ||
            processing ||
            images.length >= 4 ||
            destination?.publication !== 'local'}
          onclick={() => picker?.click()}
        >
          {#if processing}<LoaderCircle
              size={20}
              class="animate-spin"
            />{:else}<ImagePlus size={20} />{/if}<span class="composer-tool-label">Media</span>
        </Button>
        {#if destination?.publication === 'local'}<Button
          variant="ghost"
          size="icon"
          aria-label={m.composer_voice_label()}
          title={m.composer_voice_title()}
          aria-pressed={showVoice || !!voiceDraft}
          disabled={busy || !!pending}
          onclick={() => (showVoice = !showVoice)}
        >
          <Mic size={20} /><span class="composer-tool-label">{m.composer_voice()}</span>
        </Button>{/if}
        {#if !compact && destination?.publication === 'local'}<Button
            variant="ghost"
            size="icon"
            aria-label={m.composer_add_link()}
            title={m.composer_link()}
            aria-pressed={showUrl}
            disabled={busy || !!pending}
            onclick={() => (showUrl = !showUrl)}
          >
            <Link size={20} /><span class="composer-tool-label">{m.composer_link()}</span>
          </Button>{#if !parentId}<Button
              variant="ghost"
              size="icon"
              aria-label={m.composer_add_poll()}
              title={m.composer_poll()}
              aria-pressed={kind === 'poll'}
              disabled={busy || !!pending}
              onclick={() => (kind = kind === 'poll' ? '' : 'poll')}
            >
              <Vote size={20} /><span class="composer-tool-label">{m.composer_poll_tool()}</span>
            </Button><Button variant="ghost" size="icon" aria-label={m.composer_add_event()} title={m.composer_event()} aria-pressed={kind === 'event'} disabled={busy || !!pending} onclick={() => kind = kind === 'event' ? '' : 'event'}><CalendarDays size={20}/><span class="composer-tool-label">{m.composer_event()}</span></Button>{/if}{/if}
        {#if destination?.publication === 'local'}<Dropdown.Root>
            <Dropdown.Trigger
              class="composer-tool"
              aria-label={m.composer_content_options()}
              disabled={busy || !!pending}
            >
              <Plus size={20} />
            </Dropdown.Trigger><Dropdown.Content>
              <Dropdown.Item onSelect={() => (showTitle = !showTitle)}>
                <Heading size={16} />{m.composer_title()}
              </Dropdown.Item><Dropdown.Item
                onSelect={() => (showUrl = !showUrl)}
              >
                <Link size={16} />{m.composer_link_video()}
              </Dropdown.Item><Dropdown.Item
                onSelect={() => (showWarning = !showWarning)}
              >
                <ShieldAlert size={16} />{m.composer_warning()}
              </Dropdown.Item>{#if !parentId}<Dropdown.Item
                  onSelect={() => (kind = kind === 'poll' ? '' : 'poll')}
                >
                  <Vote size={16} />{m.composer_poll()}
                </Dropdown.Item><Dropdown.Item
                  onSelect={() => (kind = kind === 'event' ? '' : 'event')}
                >
                  <CalendarDays size={16} />{m.composer_event()}
                </Dropdown.Item>{/if}<Dropdown.Separator
              /><Dropdown.Item onSelect={()=>documentEditor?.toggleSource()}><Code size={16}/>{m.composer_markdown_source()}</Dropdown.Item>
            </Dropdown.Content>
          </Dropdown.Root>{/if}
        {#if text.trim()}<Button
            variant="ghost"
            size="sm"
            onclick={() => (preview = !preview)}
          >
            {preview ? m.composer_write() : m.composer_preview()}
          </Button>{/if}
        {#if !format && text.length > textLimit-500}<span class="composer-count">
            {(destination?.publication === 'atproto' ? 6000 : 20000) -
              text.length}
          </span>{/if}
      </div>
    </div>
    {#if compact}<Button
        class="composer-send"
        aria-label={m.composer_send_reply()}
        type="submit"
        size="sm"
        disabled={busy || processing || !hasContent || text.length>textLimit}
      >
        {#if busy}<LoaderCircle size={16} class="animate-spin" />{:else}<ArrowUp
            size={20}
          />{/if}
      </Button>{/if}
  </div>
  <div class="composer-footer" class:reply-footer={compact}>
    {#if !compact}<span class="composer-audience">
        {#if destination?.visibility === 'public'}<Globe
            size={13}
          />{destination.publication === 'atproto'
            ? m.composer_audience_public_at()
            : m.composer_audience_public()}{:else}<LockKeyhole size={13} />{m.composer_audience_members()}{/if}
      </span>
      <Button
        type="submit"
        disabled={busy || processing || !hasContent || !destination || text.length>textLimit}
      >
        {#if busy}<LoaderCircle size={16} class="animate-spin" />{/if}{m.composer_post()}
      </Button>{/if}
  </div>
  {#if pending && !busy}<p class="composer-retry-note">
      {m.composer_unconfirmed()}
    </p>{/if}
  {#if error}<p class="cx-form-error" role="alert">{error}</p>{/if}
</form>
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
        {m.composer_move_public_body({ community: communities.find((c) => c.id === audiencePending)?.title ?? '' })}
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
  .composer-tentang-note { margin: 10px 0 0; font-size: 13.5px; line-height: 1.45; color: var(--muted-foreground); }
  .composer-voice-consent { margin: 8px 0 6px; padding: 8px 11px; border: 1px solid color-mix(in oklab, var(--brand) 24%, var(--border)); border-radius: var(--r-field); background: color-mix(in oklab, var(--brand) 6%, transparent); font-size: 13px; line-height: 1.4; color: var(--foreground); }
  .composer-artinya { display: grid; gap: 6px; margin-top: 8px; }
  .composer-artinya label { font-size: 13.5px; font-weight: 600; }
  .composer-artinya label small { margin-left: 4px; font-weight: 400; color: var(--muted-foreground); }
  .composer-artinya-open { justify-self: start; min-height: 36px; padding: 0; border: 0; background: none; color: var(--muted-foreground); font: inherit; font-size: 13.5px; font-weight: 600; cursor: pointer; text-decoration: underline dotted; text-underline-offset: 3px; }
  .composer-artinya-open:hover { color: var(--foreground); }
  .composer-artinya-open:focus-visible { outline: 2px solid var(--ring, var(--brand)); outline-offset: 2px; }
</style>
