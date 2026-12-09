<script lang="ts">
  import '../../styles/screens/account.css'
  import { sitePlace } from '../../lib/site-place.ts'
  import * as Card from '$lib/components/ui/card/index.js'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import { Check, Moon, Sun } from '@lucide/svelte'
  import { appearance, palettes } from '../../lib/appearance.svelte'
  import { bases } from '../../lib/appearance-bases'
  import { contrast } from '../../lib/appearance-color'
  import { fontPairs } from '../../lib/font-pairs'
  import Choice from '../../components/Choice.svelte'
  import NotificationPreferences from './NotificationPreferences.svelte'
  import LanguageChoice from '../../components/LanguageChoice.svelte'
  import { m } from '../../paraglide/messages.js'
  let custom = $state(appearance.accent),
    invalid = $state(false)
</script>

<Card.Root class="appearance-card">
  <Card.Header><Card.Title>{m.appearance_title()}</Card.Title></Card.Header>
  <Card.Content class="etnos-stack">
    <LanguageChoice />
    <section class="font-settings">
      <Label for="font-pair">{m.appearance_font_pair()}</Label>
      <Choice
        id="font-pair"
        aria-label={m.appearance_font_pair()}
        bind:value={appearance.fontPair}
        items={fontPairs.map((p) => ({ value: p.id, label: p.name }))}
      />
      <div class="font-specimen">
        <h2>{m.appearance_specimen_title()}</h2>
        <p>{m.appearance_specimen_text()}</p>
        <small>
          {fontPairs.find((p) => p.id === appearance.fontPair)?.note}
        </small>
      </div>
    </section>
    <div role="group" aria-label={m.appearance_theme()} class="appearance-theme">
      <Button
        variant="ghost"
        aria-pressed={appearance.themeMode === 'light'}
        onclick={() => (appearance.themeMode = 'light')}
      >
        <Sun size={16} />{m.appearance_light()}
      </Button><Button
        variant="ghost"
        aria-pressed={appearance.themeMode === 'dark'}
        onclick={() => (appearance.themeMode = 'dark')}
      >
        <Moon size={16} />{m.appearance_dark()}
      </Button><Button
        variant="ghost"
        aria-pressed={appearance.themeMode === 'clock'}
        onclick={() => (appearance.themeMode = 'clock')}
      >
        {m.appearance_auto()}
      </Button>
    </div>
    <p class="cx-hint">{m.appearance_auto_hint({ place: sitePlace.label })}</p>
    <div>
      <Label>{m.appearance_base()}</Label>
      <div class="base-options" role="group" aria-label={m.appearance_base()}>
        {#each bases as base}<button
            class="base-choice"
            aria-pressed={appearance.base === base.id}
            onclick={() => (appearance.base = base.id)}
          >
            <span
              class="base-preview"
              style:background={appearance.theme === 'dark'
                ? base.dark[0]
                : base.light[0]}
            >
              <i
                style:background={appearance.theme === 'dark'
                  ? base.dark[1]
                  : base.light[1]}
              ></i>
              <i style:background={appearance.accent}></i>
            </span>
            <span>{base.name}</span>
            {#if appearance.base === base.id}<Check size={14} />{/if}
          </button>{/each}
      </div>
    </div>
    <div>
      <Label>{m.appearance_texture()}</Label>
      <div class="texture-options" role="group" aria-label={m.appearance_texture()}>
        {#each [['none', m.appearance_texture_none()], ['grain', m.appearance_texture_grain()], ['dither', m.appearance_texture_dither()]] as [id, name]}<Button
            variant="outline"
            aria-pressed={appearance.texture === id}
            onclick={() => (appearance.texture = id)}
          >
            {name}
          </Button>{/each}
      </div>
      {#if appearance.texture !== 'none'}<div
          class="texture-options"
          role="group"
          aria-label={m.appearance_texture_strength()}
        >
          <Button
            variant="outline"
            aria-pressed={appearance.textureStrength === 'soft'}
            onclick={() => (appearance.textureStrength = 'soft')}
          >
            {m.appearance_texture_soft()}
          </Button>
          <Button
            variant="outline"
            aria-pressed={appearance.textureStrength === 'full'}
            onclick={() => (appearance.textureStrength = 'full')}
          >
            {m.appearance_texture_full()}
          </Button>
        </div>{/if}
    </div>
    <div>
      <Label>{m.appearance_accent()}</Label>
      <div class="accent-options">
        {#each palettes as palette}<Button
            variant="outline"
            class="accent-choice"
            aria-pressed={appearance.accent === palette.color}
            onclick={() => {
              appearance.accent = palette.color
              custom = palette.color
              invalid = false
            }}
          >
            <span class="color-dot" style:background={palette.color}>
              {#if appearance.accent === palette.color}<Check
                  size={13}
                  color={contrast(palette.color, '#ffffff') > contrast(palette.color, '#111111') ? '#ffffff' : '#111111'}
                />{/if}
            </span>
            {palette.name}
          </Button>{/each}
      </div>
    </div>
    <form
      class="custom-accent"
      onsubmit={(e) => {
        e.preventDefault()
        invalid = !/^#[0-9a-f]{6}$/i.test(custom)
        if (!invalid) appearance.accent = custom.toLowerCase()
      }}
    >
      <div>
        <Label for="custom-accent">{m.appearance_custom()}</Label><Input
          id="custom-accent"
          bind:value={custom}
          placeholder="#c5b0e2"
          maxlength={7}
          spellcheck={false}
          aria-invalid={invalid}
        />
      </div>
      <Button type="submit" variant="outline">{m.appearance_apply()}</Button>
    </form>
    {#if invalid}<p role="alert" class="cx-form-error">
        {m.appearance_custom_invalid()}
      </p>{/if}
    <div class="media-preference">
      <div>
        <Label>{m.appearance_video()}</Label>
        <p class="cx-hint">{m.appearance_video_hint()}</p>
      </div>
      <Button
        variant="outline"
        aria-pressed={appearance.externalMedia}
        onclick={() => (appearance.externalMedia = !appearance.externalMedia)}
      >
        {appearance.externalMedia ? m.appearance_auto() : m.appearance_video_tap()}
      </Button>
    </div>
    <NotificationPreferences />
    <p class="cx-hint">{m.appearance_saved_hint()}</p>
  </Card.Content>
</Card.Root>
