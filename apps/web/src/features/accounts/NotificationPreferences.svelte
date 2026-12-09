<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  import { Volume2, VolumeX } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import {
    notificationPreferences,
    notifyInfo,
    playCue,
    setActivitySound,
    setMessagesSound,
  } from '../../lib/notifications.svelte'
</script>

<section class="notification-preferences" aria-label={m.notif_sound()}>
  <div class="cx-between">
    <Label>{m.notif_sound_activity()}</Label>
    <Button
      variant="outline"
      aria-label={m.notif_sound_activity()}
      aria-pressed={notificationPreferences.activitySound}
      onclick={() => {
        const next = !notificationPreferences.activitySound
        setActivitySound(next)
        if (next) playCue('activity')
      }}
    >
      {#if notificationPreferences.activitySound}<Volume2 size={16} />{m.notif_sound_on()}{:else}<VolumeX size={16} />{m.notif_sound_off()}{/if}
    </Button>
  </div>
  <div class="cx-between">
    <Label>{m.notif_sound_messages()}</Label>
    <Button
      variant="outline"
      aria-label={m.notif_sound_messages()}
      aria-pressed={notificationPreferences.messagesSound}
      onclick={() => {
        const next = !notificationPreferences.messagesSound
        setMessagesSound(next)
        if (next) playCue('message')
      }}
    >
      {#if notificationPreferences.messagesSound}<Volume2 size={16} />{m.notif_sound_on()}{:else}<VolumeX size={16} />{m.notif_sound_off()}{/if}
    </Button>
  </div>
  <p class="cx-hint">{m.notif_sound_hint()}</p>
  <Label for="notification-volume">{m.notif_volume()}</Label>
  <input
    id="notification-volume"
    type="range"
    min="0"
    max="1"
    step="0.05"
    disabled={!notificationPreferences.sound}
    bind:value={notificationPreferences.volume}
  />
  <Button variant="ghost" onclick={() => notifyInfo(m.notif_sound_test_message())}>{m.notif_sound_test()}</Button>
</section>
