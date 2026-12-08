<script lang="ts">
  // The note on /communities?welcome=1 after a new account signs up.
  import { X } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { m } from '../../paraglide/messages.js'
  let { name, navigate }: { name: string; navigate: (href: string) => void } = $props()
</script>

<div class="signup-welcome" role="status">
  <div>
    <strong>{m.communities_welcome({ name })}</strong>
    <p>{m.communities_welcome_hint()}</p>
  </div>
  <Button
    variant="ghost"
    size="icon"
    aria-label={m.welcome_close()}
    onclick={() => navigate('/communities')}
  >
    <X size={16} />
  </Button>
</div>
