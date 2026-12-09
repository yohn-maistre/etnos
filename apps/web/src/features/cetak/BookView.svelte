<script lang="ts">
  // Cetak: one renderer for every ETNOS book (the Kamus, a community's stories, a marga or a suku). On screen the
  // book reads as paper in the current theme; on paper it prints black on white with the footer on every page but
  // the cover. Only what `sealed` lets through reaches the page.
  import { m } from '../../paraglide/messages.js'
  import { intlLocale } from '../../lib/i18n.ts'
  import { qrSvg } from '../../lib/qr'
  import { renderMarkdown } from '../../lib/markdown-lazy.svelte'
  import { communityArtwork } from '../../lib/site-branding'
  import LandscapePrint from '../../components/LandscapePrint.svelte'
  import { citeNumbers, pageRules, sealed, shortUrl, type Book, type PageSize } from './book.ts'

  let { book: raw, size = 'A4' }: { book: Book; size?: PageSize } = $props()
  const book = $derived(sealed(raw))
  const art = $derived(communityArtwork(raw.kind + ':' + raw.id))
  const printed = $derived(new Date(raw.printed + 'T12:00:00Z').toLocaleDateString(intlLocale(), { day: 'numeric', month: 'long', year: 'numeric' }))
  const address = $derived(shortUrl(raw.url))
  const footer = $derived(m.cetak_footer({ url: address, date: printed }))
  const rules = $derived(pageRules(size, footer, m.cetak_page()))
  // A word book flows its letters in columns; every other book opens each chapter on a new page.
  const flowing = $derived(raw.kind === 'kamus')
  const cite = (ids: string[] | undefined) => citeNumbers(book, ids)
</script>

<svelte:head>{@html '<style data-cetak>' + rules + '</style>'}</svelte:head>

<article class="ck-book" class:ck-flow={flowing} data-size={size} aria-labelledby="ck-title">
  <section class="ck-sheet ck-cover">
    {#if art}<div class="ck-cover-art" aria-hidden="true"><LandscapePrint artwork={art} decorative /></div>{/if}
    <div class="ck-cover-text">
      <h1 id="ck-title">{book.title}</h1>
      {#if book.subtitle && book.subtitle !== book.title}<p class="ck-subtitle">{book.subtitle}</p>{/if}
    </div>
    <div class="ck-cover-foot">
      <div class="ck-imprint">
        <strong>etnos</strong>
        <span>{address}</span>
        <span>{m.cetak_printed({ date: printed })}</span>
      </div>
      <div class="ck-qr" title={book.url}>{@html qrSvg(book.url, 76)}</div>
    </div>
  </section>

  {#if book.chapters.length > 1}
    <nav class="ck-sheet ck-toc" aria-label={m.cetak_contents()}>
      <h2>{m.cetak_contents()}</h2>
      <ol class:ck-toc-letters={flowing}>
        {#each book.chapters as ch (ch.id)}<li><a href={'#' + ch.id}>{ch.title}</a></li>{/each}
        <li class="ck-toc-end"><a href="#ck-sumber">{m.cetak_sources()}</a></li>
      </ol>
    </nav>
  {/if}

  <div class="ck-sheet ck-body">
    {#if !book.chapters.length}<p class="ck-empty">{m.cetak_empty()}</p>{/if}
    {#each book.chapters as ch (ch.id)}
      <section class="ck-chapter" id={ch.id}>
        <h2>{ch.title}</h2>
        {#if ch.lede}<p class="ck-lede">{ch.lede}</p>{/if}
        {#each ch.blocks as b, i (i)}
          {#if b.kind === 'paragraph'}<p>{b.text}</p>
          {:else if b.kind === 'heading'}<h3>{b.text}</h3>
          {:else if b.kind === 'markdown'}<div class="ck-prose">{@html renderMarkdown(b.text)}</div>
          {:else if b.kind === 'entry'}
            <p class="ck-entry"><b>{b.head}</b>{#if b.note}{' '}<span class="ck-note">({b.note})</span>{/if}{' '}{b.body}{#if b.extra}{' '}<i>{b.extra}</i>{/if}{#if cite(b.cite)}{' '}<span class="ck-cite">{cite(b.cite)}</span>{/if}</p>
          {:else if b.kind === 'facts'}
            <dl class="ck-facts">
              {#each b.rows as r, j (j)}<dt>{r.label}</dt><dd>{r.value}{#if cite(r.cite)}{' '}<span class="ck-cite">{cite(r.cite)}</span>{/if}</dd>{/each}
            </dl>
          {:else if b.kind === 'versions'}
            <div class="ck-versions">
              <h3>{b.title}</h3>
              <ol>
                {#each b.rows as v, j (j)}
                  <li><span class="ck-v-text">{v.text}</span>{#if cite(v.cite)}{' '}<span class="ck-cite">{cite(v.cite)}</span>{/if}
                    <span class="ck-v-meta">{v.basis} · {v.holder} · {v.state}</span>
                    {#if v.note}<span class="ck-v-note">{v.note}</span>{/if}
                  </li>
                {/each}
              </ol>
            </div>
          {:else if b.kind === 'list'}
            {#if b.title}<h3>{b.title}</h3>{/if}
            <ul class="ck-list">{#each b.items as item, j (j)}<li>{item}</li>{/each}</ul>
          {:else if b.kind === 'story'}
            <div class="ck-story"><h3>{b.title}</h3>{#if b.text}{#each b.text.split(/\n{2,}/) as para, j (j)}<p>{para}</p>{/each}{/if}{#if cite(b.cite)}<p class="ck-cite">{cite(b.cite)}</p>{/if}</div>
          {:else if b.kind === 'withheld'}
            <div class="ck-withheld">
              <h3>{b.title}</h3>
              <p>{m.cetak_withheld_story()}</p>
              <p class="ck-mark"><a href={b.mark.url}>{b.mark.name}</a>{#if b.mark.text}{' '}{b.mark.text}{/if}</p>
            </div>
          {/if}
        {/each}
      </section>
    {/each}
  </div>

  <section class="ck-sheet ck-colophon" id="ck-sumber">
    <h2>{m.cetak_sources()}</h2>
    {#if book.sources.length}
      <ol class="ck-sources">
        {#each book.sources as s (s.id)}
          <li>{#if s.url && shortUrl(s.url) === s.text}<a href={s.url}>{s.text}</a>{:else}{s.text}{#if s.url}{' '}<a href={s.url}>{shortUrl(s.url)}</a>{/if}{/if}{#if s.licence}{' '}<span class="ck-note">{m.cetak_licence_of({ licence: s.licence })}</span>{/if}</li>
        {/each}
      </ol>
    {:else}<p>{m.cetak_no_sources()}</p>{/if}
    <h2 class="ck-colophon-title">{m.cetak_about_book()}</h2>
    {#each book.notes as note, i (i)}<p>{note}</p>{/each}
    {#if book.licences.length}<p>{m.cetak_licences({ list: book.licences.join(', ') })}</p>{/if}
    {#if book.nonCommercial}<p><strong>{m.cetak_noncommercial()}</strong></p>{/if}
    {#if book.withheld}<p>{m.cetak_withheld({ count: book.withheld })}</p>{/if}
    {#if book.contributors.length}<p>{m.cetak_contributors({ names: book.contributors.join(', ') })}</p>{/if}
    <p>{m.cetak_made({ url: address, date: printed })}</p>
    {#if art}<p class="ck-note">{m.cetak_cover_art()}</p>{/if}
  </section>
</article>

<style>
  .ck-book {
    --ck-paper: var(--card, var(--background));
    --ck-ink: var(--foreground);
    --ck-muted: var(--muted-foreground);
    --ck-rule: var(--border);
    display: grid;
    gap: 14px;
    max-width: 760px;
    margin: 0 auto;
    color: var(--ck-ink);
    font-size: 15px;
    line-height: 1.55;
    font-variant-numeric: oldstyle-nums proportional-nums;
  }
  .ck-sheet {
    background: var(--ck-paper);
    border: 1px solid var(--ck-rule);
    border-radius: var(--r-card);
    padding: clamp(22px, 6vw, 56px) clamp(18px, 7vw, 64px);
  }
  .ck-book :global(::selection) { background: color-mix(in oklab, var(--brand) 22%, transparent); }
  .ck-book a { color: inherit; text-decoration-thickness: 1px; text-underline-offset: 0.2em; text-decoration-color: color-mix(in oklab, currentColor 40%, transparent); }
  .ck-book a:hover { text-decoration-color: currentColor; }
  .ck-book a:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; border-radius: 3px; }

  /* Cover */
  .ck-cover { display: flex; flex-direction: column; gap: 28px; aspect-ratio: 210 / 297; padding-top: 0; padding-left: 0; padding-right: 0; overflow: hidden; }
  .ck-book[data-size='A5'] .ck-cover { aspect-ratio: 148 / 210; }
  .ck-cover-art { height: 34%; min-height: 120px; overflow: hidden; border-bottom: 1px solid var(--ck-rule); }
  .ck-cover-art :global(img) { width: 100%; height: 100%; object-fit: cover; object-position: 50% 62%; display: block; }
  .ck-cover-text { flex: 1; padding: 0 clamp(18px, 7vw, 64px); }
  .ck-cover h1 { margin: 0; font-size: clamp(32px, 8.4vw, 60px); font-weight: 800; line-height: 1.02; letter-spacing: -0.03em; text-wrap: balance; }
  .ck-subtitle { margin: 14px 0 0; font-size: clamp(16px, 3.6vw, 20px); line-height: 1.35; color: var(--ck-muted); text-wrap: balance; }
  .ck-cover-foot { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; padding: 0 clamp(18px, 7vw, 64px); }
  .ck-imprint { display: grid; gap: 2px; font-size: 13px; line-height: 1.35; color: var(--ck-muted); font-variant-numeric: tabular-nums; min-width: 0; overflow-wrap: anywhere; }
  .ck-imprint strong { color: var(--ck-ink); font-size: 15px; font-weight: 800; letter-spacing: 0.02em; }
  .ck-qr { flex: none; width: 76px; height: 76px; padding: 4px; background: #fff; border-radius: 6px; }
  .ck-qr :global(svg) { display: block; width: 100%; height: 100%; }

  /* Contents */
  .ck-toc h2, .ck-chapter h2, .ck-colophon h2 { margin: 0 0 14px; font-size: 26px; font-weight: 800; line-height: 1.15; letter-spacing: -0.02em; text-wrap: balance; }
  .ck-toc ol { margin: 0; padding: 0; list-style: none; counter-reset: ck; }
  .ck-toc li { counter-increment: ck; border-top: 1px solid var(--ck-rule); }
  .ck-toc li a { display: flex; gap: 14px; padding: 11px 0; text-decoration: none; font-size: 16px; font-weight: 650; }
  .ck-toc li a::before { content: counter(ck); min-width: 1.6em; color: var(--ck-muted); font-weight: 500; font-variant-numeric: tabular-nums; }
  .ck-toc li.ck-toc-end a::before { content: ''; }
  .ck-toc li a:hover { color: var(--brand); }
  .ck-toc ol.ck-toc-letters { display: flex; flex-wrap: wrap; gap: 6px; }
  .ck-toc ol.ck-toc-letters li { border: 0; }
  .ck-toc ol.ck-toc-letters li a { padding: 0; min-width: 40px; height: 40px; align-items: center; justify-content: center; border: 1px solid var(--ck-rule); border-radius: var(--r-pill); font-weight: 700; }
  .ck-toc ol.ck-toc-letters li a::before { content: none; }
  .ck-toc ol.ck-toc-letters li.ck-toc-end a { padding: 0 16px; }

  /* Chapters */
  .ck-body { display: grid; gap: 40px; }
  .ck-chapter { max-width: 68ch; scroll-margin-top: 80px; }
  .ck-chapter > p, .ck-prose :global(p) { margin: 0 0 12px; }
  .ck-chapter h3 { margin: 22px 0 8px; font-size: 17px; font-weight: 750; line-height: 1.3; letter-spacing: -0.01em; }
  .ck-lede { font-size: 17px; line-height: 1.5; color: color-mix(in oklab, var(--ck-ink) 82%, transparent); margin: 0 0 18px; }
  .ck-prose :global(h2), .ck-prose :global(h3) { margin: 20px 0 8px; font-size: 17px; font-weight: 750; }
  .ck-entry { margin: 0 0 8px; break-inside: avoid; }
  .ck-entry b { font-weight: 750; }
  .ck-note, .ck-cite { color: var(--ck-muted); }
  .ck-cite { font-size: 12.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .ck-facts { display: grid; grid-template-columns: minmax(96px, 30%) 1fr; gap: 0 18px; margin: 0 0 18px; }
  .ck-facts dt, .ck-facts dd { margin: 0; padding: 9px 0; border-top: 1px solid var(--ck-rule); }
  .ck-facts dt { color: var(--ck-muted); font-size: 14px; }
  .ck-versions { margin: 0 0 18px; }
  .ck-versions h3 { break-after: avoid; }
  .ck-versions ol { margin: 0; padding: 0 0 0 1.4em; list-style: decimal; }
  .ck-versions li { margin: 0 0 10px; padding-left: 2px; break-inside: avoid; }
  .ck-v-meta, .ck-v-note { display: block; font-size: 13px; line-height: 1.4; color: var(--ck-muted); }
  .ck-list { margin: 0 0 14px; padding-left: 1.2em; list-style: disc; }
  .ck-list li { margin: 0 0 4px; overflow-wrap: anywhere; }
  .ck-story { margin: 0 0 18px; }
  .ck-withheld { margin: 0 0 18px; padding: 14px 16px; border: 1px dashed color-mix(in oklab, var(--ck-ink) 35%, transparent); border-radius: var(--r-field); break-inside: avoid; }
  .ck-withheld h3 { margin-top: 0; }
  .ck-withheld p { margin: 0 0 6px; }
  .ck-mark { font-size: 13.5px; font-weight: 650; }
  .ck-empty { color: var(--ck-muted); }

  /* A word book: letters flow in two columns on wide paper. */
  .ck-flow .ck-body { display: block; columns: 2 300px; column-gap: 36px; }
  .ck-flow .ck-chapter { max-width: none; margin: 0 0 20px; }
  .ck-flow .ck-chapter h2 { font-size: 22px; margin: 0 0 6px; break-after: avoid; }

  /* Sources and colophon */
  .ck-sources { margin: 0 0 26px; padding-left: 1.9em; font-size: 14px; line-height: 1.45; list-style: decimal; }
  .ck-sources li::marker, .ck-versions li::marker { color: var(--ck-muted); font-variant-numeric: tabular-nums; }
  .ck-sources li { margin: 0 0 8px; overflow-wrap: anywhere; }
  .ck-colophon > p { margin: 0 0 10px; font-size: 14px; line-height: 1.5; max-width: 68ch; }
  .ck-colophon-title { margin-top: 8px !important; font-size: 19px !important; }

  @media (max-width: 520px) {
    .ck-book { font-size: 15px; gap: 10px; }
    .ck-facts { grid-template-columns: 1fr; }
    .ck-facts dd { border-top: 0; padding-top: 0; }
    .ck-toc h2, .ck-chapter h2, .ck-colophon h2 { font-size: 22px; }
  }

  @media print {
    .ck-book { display: block; max-width: none; margin: 0; color: #111; font-size: 10.5pt; line-height: 1.5; --ck-paper: #fff; --ck-ink: #111; --ck-muted: #555; --ck-rule: #ccc; }
    .ck-book[data-size='A5'] { font-size: 9.5pt; }
    .ck-sheet { border: 0; border-radius: 0; padding: 0; background: none; }
    .ck-cover { aspect-ratio: auto; height: 250mm; break-after: page; gap: 10mm; }
    .ck-book[data-size='A5'] .ck-cover { height: 176mm; }
    .ck-cover-art { border: 0; }
    .ck-cover-text, .ck-cover-foot { padding: 0; }
    .ck-cover h1 { font-size: 34pt; }
    .ck-book[data-size='A5'] .ck-cover h1 { font-size: 26pt; }
    .ck-toc { break-after: page; }
    .ck-toc h2, .ck-chapter h2, .ck-colophon h2 { font-size: 18pt; }
    .ck-body { display: block; }
    .ck-chapter { max-width: none; break-before: page; }
    .ck-chapter:first-child { break-before: auto; }
    .ck-chapter h2, .ck-chapter h3 { break-after: avoid; }
    .ck-flow .ck-body { columns: 2; column-gap: 8mm; }
    .ck-flow .ck-chapter { break-before: auto; }
    .ck-flow .ck-chapter h2 { font-size: 15pt; }
    .ck-colophon { break-before: page; }
    .ck-cite { font-size: 8pt; }
    .ck-book a { text-decoration: none; }
  }
</style>
