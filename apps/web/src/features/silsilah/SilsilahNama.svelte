<script lang="ts">
  // /silsilah/nama/:slug: look-alike names kept cleanly apart, each linking to its own Silsilah and wiki pages.
  import { ArrowLeft, ArrowUpRight, BookOpen, Info } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { m } from '../../paraglide/messages.js'
  import { ApiError, request } from '../../lib/api'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import { kindLabel, type DisambiguationPage, type MessageLookup } from './silsilah.ts'

  let { slug }: { slug: string } = $props()

  const msgs = m as unknown as MessageLookup
  let data = $state<DisambiguationPage | null>(null)
  let failed = $state('')

  $effect(() => {
    const key = slug
    data = null
    failed = ''
    request<DisambiguationPage>('/v1/silsilah/nama/' + encodeURIComponent(key), undefined, undefined, true)
      .then((res) => {
        if (key !== slug) return
        data = res
        document.title = res.name + ' · ' + m.silsilah_title() + ' · ETNOS'
      })
      .catch((err) => {
        if (key !== slug) return
        failed = err instanceof ApiError && err.status === 404 ? m.silsilah_missing() : m.silsilah_failed()
      })
  })
</script>

<div class="sn">
  <a class="sn-back" href="/silsilah"><ArrowLeft size={15} aria-hidden="true" />{m.silsilah_back()}</a>

  {#if failed}
    <p class="sn-err" role="alert">{failed}</p>
  {:else if !data}
    <ContentSkeleton />
  {:else}
    <header class="sn-head">
      <span class="sn-kicker">{m.silsilah_lookalike_title()}</span>
      <h1>{data.name}</h1>
      <p class="sn-note">{data.note || m.silsilah_nama_subtitle()}</p>
    </header>

    <ul class="sn-list">
      {#each data.things as thing (thing.slug)}
        <li class="sn-card">
          <div class="sn-card-main">
            <span class="sn-kind">{kindLabel(thing.kind, msgs)}{#if thing.placeKind}{' '}· {thing.placeKind}{/if}</span>
            <h2><a href={'/silsilah/' + encodeURIComponent(thing.slug)}>{thing.name}</a></h2>
            {#if thing.spellings.length}
              <p class="sn-spell">
                {m.silsilah_spellings()}: {thing.spellings.map((s) => s.form).join(', ')}
              </p>
            {/if}
          </div>
          <div class="sn-actions">
            <Button variant="outline" size="sm" href={'/silsilah/' + encodeURIComponent(thing.slug)}>
              {m.silsilah_title()}<ArrowUpRight size={14} aria-hidden="true" />
            </Button>
            {#if thing.wiki}
              <Button variant="ghost" size="sm" href={'/wiki/' + encodeURIComponent(thing.wiki)}>
                <BookOpen size={14} aria-hidden="true" />{m.silsilah_open_wiki()}
              </Button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>

    <p class="sn-oap">
      <Info size={16} aria-hidden="true" />
      <span>{m.silsilah_oap_note()}</span>
    </p>
  {/if}
</div>

<style>
  .sn { display: grid; gap: 22px; max-width: 760px; margin: 0 auto; padding: 20px 24px 64px; }
  .sn-back { display: inline-flex; align-items: center; gap: 6px; width: fit-content; min-height: 36px; font-size: 14px; color: var(--muted-foreground); text-decoration: none; }
  .sn-back:hover { color: var(--foreground); }
  .sn-head { display: grid; gap: 8px; }
  .sn-kicker { display: inline-flex; width: fit-content; padding: 3px 11px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--foreground) 6%, transparent); font-size: 12.5px; font-weight: 600; color: var(--muted-foreground); }
  h1 { margin: 0; font-size: clamp(26px, 5vw, 34px); font-weight: 800; letter-spacing: -0.025em; line-height: 1.12; }
  h2 { margin: 0; font-size: 19px; font-weight: 750; letter-spacing: -0.015em; }
  h2 a { color: inherit; text-decoration: none; }
  h2 a:hover { text-decoration: underline; text-underline-offset: 3px; }
  .sn-note { margin: 0; font-size: 15.5px; line-height: 1.55; color: color-mix(in oklab, var(--foreground) 84%, transparent); max-width: 64ch; }
  .sn-err { margin: 0; font-size: 14.5px; color: var(--destructive); }
  .sn-list { display: grid; gap: 10px; margin: 0; padding: 0; list-style: none; }
  .sn-card { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 16px 18px; border: 1px solid var(--border); border-radius: var(--r-card); background: var(--card, var(--background)); }
  .sn-card-main { display: grid; gap: 4px; min-width: 0; }
  .sn-kind { font-size: 12.5px; font-weight: 600; color: var(--muted-foreground); }
  .sn-spell { margin: 0; font-size: 13.5px; color: var(--muted-foreground); }
  .sn-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .sn-oap { display: flex; align-items: flex-start; gap: 10px; margin: 4px 0 0; padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--r-card); background: color-mix(in oklab, var(--foreground) 2.5%, transparent); font-size: 13.5px; line-height: 1.45; color: var(--muted-foreground); }
  .sn-oap :global(svg) { flex: none; margin-top: 2px; }
  @media (max-width: 767px) { .sn { padding: 14px 16px 112px; } }
</style>
