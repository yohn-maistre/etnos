<script lang="ts">
  import '../../styles/screens/welcome.css'
  import { onMount, untrack } from 'svelte'
  import { Spring } from 'svelte/motion'
  import { ArrowRight, ArrowUpRight, Check, X } from '@lucide/svelte'
  import * as Dialog from '$lib/components/ui/dialog/index.js'
  import { Button } from '$lib/components/ui/button/index.js'
  import LoginForm from '$lib/components/login-form.svelte'
  import BrandWordmark from '../../components/BrandWordmark.svelte'
  import LandscapePrint from '../../components/LandscapePrint.svelte'
  import { chooseWelcomeArtwork, type WelcomeArtwork } from '../../lib/site-branding'
  import { m } from '../../paraglide/messages.js'
  let {
    mode = 'welcome', intro = false, ready = true, exiting = false, animateWordmark = true, handle = $bindable(''),
    publishing = $bindable(false), livePublishing = false,
    busy = false, failed = false, submitError = '', onsubmit, onclose, onmounted,
    artwork = chooseWelcomeArtwork(),
  }: {
    mode?: 'welcome' | 'login' | 'signup'
    intro?: boolean
    ready?: boolean
    exiting?: boolean
    animateWordmark?: boolean
    handle?: string
    publishing?: boolean
    livePublishing?: boolean
    busy?: boolean
    failed?: boolean
    submitError?: string
    onsubmit: (mode: 'login' | 'signup', invitation: string, provider?: 'host' | 'bluesky', ageConfirmed?: boolean) => void
    onclose: () => void
    onmounted?: () => void
    artwork?: WelcomeArtwork | null
  } = $props()
  let stage = $state(untrack(() => mode))
  let arriving = $state(untrack(() => intro))
  let contentVisible = $state(untrack(() => !intro))
  let artFailed = $state(false)
  let content = $state<HTMLDivElement | null>(null)
  const morph = new Spring(untrack(() => intro ? 0 : 1), {
    stiffness: .09, damping: .86, precision: .001,
  })
  let mounted = $state(false)
  let alive = true
  onMount(() => {
    mounted = true
    onmounted?.()
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const stopMotion = () => {
      if (reduced.matches && ready) {
        void morph.set(1, { instant: true })
        arriving = false
        contentVisible = true
      }
    }
    reduced.addEventListener('change', stopMotion)
    return () => {
      alive = false
      reduced.removeEventListener('change', stopMotion)
      void morph.set(1, { instant: true })
    }
  })
  $effect(() => {
    if (!mounted || !ready || !arriving) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      untrack(() => {
        void morph.set(1, { instant: true })
        arriving = false
        contentVisible = true
      })
      return
    }
    let contentTimer: ReturnType<typeof setTimeout> | undefined
    const timer = setTimeout(() => {
      if (!alive) return
      contentTimer = setTimeout(() => {
        if (alive) contentVisible = true
      }, 320)
      void morph.set(1).then(() => {
        if (alive) {
          arriving = false
          contentVisible = true
        }
      }, (error: unknown) => {
        if (!(error instanceof Error) || error.message !== 'Aborted') throw error
      })
    }, 120)
    return () => {
      clearTimeout(timer)
      clearTimeout(contentTimer)
    }
  })
</script>

<Dialog.Root open onOpenChange={(value) => { if (!value && !busy) onclose() }}>
  <Dialog.Content
    bind:ref={content}
    class="welcome-dialog"
    data-art={!!artwork && !artFailed}
    data-arriving={arriving}
    data-content-ready={contentVisible}
    data-stage={stage}
    data-exiting={exiting}
    style={'--welcome-morph:' + morph.current}
    showCloseButton={false}
    onOpenAutoFocus={(event) => {
      event.preventDefault()
      content?.focus({ preventScroll: true })
    }}
    onEscapeKeydown={(event) => { if (busy) event.preventDefault() }}
    onInteractOutside={(event) => { if (busy) event.preventDefault() }}
  >
    <Dialog.Title class="sr-only">{stage === 'welcome' ? m.welcome_title() : m.welcome_title_join()}</Dialog.Title>
    <Dialog.Description class="sr-only">{m.welcome_description()}</Dialog.Description>
    <div class="welcome-wordmark" aria-hidden="true"><BrandWordmark animate={intro && animateWordmark}/></div>
    <Button class="welcome-close" variant="ghost" size="icon" aria-label={m.welcome_close()} disabled={busy} onclick={onclose}><X size={20}/></Button>
    <div class="welcome-form-pane" inert={!contentVisible}>
      {#if stage === 'welcome'}
        <div class="welcome-introduction">
          <h2>{m.welcome_heading()}</h2>
          <p class="welcome-sub">{m.welcome_subtitle()}</p>
          <div class="welcome-actions">
            <Button class="welcome-join" onclick={() => stage = 'signup'}>{m.welcome_join()} <ArrowRight size={17}/></Button>
            <Button class="welcome-signin" variant="outline" onclick={() => stage = 'login'}>{m.welcome_have_account()}</Button>
          </div>
          <ul class="welcome-checks" aria-label={m.welcome_checks_label()}>
            <li><Check size={14} aria-hidden="true"/><span>{m.welcome_check_identity()}</span></li>
            <li><Check size={14} aria-hidden="true"/><span>{m.welcome_check_private()}</span></li>
            <li><Check size={14} aria-hidden="true"/><span>{m.welcome_check_open()}</span></li>
          </ul>
          <Button class="welcome-browse" variant="link" onclick={onclose}>{m.welcome_browse()} <ArrowUpRight size={15}/></Button>
        </div>
      {:else}
        <LoginForm embedded initialMode={stage} bind:handle bind:publishing {livePublishing} {busy} {failed} {submitError} {onsubmit} onbrowse={onclose}/>
      {/if}
    </div>
    {#if artwork && !artFailed}
      <figure class="welcome-art">
        <LandscapePrint {artwork} phoneBand onerror={() => artFailed = true}/>
        <figcaption><span>{artwork.location}</span><small>{artwork.credit}</small></figcaption>
      </figure>
    {/if}
  </Dialog.Content>
</Dialog.Root>
