<script lang="ts">
  // The interface language picker (src/lib/i18n.ts). Each option is written in its own language, so a reader who
  // knows only one of them can still find it. Choosing reloads the page in that language.
  import { Button } from '$lib/components/ui/button/index.js'
  import { Languages } from '@lucide/svelte'
  import { m } from '../paraglide/messages.js'
  import { chooseLocale, getLocale, type Locale } from '../lib/i18n.ts'
  let { variant = 'panel', onchoose }: { variant?: 'panel' | 'menu'; onchoose?: () => void } = $props()
  const current = getLocale()
  const options: { locale: Locale; name: string }[] = [
    { locale: 'id', name: 'Bahasa Indonesia' },
    { locale: 'en', name: 'English' },
  ]
  function choose(locale: Locale) {
    onchoose?.()
    chooseLocale(locale)
  }
</script>

{#if variant === 'menu'}<nav class="preview-label language-switch" aria-label={m.language_label()}>
    <Languages size={14} aria-hidden="true" />
    {#each options as option, i (option.locale)}{#if i}<span class="language-dot" aria-hidden="true">·</span>{/if}<button
        type="button"
        lang={option.locale}
        aria-current={current === option.locale ? 'true' : undefined}
        onclick={() => choose(option.locale)}>{option.name}</button
      >{/each}
  </nav>{:else}<section class="language-settings">
    <h3 id="language-label">{m.language_label()}</h3>
    <div role="group" aria-labelledby="language-label" class="appearance-theme">
      {#each options as option (option.locale)}<Button
          variant="ghost"
          lang={option.locale}
          aria-pressed={current === option.locale}
          onclick={() => choose(option.locale)}>{option.name}</Button
        >{/each}
    </div>
    <p class="cx-hint">{m.language_hint()}</p>
  </section>{/if}

<style>
  .language-switch button {
    min-height: 36px;
    color: inherit;
    font: inherit;
    background: none;
    border: 0;
    padding: 0;
    cursor: pointer;
  }
  .language-switch button:hover {
    color: var(--foreground);
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .language-switch button[aria-current='true'] {
    color: var(--foreground);
    font-weight: 600;
  }
  .language-settings h3 {
    font-size: 14px;
    font-weight: 600;
    margin: 0 0 8px;
  }
  .language-settings .cx-hint {
    margin-top: 8px;
  }
</style>
