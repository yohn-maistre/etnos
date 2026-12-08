<script lang="ts">
  // /silsilah/:slug: one Silsilah entry (marga, suku, group, ancestor, place, or language).
  // Disagreeing versions stand side by side with no winner; women's lines appear naturally; places are points only;
  // restricted stories outside their holding community show only their Local Contexts mark.
  import {
    AlertCircle,
    ArrowLeft,
    ArrowUpRight,
    BookOpen,
    Download,
    ExternalLink,
    GitFork,
    Info,
    Lock,
    MapPin,
    Plus,
    Printer,
    ShieldCheck,
    X,
  } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import { m } from '../../paraglide/messages.js'
  import { ApiError, request, type Auth } from '../../lib/api'
  import { intlLocale } from '../../lib/i18n.ts'
  import { notify } from '../../lib/notifications.svelte'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import SourceChips from './SourceChips.svelte'
  import {
    BASES,
    LINK_RELATIONS,
    VALUE_RELATIONS,
    basisLabel,
    isLineageRelation,
    isPlaceRelation,
    isValueRelation,
    kindLabel,
    osmPointUrl,
    relationLabel,
    type Basis,
    type MessageLookup,
    type SilsilahIndex,
    type SilsilahPageData,
  } from './silsilah.ts'

  let { slug, auth }: { slug: string; auth: Auth } = $props()

  const msgs = m as unknown as MessageLookup
  const uid = $props.id()

  let page = $state<SilsilahPageData | null>(null)
  let failed = $state('')
  let version = $state(0)

  // Claim contribution form state (human members only; source required).
  let formOpen = $state(false)
  let indexChoices = $state<{ slug: string; label: string }[]>([])
  let relation = $state<string>('catatan')
  let objectSlug = $state('')
  let valueText = $state('')
  let basis = $state<Basis>('ingatan-keluarga')
  let sourceTitle = $state('')
  let sourceAt = $state('')
  let sourceUrl = $state('')
  let qualifier = $state('')
  let busy = $state(false)
  let formErr = $state('')

  const isHuman = $derived(!!auth.actor && auth.actor.kind === 'human')

  $effect(() => {
    const key = slug
    void version
    page = null
    failed = ''
    formOpen = false
    formErr = ''
    request<SilsilahPageData>('/v1/silsilah/hal/' + encodeURIComponent(key), undefined, undefined, true)
      .then((res) => {
        if (key !== slug) return
        page = res
        document.title = res.name + ' · ' + m.silsilah_title() + ' · ETNOS'
      })
      .catch((err) => {
        if (key !== slug) return
        failed = err instanceof ApiError && err.status === 404 ? m.silsilah_missing() : m.silsilah_failed()
      })
  })

  async function ensureIndex() {
    if (indexChoices.length) return
    try {
      const idx = await request<SilsilahIndex>('/v1/silsilah', undefined, undefined, true)
      indexChoices = [
        ...idx.kelompok.map((k) => ({ slug: k.slug, label: `${k.name} (${kindLabel('kelompok', msgs)})` })),
        ...idx.marga.map((x) => ({ slug: x.slug, label: x.name })),
        ...idx.suku.map((s) => ({ slug: s.slug, label: `${s.name} (${kindLabel('suku', msgs)})` })),
      ].sort((a, b) => a.label.localeCompare(b.label, 'id'))
      if (!objectSlug) {
        const first = indexChoices.find((c) => c.slug !== slug)
        if (first) objectSlug = first.slug
      }
    } catch {
      /* ignore */
    }
  }

  function toggleForm() {
    formOpen = !formOpen
    formErr = ''
    if (formOpen) void ensureIndex()
  }

  async function submitClaim(e: SubmitEvent) {
    e.preventDefault()
    if (!page || busy) return
    const valMode = isValueRelation(relation)
    if (!sourceTitle.trim() || !sourceAt.trim()) return
    if (valMode && !valueText.trim()) return
    if (!valMode && (!objectSlug || objectSlug === page.slug)) return

    busy = true
    formErr = ''
    try {
      await request('/v1/silsilah/klaim', {
        subject: page.slug,
        relation,
        ...(valMode ? { value: valueText.trim() } : { object: objectSlug }),
        basis,
        source: {
          title: sourceTitle.trim(),
          at: sourceAt.trim(),
          ...(sourceUrl.trim() ? { url: sourceUrl.trim() } : {}),
        },
        ...(qualifier.trim() ? { qualifier: qualifier.trim() } : {}),
      })
      valueText = ''
      sourceTitle = ''
      sourceAt = ''
      sourceUrl = ''
      qualifier = ''
      formOpen = false
      notify(m.silsilah_form_saved())
      version += 1
    } catch (err) {
      formErr = err instanceof Error ? err.message : m.silsilah_failed()
    } finally {
      busy = false
    }
  }

  const lineageLinks = $derived(page ? page.relations.filter((l) => isLineageRelation(l.relation)) : [])
  const placeLinks = $derived(page ? page.relations.filter((l) => isPlaceRelation(l.relation)) : [])
  const tieLinks = $derived(
    page ? page.relations.filter((l) => !isLineageRelation(l.relation) && !isPlaceRelation(l.relation)) : [],
  )
  const printHref = $derived(
    page && (page.kind === 'marga' || page.kind === 'suku')
      ? `/cetak/${page.kind}/${encodeURIComponent(page.slug)}`
      : '',
  )
  const formatDate = (ms: number) =>
    new Date(ms).toLocaleDateString(intlLocale(), { day: 'numeric', month: 'long', year: 'numeric' })
</script>

<div class="sp">
  <nav class="sp-crumbs" aria-label={m.silsilah_title()}>
    <a href="/silsilah"><ArrowLeft size={15} aria-hidden="true" />{m.silsilah_back()}</a>
    {#if page?.suku && page.suku.slug !== page.slug}
      <span class="sp-sep" aria-hidden="true">/</span>
      <a href={'/silsilah/' + encodeURIComponent(page.suku.slug)}>{page.suku.name}</a>
    {/if}
  </nav>

  {#if failed}
    <p class="sp-err" role="alert">{failed}</p>
  {:else if !page}
    <ContentSkeleton />
  {:else}
    <header class="sp-head">
      <div class="sp-badges">
        <span class="sp-kind">
          {kindLabel(page.kind, msgs)}{#if page.placeKind}{' '}· {page.placeKind}{/if}
        </span>
        {#if page.disputed}
          <span class="sp-disputed-pill">
            <AlertCircle size={13} aria-hidden="true" />{m.silsilah_disputed_badge()}
          </span>
        {/if}
      </div>

      <h1>{page.name}</h1>

      {#if page.spellings.length}
        <p class="sp-spell">
          <strong>{m.silsilah_spellings()}:</strong>{' '}
          {page.spellings
            .map((s) =>
              s.sources.length
                ? `${s.form} (${s.sources.map((x) => x.author || x.title).join(', ')})`
                : s.form,
            )
            .join('; ')}
        </p>
      {/if}
      {#if page.joined}
        <p class="sp-note">{m.silsilah_joined_note()}</p>
      {/if}

      <div class="sp-actions">
        {#if printHref}
          <Button size="sm" href={printHref}>
            <Printer size={14} aria-hidden="true" />
            {page.kind === 'suku' ? m.silsilah_print_suku() : m.silsilah_print_marga()}
          </Button>
        {/if}
        {#if page.kind !== 'suku'}
          <Button variant="outline" size="sm" href={'/silsilah/jalur?dari=' + encodeURIComponent(page.slug)}>
            <GitFork size={14} aria-hidden="true" />{m.silsilah_path_from_here()}
          </Button>
        {/if}
        {#if page.wiki}
          <Button variant="outline" size="sm" href={'/wiki/' + encodeURIComponent(page.wiki)}>
            <BookOpen size={14} aria-hidden="true" />{m.silsilah_open_wiki()}
          </Button>
        {/if}
        {#if page.kind === 'suku'}
          <Button variant="ghost" size="sm" href={'/v1/silsilah/data/' + encodeURIComponent(page.slug) + '?unduh=json'} download>
            <Download size={14} aria-hidden="true" />{m.silsilah_download_json()}
          </Button>
          <Button variant="ghost" size="sm" href={'/v1/silsilah/data/' + encodeURIComponent(page.slug) + '?unduh=csv'} download>
            <Download size={14} aria-hidden="true" />{m.silsilah_download_csv()}
          </Button>
        {/if}
      </div>
    </header>

    {#if page.lookalikes.length}
      <aside class="sp-callout" aria-label={m.silsilah_lookalike_title()}>
        <strong>{m.silsilah_lookalike_title()}</strong>
        <div class="sp-callout-links">
          {#each page.lookalikes as d (d.slug)}
            <a href={'/silsilah/nama/' + encodeURIComponent(d.slug)}>
              {m.silsilah_lookalike_open({ name: d.name })}
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          {/each}
        </div>
      </aside>
    {/if}

    {#if page.placements.length}
      <section class="sp-sec" aria-labelledby={uid + '-place'}>
        <div class="sp-sec-top">
          <h2 id={uid + '-place'}>{m.silsilah_placements()}</h2>
          {#if page.disputed}
            <span class="sp-disputed-pill">
              <AlertCircle size={13} aria-hidden="true" />{m.silsilah_disputed_badge()}
            </span>
          {/if}
        </div>
        {#if page.disputed}
          <p class="sp-note">{m.silsilah_disputed_note()}</p>
        {/if}
        <div class="sp-versions" class:multi={page.placements.length > 1}>
          {#each page.placements as pl (pl.group.slug)}
            <article class="sp-vcard">
              <p class="sp-vtext">
                <a href={'/silsilah/' + encodeURIComponent(pl.group.slug)}>
                  {m.silsilah_placement_text({ group: pl.group.name })}
                </a>
              </p>
              <SourceChips sources={pl.sources} bases={pl.bases} attested={pl.attested} />
            </article>
          {/each}
        </div>
      </section>
    {/if}

    {#if page.point}
      <section class="sp-sec" aria-labelledby={uid + '-pt'}>
        <h2 id={uid + '-pt'}>{m.silsilah_point_heading()}</h2>
        <p class="sp-note">{m.silsilah_places_note()}</p>
        <div class="sp-point">
          <div class="sp-point-main">
            <MapPin size={18} aria-hidden="true" />
            <div>
              <strong>{page.point.note || `${page.point.lat.toFixed(4)}, ${page.point.lon.toFixed(4)}`}</strong>
              <small>{page.point.lat.toFixed(5)}, {page.point.lon.toFixed(5)}</small>
            </div>
          </div>
          <Button variant="outline" size="sm" href={osmPointUrl(page.point.lat, page.point.lon)} target="_blank" rel="noreferrer">
            {m.silsilah_open_osm()}<ExternalLink size={13} aria-hidden="true" />
          </Button>
          <SourceChips sources={[page.point.source]} />
        </div>
      </section>
    {/if}

    {#if page.facts.length}
      <section class="sp-sec" aria-labelledby={uid + '-facts'}>
        <h2 id={uid + '-facts'}>{m.silsilah_facts()}</h2>
        <div class="sp-facts">
          {#each page.facts as fact (fact.field)}
            <div class="sp-fact">
              <h3>{relationLabel(fact.field, 'out', msgs)}</h3>
              <div class="sp-versions" class:multi={fact.versions.length > 1}>
                {#each fact.versions as ver, idx (idx)}
                  <article class="sp-vcard">
                    <p class="sp-vtext">{ver.text}</p>
                    {#if ver.qualifier}<p class="sp-sub">{ver.qualifier}</p>{/if}
                    {#if ver.note}<p class="sp-sub">{ver.note}</p>{/if}
                    <SourceChips sources={ver.sources} bases={ver.bases} state={ver.state} attested={ver.attested} />
                  </article>
                {/each}
              </div>
            </div>
          {/each}
        </div>
      </section>
    {/if}

    {#if page.groups.length}
      <section class="sp-sec" aria-labelledby={uid + '-groups'}>
        <h2 id={uid + '-groups'}>{m.silsilah_groups_heading()}</h2>
        <div class="sp-groups">
          {#each page.groups as g (g.slug)}
            <article class="sp-group-card">
              <div class="sp-group-top">
                <h3><a href={'/silsilah/' + encodeURIComponent(g.slug)}>{g.name}</a></h3>
                <span class="sp-count">{m.silsilah_marga_count({ count: g.members })}</span>
              </div>
              <SourceChips sources={g.sources} />
              {#if g.origin.length}
                <div class="sp-origin">
                  {#each g.origin as ov, idx (idx)}
                    <p>{ov.text}</p>
                  {/each}
                </div>
              {/if}
              {#if g.list.length}
                <ul class="sp-marga-pills">
                  {#each g.list as item (item.slug)}
                    <li>
                      <a href={'/silsilah/' + encodeURIComponent(item.slug)} class:also={item.also.length > 0}>
                        <span>{item.name}</span>
                        {#if item.also.length}
                          <small>({m.silsilah_also_in({ groups: item.also.map((x) => x.name).join(', ') })})</small>
                        {/if}
                      </a>
                    </li>
                  {/each}
                </ul>
              {/if}
            </article>
          {/each}
        </div>
      </section>
    {/if}

    {#if page.kind !== 'suku' && page.members.length}
      <section class="sp-sec" aria-labelledby={uid + '-mem'}>
        <h2 id={uid + '-mem'}>{m.silsilah_members_heading()}</h2>
        <ul class="sp-links">
          {#each page.members as mem (mem.thing.slug)}
            <li class="sp-link-card">
              <div class="sp-link-top">
                <a class="sp-link-name" href={'/silsilah/' + encodeURIComponent(mem.thing.slug)}>{mem.thing.name}</a>
                <span class="sp-kind-sm">{kindLabel(mem.thing.kind, msgs)}</span>
              </div>
              {#if mem.also.length}
                <p class="sp-also">
                  {#each mem.also as other, j (other.slug)}
                    {#if j > 0}{' · '}{/if}<a href={'/silsilah/' + encodeURIComponent(other.slug)}>{m.silsilah_also_in({ groups: other.name })}</a>
                  {/each}
                </p>
              {/if}
              <SourceChips sources={mem.sources} />
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if lineageLinks.length}
      <section class="sp-sec" aria-labelledby={uid + '-lin'}>
        <h2 id={uid + '-lin'}>{m.silsilah_lineage_heading()}</h2>
        <p class="sp-note">{m.silsilah_women_note()}</p>
        <ul class="sp-links">
          {#each lineageLinks as l (l.claims.join(','))}
            <li class="sp-link-card">
              <div class="sp-link-top">
                <span class="sp-rel-pill">
                  {relationLabel(l.relation, l.direction, msgs)}{#if l.term}{' '}· <em>{l.term}</em>{/if}
                </span>
                <a class="sp-link-name" href={'/silsilah/' + encodeURIComponent(l.other.slug)}>
                  {l.other.name}<ArrowUpRight size={14} aria-hidden="true" />
                </a>
                <span class="sp-kind-sm">{kindLabel(l.other.kind, msgs)}</span>
              </div>
              {#if l.qualifier}<p class="sp-sub">{l.qualifier}</p>{/if}
              {#if l.note}<p class="sp-sub">{l.note}</p>{/if}
              <SourceChips sources={l.sources} bases={l.bases} attested={l.attested} />
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if tieLinks.length}
      <section class="sp-sec" aria-labelledby={uid + '-ties'}>
        <h2 id={uid + '-ties'}>{m.silsilah_ties_heading()}</h2>
        <ul class="sp-links">
          {#each tieLinks as l (l.claims.join(','))}
            <li class="sp-link-card">
              <div class="sp-link-top">
                <span class="sp-rel-pill">
                  {relationLabel(l.relation, l.direction, msgs)}{#if l.term}{' '}· <em>{l.term}</em>{/if}
                </span>
                <a class="sp-link-name" href={'/silsilah/' + encodeURIComponent(l.other.slug)}>
                  {l.other.name}<ArrowUpRight size={14} aria-hidden="true" />
                </a>
                <span class="sp-kind-sm">{kindLabel(l.other.kind, msgs)}</span>
              </div>
              {#if l.qualifier}<p class="sp-sub">{l.qualifier}</p>{/if}
              {#if l.note}<p class="sp-sub">{l.note}</p>{/if}
              <SourceChips sources={l.sources} bases={l.bases} attested={l.attested} />
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if placeLinks.length}
      <section class="sp-sec" aria-labelledby={uid + '-places'}>
        <h2 id={uid + '-places'}>{m.silsilah_places_heading()}</h2>
        <p class="sp-note">{m.silsilah_places_note()}</p>
        <ul class="sp-links">
          {#each placeLinks as l (l.claims.join(','))}
            <li class="sp-link-card">
              <div class="sp-link-top">
                <span class="sp-rel-pill">
                  {relationLabel(l.relation, l.direction, msgs)}{#if l.term}{' '}· <em>{l.term}</em>{/if}
                </span>
                <a class="sp-link-name" href={'/silsilah/' + encodeURIComponent(l.other.slug)}>
                  {l.other.name}<ArrowUpRight size={14} aria-hidden="true" />
                </a>
                <span class="sp-kind-sm">{kindLabel(l.other.kind, msgs)}</span>
              </div>
              {#if l.qualifier}<p class="sp-sub">{l.qualifier}</p>{/if}
              {#if l.note}<p class="sp-sub">{l.note}</p>{/if}
              <SourceChips sources={l.sources} bases={l.bases} attested={l.attested} />
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if page.kinship}
      <section class="sp-sec" aria-labelledby={uid + '-kin'}>
        <h2 id={uid + '-kin'}>{m.silsilah_kinship_heading()}</h2>
        <dl class="sp-dl">
          <div>
            <dt>{m.silsilah_kinship_descent()}</dt>
            <dd>{page.kinship.descent.value}{#if page.kinship.descent.term}{' '}({page.kinship.descent.term}){/if}</dd>
          </div>
          <div>
            <dt>{m.silsilah_kinship_exogamy()}</dt>
            <dd>{page.kinship.exogamy.value}</dd>
          </div>
          <div>
            <dt>{m.silsilah_kinship_mothers()}</dt>
            <dd>{page.kinship.mothersLine}</dd>
          </div>
        </dl>
        {#if page.kinship.terms.length}
          <dl class="sp-terms">
            {#each page.kinship.terms as t (t.term)}
              <div>
                <dt>{t.term}</dt>
                <dd>{t.meaning}</dd>
              </div>
            {/each}
          </dl>
        {/if}
      </section>
    {/if}

    {#if page.stories.length}
      <section class="sp-sec" aria-labelledby={uid + '-stories'}>
        <h2 id={uid + '-stories'}>{m.silsilah_stories_heading()}</h2>
        <div class="sp-stories">
          {#each page.stories as st (st.id)}
            {#if st.access === 'terbatas' && !st.text}
              <article class="sp-story restricted">
                <div class="sp-story-lock">
                  <Lock size={15} aria-hidden="true" />
                  <strong>{m.silsilah_story_restricted()}</strong>
                </div>
                <p>{m.silsilah_story_restricted_note()}</p>
                {#if st.mark}
                  <a class="sp-mark" href={st.mark.url} target="_blank" rel="noreferrer">
                    {st.mark.name}<ExternalLink size={12} aria-hidden="true" />
                  </a>
                {/if}
              </article>
            {:else}
              <article class="sp-story" class:restricted={st.access === 'terbatas'}>
                {#if st.access === 'terbatas'}
                  <p class="sp-story-lock">
                    <Lock size={14} aria-hidden="true" />
                    <span>{m.silsilah_story_restricted_member()}</span>
                  </p>
                {/if}
                <h3>{st.title || m.silsilah_story_restricted()}</h3>
                {#if st.text}
                  {#each st.text.split(/\n{2,}/) as para, j (j)}
                    <p>{para}</p>
                  {/each}
                {/if}
                {#if st.mark}
                  <a class="sp-mark" href={st.mark.url} target="_blank" rel="noreferrer">
                    {st.mark.name}<ExternalLink size={12} aria-hidden="true" />
                  </a>
                {/if}
                <SourceChips sources={st.sources} />
              </article>
            {/if}
          {/each}
        </div>
      </section>
    {/if}

    <section class="sp-sec" aria-labelledby={uid + '-att'}>
      <h2 id={uid + '-att'}>{m.silsilah_attestations_heading()}</h2>
      {#if page.attestations.length}
        <ul class="sp-links">
          {#each page.attestations as att (att.id)}
            <li class="sp-link-card">
              <div class="sp-link-top">
                <ShieldCheck size={16} aria-hidden="true" />
                <strong>{att.group.title}</strong>
              </div>
              {#if att.note}<p class="sp-vtext">{att.note}</p>{/if}
              <small class="sp-meta">{m.silsilah_attestation_meta({ count: att.claims.length, date: formatDate(att.created) })}</small>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="sp-note">{m.silsilah_attestations_empty()}</p>
      {/if}
    </section>

    <section class="sp-sec sp-contrib" aria-labelledby={uid + '-add'}>
      <div class="sp-sec-top">
        <h2 id={uid + '-add'}>{m.silsilah_add_claim()}</h2>
        {#if isHuman}
          <Button variant={formOpen ? 'default' : 'outline'} size="sm" onclick={toggleForm}>
            {#if formOpen}<X size={14} aria-hidden="true" />{m.common_close()}{:else}<Plus size={14} aria-hidden="true" />{m.silsilah_add_claim()}{/if}
          </Button>
        {:else if !auth.actor}
          <Button variant="outline" size="sm" href="/login">{m.silsilah_form_signin()}</Button>
        {/if}
      </div>
      <p class="sp-note">{m.silsilah_add_claim_hint()}</p>

      {#if formOpen && isHuman}
        <form class="sp-form" onsubmit={submitClaim}>
          <div class="sp-two">
            <div class="sp-field">
              <Label for={uid + '-rel'}>{m.silsilah_form_relation()}</Label>
              <select id={uid + '-rel'} bind:value={relation}>
                {#each VALUE_RELATIONS as r (r)}<option value={r}>{relationLabel(r, 'out', msgs)}</option>{/each}
                {#each LINK_RELATIONS as r (r)}<option value={r}>{relationLabel(r, 'out', msgs)}</option>{/each}
              </select>
            </div>
            <div class="sp-field">
              <Label for={uid + '-basis'}>{m.silsilah_form_basis()}</Label>
              <select id={uid + '-basis'} bind:value={basis}>
                {#each BASES as b (b)}<option value={b}>{basisLabel(b, msgs)}</option>{/each}
              </select>
            </div>
          </div>

          {#if isValueRelation(relation)}
            <div class="sp-field">
              <Label for={uid + '-val'}>{m.silsilah_form_value()}</Label>
              <Textarea id={uid + '-val'} bind:value={valueText} rows={2} maxlength={600} required />
            </div>
          {:else}
            <div class="sp-field">
              <Label for={uid + '-obj'}>{m.silsilah_form_object()}</Label>
              <select id={uid + '-obj'} bind:value={objectSlug} required>
                {#each indexChoices.filter((c) => c.slug !== page?.slug) as c (c.slug)}
                  <option value={c.slug}>{c.label}</option>
                {/each}
              </select>
            </div>
          {/if}

          <div class="sp-two">
            <div class="sp-field">
              <Label for={uid + '-st'}>{m.silsilah_form_source_title()}</Label>
              <Input id={uid + '-st'} bind:value={sourceTitle} maxlength={200} required />
            </div>
            <div class="sp-field">
              <Label for={uid + '-sa'}>{m.silsilah_form_source_at()}</Label>
              <Input id={uid + '-sa'} bind:value={sourceAt} maxlength={80} required />
            </div>
          </div>

          <div class="sp-two">
            <div class="sp-field">
              <Label for={uid + '-su'}>{m.silsilah_form_source_url()}</Label>
              <Input id={uid + '-su'} type="url" bind:value={sourceUrl} placeholder="https://..." maxlength={300} />
            </div>
            <div class="sp-field">
              <Label for={uid + '-ql'}>{m.silsilah_form_qualifier()}</Label>
              <Input id={uid + '-ql'} bind:value={qualifier} maxlength={200} />
            </div>
          </div>

          {#if formErr}<p class="sp-err" role="alert">{formErr}</p>{/if}
          <div class="sp-end">
            <Button type="submit" size="sm" disabled={busy || !sourceTitle.trim() || !sourceAt.trim()}>
              {m.silsilah_form_submit()}
            </Button>
          </div>
        </form>
      {/if}
    </section>

    {#if page.sources.length}
      <section class="sp-sec" aria-labelledby={uid + '-src'}>
        <h2 id={uid + '-src'}>{m.silsilah_sources_heading()}</h2>
        <ol class="sp-sources">
          {#each page.sources as s (s.id)}
            <li>
              <strong>{s.author || s.title}</strong>{#if s.year}{' '}({s.year}){/if}.{' '}
              {#if s.author && s.title}{s.title}.{' '}{/if}
              {#if s.rights}<span class="sp-meta">{s.rights}</span>{' '}{/if}
              {#if s.url}
                <a href={s.url} target="_blank" rel="noreferrer">{s.url}<ExternalLink size={11} aria-hidden="true" /></a>
              {/if}
            </li>
          {/each}
        </ol>
      </section>
    {/if}

    {#if page.withdrawn > 0}
      <p class="sp-note">{m.silsilah_withdrawn_note({ count: page.withdrawn })}</p>
    {/if}

    <p class="sp-oap">
      <Info size={16} aria-hidden="true" />
      <span>{m.silsilah_oap_note()}</span>
    </p>
  {/if}
</div>

<style>
  .sp { display: grid; gap: 26px; max-width: 840px; margin: 0 auto; padding: 20px 24px 64px; }
  .sp-crumbs { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-size: 14px; color: var(--muted-foreground); }
  .sp-crumbs a { display: inline-flex; align-items: center; gap: 5px; min-height: 36px; color: inherit; text-decoration: none; }
  .sp-crumbs a:hover { color: var(--foreground); }
  .sp-sep { opacity: 0.5; }
  .sp-err { margin: 0; font-size: 14.5px; color: var(--destructive); }

  .sp-head { display: grid; gap: 10px; }
  .sp-badges { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .sp-kind { display: inline-flex; align-items: center; padding: 3px 11px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--foreground) 6%, transparent); font-size: 12.5px; font-weight: 600; color: var(--muted-foreground); }
  .sp-disputed-pill { display: inline-flex; align-items: center; gap: 5px; padding: 3px 11px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--brand) 14%, transparent); font-size: 12.5px; font-weight: 650; color: var(--foreground); }
  h1 { margin: 0; font-size: clamp(28px, 5.4vw, 40px); font-weight: 800; letter-spacing: -0.028em; line-height: 1.08; }
  h2 { margin: 0; font-size: 19px; font-weight: 750; letter-spacing: -0.015em; }
  h3 { margin: 0; font-size: 16px; font-weight: 700; letter-spacing: -0.01em; }
  .sp-spell { margin: 0; font-size: 14.5px; line-height: 1.5; color: color-mix(in oklab, var(--foreground) 84%, transparent); }
  .sp-note { margin: 0; font-size: 14px; line-height: 1.5; color: var(--muted-foreground); max-width: 66ch; }
  .sp-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }

  .sp-callout { display: grid; gap: 6px; padding: 14px 16px; border: 1px solid var(--border); border-radius: var(--r-card); background: color-mix(in oklab, var(--brand) 7%, transparent); }
  .sp-callout strong { font-size: 14px; font-weight: 700; }
  .sp-callout-links { display: flex; flex-wrap: wrap; gap: 10px; }
  .sp-callout-links a { display: inline-flex; align-items: center; gap: 4px; font-size: 14px; font-weight: 600; color: var(--foreground); text-underline-offset: 3px; }

  .sp-sec { display: grid; gap: 12px; padding-top: 20px; border-top: 1px solid var(--border); }
  .sp-sec-top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }

  .sp-versions { display: grid; gap: 10px; }
  @media (min-width: 640px) { .sp-versions.multi { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .sp-vcard { display: grid; align-content: start; gap: 4px; padding: 14px 16px; border: 1px solid var(--border); border-radius: var(--r-card); background: var(--card, var(--background)); }
  .sp-vtext { margin: 0; font-size: 15px; line-height: 1.5; color: var(--foreground); }
  .sp-vtext a { color: inherit; font-weight: 700; text-underline-offset: 3px; }
  .sp-sub { margin: 2px 0 0; font-size: 13.5px; line-height: 1.45; color: var(--muted-foreground); }

  .sp-point { display: grid; gap: 10px; justify-items: start; padding: 14px 16px; border: 1px solid var(--border); border-radius: var(--r-card); background: var(--card, var(--background)); }
  .sp-point-main { display: flex; align-items: flex-start; gap: 10px; }
  .sp-point-main > div { display: grid; gap: 2px; }
  .sp-point-main strong { font-size: 15px; font-weight: 700; }
  .sp-point-main small { font-size: 13px; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }

  .sp-facts { display: grid; gap: 18px; }
  .sp-fact { display: grid; gap: 8px; }

  .sp-groups { display: grid; gap: 12px; }
  .sp-group-card { display: grid; gap: 10px; padding: 16px 18px; border: 1px solid var(--border); border-radius: var(--r-card); background: var(--card, var(--background)); }
  .sp-group-top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
  .sp-group-top h3 { font-size: 18px; font-weight: 800; }
  .sp-group-top h3 a { color: inherit; text-decoration: none; }
  .sp-group-top h3 a:hover { text-decoration: underline; text-underline-offset: 3px; }
  .sp-count { padding: 3px 10px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--foreground) 6%, transparent); font-size: 12.5px; font-weight: 600; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
  .sp-origin { display: grid; gap: 4px; font-size: 14px; line-height: 1.5; color: color-mix(in oklab, var(--foreground) 85%, transparent); }
  .sp-origin p { margin: 0; }
  .sp-marga-pills { display: flex; flex-wrap: wrap; gap: 6px; margin: 2px 0 0; padding: 0; list-style: none; }
  .sp-marga-pills a { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: 4px; padding: 6px 12px; border: 1px solid var(--border); border-radius: var(--r-pill); background: var(--background); color: var(--foreground); font-size: 13.5px; font-weight: 600; text-decoration: none; }
  .sp-marga-pills a:hover { border-color: color-mix(in oklab, var(--foreground) 35%, transparent); }
  .sp-marga-pills a.also { border-style: dashed; }
  .sp-marga-pills small { font-size: 12px; font-weight: 500; color: var(--muted-foreground); }

  .sp-links { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
  .sp-link-card { display: grid; gap: 4px; padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--r-field); background: var(--card, var(--background)); }
  .sp-link-top { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .sp-rel-pill { padding: 2px 10px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--foreground) 6%, transparent); font-size: 12.5px; font-weight: 600; color: var(--muted-foreground); }
  .sp-rel-pill em { font-style: italic; color: var(--foreground); }
  .sp-link-name { display: inline-flex; align-items: center; gap: 4px; font-size: 15.5px; font-weight: 700; color: var(--foreground); text-decoration: none; }
  .sp-link-name:hover { text-decoration: underline; text-underline-offset: 3px; }
  .sp-kind-sm { font-size: 12px; color: var(--muted-foreground); }
  .sp-also { margin: 2px 0 0; font-size: 13.5px; color: var(--muted-foreground); }
  .sp-also a { color: var(--foreground); font-weight: 600; text-underline-offset: 3px; }

  .sp-dl, .sp-terms { display: grid; margin: 0; border-top: 1px solid var(--border); }
  .sp-dl > div, .sp-terms > div { display: grid; gap: 4px; padding: 10px 0; border-bottom: 1px solid var(--border); }
  @media (min-width: 560px) { .sp-dl > div, .sp-terms > div { grid-template-columns: 180px minmax(0, 1fr); gap: 16px; } }
  .sp-dl dt, .sp-terms dt { font-size: 14px; font-weight: 700; color: var(--foreground); }
  .sp-dl dd, .sp-terms dd { margin: 0; font-size: 14.5px; line-height: 1.5; color: color-mix(in oklab, var(--foreground) 85%, transparent); }

  .sp-stories { display: grid; gap: 12px; }
  .sp-story { display: grid; gap: 8px; padding: 16px 18px; border: 1px solid var(--border); border-radius: var(--r-card); background: var(--card, var(--background)); }
  .sp-story.restricted { border-style: dashed; background: color-mix(in oklab, var(--foreground) 2.5%, transparent); }
  .sp-story p { margin: 0; font-size: 15px; line-height: 1.6; }
  .sp-story-lock { display: inline-flex; align-items: center; gap: 6px; font-size: 13.5px; font-weight: 650; color: var(--muted-foreground); }
  .sp-mark { display: inline-flex; align-items: center; gap: 5px; width: fit-content; padding: 4px 12px; border: 1px solid var(--border); border-radius: var(--r-pill); font-size: 13px; font-weight: 650; color: var(--foreground); text-decoration: none; }
  .sp-mark:hover { border-color: var(--foreground); }

  .sp-contrib { padding: 16px 18px; border: 1px solid var(--border); border-radius: var(--r-card); background: color-mix(in oklab, var(--foreground) 2%, transparent); }
  .sp-form { display: grid; gap: 12px; padding-top: 8px; border-top: 1px solid var(--border); }
  .sp-two { display: grid; gap: 10px; }
  @media (min-width: 560px) { .sp-two { grid-template-columns: 1fr 1fr; } }
  .sp-field { display: grid; gap: 5px; }
  .sp-field select { width: 100%; min-height: 40px; padding: 0 12px; border: 1px solid var(--input, var(--border)); border-radius: var(--r-field); background: var(--background); color: var(--foreground); font: inherit; font-size: 14px; }
  .sp-end { display: flex; justify-content: flex-end; }

  .sp-sources { display: grid; gap: 8px; margin: 0; padding-left: 1.4em; font-size: 14px; line-height: 1.5; }
  .sp-sources a { display: inline-flex; align-items: center; gap: 4px; color: var(--foreground); text-underline-offset: 3px; overflow-wrap: anywhere; }
  .sp-meta { font-size: 13px; color: var(--muted-foreground); }

  .sp-oap { display: flex; align-items: flex-start; gap: 10px; margin: 0; padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--r-card); background: color-mix(in oklab, var(--foreground) 2.5%, transparent); font-size: 13.5px; line-height: 1.45; color: var(--muted-foreground); }
  .sp-oap :global(svg) { flex: none; margin-top: 2px; }

  @media (max-width: 767px) { .sp { padding: 14px 16px 112px; gap: 20px; } }
</style>
