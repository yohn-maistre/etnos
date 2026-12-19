<script lang="ts">
  // Shared horizontal lens switcher rendered under JelajahCrumbs across every knowledge lens page.
  import { onMount } from 'svelte'
  import { m } from '../../paraglide/messages.js'
  import {
    DEFAULT_KNOWLEDGE_LENSES,
    type KnowledgeLensId,
    type KnowledgeLensLabelKey,
  } from './lenses.ts'

  let { active }: { active: KnowledgeLensId } = $props()
  let listEl = $state<HTMLUListElement>()

  const LABELS: Record<KnowledgeLensLabelKey, () => string> = {
    lens_ensiklopedia: () => m.lens_ensiklopedia(),
    lens_bahasa: () => m.lens_bahasa(),
    lens_peta_kata: () => m.lens_peta_kata(),
    lens_silsilah: () => m.lens_silsilah(),
    lens_penampil: () => m.lens_penampil(),
    lens_lini_masa: () => m.lens_lini_masa(),
    lens_data: () => m.lens_data(),
  }

  onMount(() => {
    const current = listEl?.querySelector<HTMLElement>('[aria-current="page"]')
    current?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'auto' })
  })
</script>

<nav class="lens-bar" aria-label={m.lens_nav_label()}>
  <ul class="lens-list" bind:this={listEl}>
    {#each DEFAULT_KNOWLEDGE_LENSES as lens (lens.id)}
      <li>
        <a
          class="lens-pill"
          href={lens.href}
          aria-current={active === lens.id ? 'page' : undefined}
        >
          {LABELS[lens.labelKey]()}
        </a>
      </li>
    {/each}
  </ul>
</nav>
