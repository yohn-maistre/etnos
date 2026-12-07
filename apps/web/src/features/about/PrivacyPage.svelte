<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  // /privasi: a plain privacy page. The operator's contact comes from etnos.yaml (operator.name, email, url),
  // read from GET /v1/privasi. Each statement describes what the code does (the internal note "private-alpha").
  import { Mail, Globe } from '@lucide/svelte'
  import { request } from '../../lib/api'

  type Info = { name: string; operator: { name: string; email: string; url: string }; minimumAge: number }
  let info = $state<Info | null>(null)
  $effect(() => {
    void request<Info>('/v1/privasi', undefined, undefined, true).then((i) => (info = i)).catch(() => (info = { name: 'ETNOS', operator: { name: '', email: '', url: '' }, minimumAge: 18 }))
  })
  const site = $derived(info?.name || 'ETNOS')
</script>

<article class="privacy-page">
  <h1>{m.pv_title()}</h1>
  <p class="lead">{m.pv_lede({ site })}</p>

  <section>
    <h2>{m.pv_operator()}</h2>
    {#if info?.operator.name || info?.operator.email || info?.operator.url}
      <p>{m.pv_run_by({ site, name: info.operator.name || m.pv_this_operator() })}</p>
      <ul class="contact">
        {#if info.operator.email}<li><Mail size={16} /><a href={'mailto:' + info.operator.email}>{info.operator.email}</a></li>{/if}
        {#if info.operator.url}<li><Globe size={16} /><a href={info.operator.url} rel="noopener noreferrer">{info.operator.url}</a></li>{/if}
      </ul>
    {:else if info}
      <p>{m.pv_no_contact()}</p>
    {/if}
  </section>

  <section>
    <h2>{m.pv_account()}</h2>
    <p>{m.pv_account_1({ site })}</p>
    <p>{m.pv_age({ age: info?.minimumAge ?? 18 })}</p>
  </section>

  <section>
    <h2>{m.pv_writing()}</h2>
    <p>{m.pv_writing_1()}</p>
    <p>{m.pv_writing_2({ site })}</p>
  </section>

  <section>
    <h2>{m.pv_invites()}</h2>
    <p>{m.pv_invites_1({ site })}</p>
  </section>

  <section>
    <h2>{m.pv_notifications()}</h2>
    <p>{m.pv_notifications_1()}</p>
  </section>

  <section>
    <h2>{m.pv_backups()}</h2>
    <p>{m.pv_backups_1()}</p>
  </section>

  <section>
    <h2>{m.pv_device()}</h2>
    <p>{m.pv_device_1({ site })}</p>
  </section>

  <section>
    <h2>{m.pv_delete()}</h2>
    <p>{m.pv_delete_1({ site })}</p>
  </section>
</article>

<style>
  .privacy-page { max-width: 680px; padding: 28px 24px 72px; display: grid; gap: 22px; overflow-wrap: anywhere; }
  h1 { margin: 0; font-family: var(--font-editorial); font-weight: 400; font-size: clamp(28px, 4vw, 38px); letter-spacing: -0.025em; line-height: 1.12; }
  .lead { font-size: 16.5px; }
  section { display: grid; gap: 8px; }
  h2 { margin: 0; font-size: 1.1rem; font-weight: 650; }
  p { margin: 0; font-size: 15.5px; line-height: 1.65; }
  .contact { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
  .contact li { display: flex; align-items: center; gap: 8px; font-size: 15.5px; }
  .contact a { color: var(--foreground); text-underline-offset: 3px; }
  @media (max-width: 767px) { .privacy-page { padding: 20px 16px 112px; } }
</style>
