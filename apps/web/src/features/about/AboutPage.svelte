<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  import { ArrowUpRight } from '@lucide/svelte'
  import { request } from '../../lib/api'

  const live = [
    m.ab_live_1(),
    m.ab_live_2(),
    m.ab_live_3(),
    m.ab_live_4(),
    m.ab_live_5(),
    m.ab_live_6(),
    m.ab_live_7(),
    m.ab_live_8(),
    m.ab_live_9(),
    m.ab_live_10(),
    m.ab_live_11(),
    m.ab_live_12(),
    m.ab_live_13(),
    m.ab_live_14(),
  ]
  const testing = [
    m.ab_test_1(),
    m.ab_test_2(),
    m.ab_test_3(),
    m.ab_test_4(),
  ]
  const lab = [
    {
      text: m.ab_lab_1(),
      href: 'https://github.com/yohn-maistre/etnos/tree/main/packages/pds',
      label: m.ab_lab_1_link(),
    },
    {
      text: m.ab_lab_2(),
      href: 'https://github.com/yohn-maistre/etnos/tree/main/packages/splat-worker',
      label: m.ab_lab_2_link(),
    },
  ]
  const next = [
    m.ab_next_1(),
    m.ab_next_2(),
    m.ab_next_3(),
  ]
  type Family = { key: string; title: string; basis: string; sources: { title: string; url: string }[] }
  let families = $state<Family[]>([])
  $effect(() => {
    const abort = new AbortController()
    request<{ families?: Family[] }>('/v1/contexts/catalogue', undefined, abort.signal, true)
      .then((r) => (families = r.families ?? []))
      .catch(() => {})
    return () => abort.abort()
  })
  const references = [
    {
      why: m.ab_ref_1(),
      cite: m.ab_ref_1_cite(),
      href: 'https://en.wikipedia.org/wiki/Five_Ws',
    },
    {
      why: m.ab_ref_2(),
      cite: 'Ranganathan (1933), Colon Classification, Madras Library Association',
      href: 'https://en.wikipedia.org/wiki/Colon_classification',
    },
    {
      why: m.ab_ref_3(),
      cite: 'DCMI, Dublin Core Metadata Terms (ISO 15836)',
      href: 'https://www.dublincore.org/specifications/dublin-core/dcmi-terms/',
    },
    {
      why: m.ab_ref_4(),
      cite: m.ab_ref_4_cite(),
      href: 'https://glottolog.org/',
    },
    {
      why: m.ab_ref_5(),
      cite: 'W3C (2009), SKOS Simple Knowledge Organization System Reference',
      href: 'https://www.w3.org/TR/skos-reference/',
    },
    {
      why: m.ab_ref_6(),
      cite: 'Duarte & Belarde-Lewis (2015), Imagining: Creating Spaces for Indigenous Ontologies, Cataloging & Classification Quarterly 53(5-6)',
      href: 'https://doi.org/10.1080/01639374.2015.1018396',
    },
    {
      why: m.ab_ref_7(),
      cite: m.ab_ref_7_cite(),
      href: 'https://doi.org/10.5334/dsj-2020-043',
    },
    {
      why: m.ab_ref_8(),
      cite: 'Local Contexts, Traditional Knowledge Labels',
      href: 'https://localcontexts.org/labels/traditional-knowledge-labels/',
    },
    {
      why: m.ab_ref_9(),
      cite: 'Mukurtu CMS',
      href: 'https://mukurtu.org/about/',
    },
    {
      why: m.ab_ref_10(),
      cite: m.ab_ref_10_cite(),
      href: 'https://doi.org/10.6035/recerca.5516',
    },
  ]
  const principles = [
    m.ab_pr_1(),
    m.ab_pr_2(),
    m.ab_pr_3(),
    m.ab_pr_4(),
    m.ab_pr_5(),
    m.ab_pr_6(),
  ]
  const lineage = [
    { when: '2023', text: m.ab_l_1() },
    {
      when: m.ab_mar_2025(),
      text: m.ab_l_2(),
      href: 'https://github.com/yohn-maistre/saireri-etnos',
    },
    {
      when: m.ab_mar_2026(),
      text: m.ab_l_3(),
      href: 'https://github.com/yohn-maistre/honai-metro',
    },
    {
      when: m.ab_oct_2026(),
      text: m.ab_l_4(),
    },
  ]
</script>

<article class="about-page">
  <header>
    <h1>{m.ab_title()}</h1>
    <p>
      {m.ab_lede()}
    </p>
  </header>

  <section aria-labelledby="about-live">
    <h2 id="about-live">{m.ab_live()}</h2>
    <ul>{#each live as item}<li>{item}</li>{/each}</ul>
  </section>

  <section aria-labelledby="about-testing">
    <h2 id="about-testing">{m.ab_testing()}</h2>
    <ul>{#each testing as item}<li>{item}</li>{/each}</ul>
  </section>

  <section aria-labelledby="about-lab">
    <h2 id="about-lab">{m.ab_lab()}</h2>
    <ul>
      {#each lab as item}<li>
          {item.text}
          <a href={item.href} target="_blank" rel="noreferrer">
            {item.label}<ArrowUpRight size={13} />
          </a>
        </li>{/each}
    </ul>
    <p class="about-note">
      {m.ab_note()}
    </p>
  </section>

  <section aria-labelledby="about-next">
    <h2 id="about-next">{m.ab_next()}</h2>
    <ul>{#each next as item}<li>{item}</li>{/each}</ul>
  </section>

  <section aria-labelledby="about-principles">
    <h2 id="about-principles">{m.ab_principles()}</h2>
    <ol>{#each principles as item}<li>{item}</li>{/each}</ol>
  </section>

  <section aria-labelledby="about-basis">
    <h2 id="about-basis">{m.ab_basis()}</h2>
    <p>
      {m.ab_basis_1()}
    </p>
    <h3 id="about-axes">{m.ab_axes()}</h3>
    <p>
      {m.ab_basis_2()}
    </p>
    <p>
      {m.ab_basis_3()}
    </p>
    <p>
      {m.ab_basis_4()}
    </p>
    {#if families.length}<ul class="about-basis">
        {#each families as f (f.key)}<li>
            <strong>{f.title}</strong>
            <span>{f.basis}</span>
            {#each f.sources as src (src.url)}<a href={src.url} target="_blank" rel="noreferrer">{src.title}</a>{/each}
          </li>{/each}
      </ul>{/if}
    <p>{m.ab_refs()}</p>
    <ul class="about-basis">
      {#each references as r (r.href)}<li>
          <span>{r.why}</span>
          <a href={r.href} target="_blank" rel="noreferrer">{r.cite}</a>
        </li>{/each}
    </ul>
  </section>

  <section aria-labelledby="about-origin">
    <h2 id="about-origin">{m.ab_origin()}</h2>
    <p>
      <a href="https://github.com/yohn-maistre/etnos" target="_blank" rel="noreferrer">{m.ab_code()}</a>
      {m.ab_code_rest()}
    </p>
    <p>{m.ab_years()}</p>
    <ul class="about-lineage">
      {#each lineage as step}<li>
          <strong>{step.when}</strong>
          {#if step.href}<a href={step.href} target="_blank" rel="noreferrer">
              {step.text}
            </a>{:else}<span>{step.text}</span>{/if}
        </li>{/each}
    </ul>
    <p>
      {m.ab_thanks()}
      <a href="https://github.com/Xyphyn/photon" target="_blank" rel="noreferrer"
        >Photon</a
      >
      {m.ab_thanks_and()}
      <a href="https://codeberg.org/rimu/pyfedi" target="_blank" rel="noreferrer"
        >PieFed</a
      >
      {m.ab_thanks_end()}
    </p>
  </section>

  <p class="about-source">
    <a
      href="https://github.com/yohn-maistre/etnos"
      target="_blank"
      rel="noreferrer"
    >
      {m.ab_source()} <ArrowUpRight size={14} />
    </a>
  </p>
</article>

<style>
  .about-page {
    max-width: 680px;
    padding: 28px 24px 56px;
    overflow-wrap: anywhere;
  }
  .about-page h1 {
    font-family: var(--font-editorial);
    font-weight: 400;
    font-size: clamp(28px, 4vw, 38px);
    letter-spacing: -0.025em;
    line-height: 1.12;
    text-wrap: balance;
    margin: 0 0 14px;
  }
  header p {
    font-size: 16px;
    line-height: 1.65;
    color: var(--muted-foreground);
  }
  section {
    margin-top: 32px;
    padding-top: 24px;
    border-top: 1px solid var(--reading-line, var(--border));
  }
  h2 {
    font-family: var(--font-editorial);
    font-weight: 400;
    font-size: 22px;
    letter-spacing: -0.02em;
    margin-bottom: 12px;
  }
  h3 {
    font-size: 16px;
    font-weight: 600;
    margin: 22px 0 8px;
  }
  section p + p {
    margin-top: 10px;
  }
  ul,
  ol {
    display: grid;
    gap: 8px;
    padding-left: 20px;
    font-size: 15px;
    line-height: 1.6;
  }
  ul {
    list-style: disc;
  }
  ol {
    list-style: decimal;
  }
  li::marker {
    color: var(--muted-foreground);
  }
  a {
    color: var(--brand);
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  li a {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    margin-left: 4px;
  }
  .about-basis { list-style: none; padding: 0; display: grid; gap: 12px; }
  .about-basis li { display: grid; gap: 2px; font-size: 14px; line-height: 1.55; }
  .about-basis span { color: var(--muted-foreground); }
  .about-basis a { font-size: 13px; text-decoration: underline; text-underline-offset: 3px; overflow-wrap: anywhere; }
  .about-lineage strong {
    margin-right: 6px;
  }
  section > p {
    margin-top: 12px;
    font-size: 15px;
    line-height: 1.65;
    color: var(--muted-foreground);
  }
  .about-source {
    margin-top: 32px;
    font-size: 15px;
  }
  .about-source a {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  @media (max-width: 640px) {
    .about-page {
      padding: 24px 16px 48px;
    }
  }
</style>
