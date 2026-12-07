<script lang="ts">
  import { cn, type WithElementRef } from '$lib/utils.js'
  import { SIDEBAR_WIDTH, SIDEBAR_WIDTH_ICON } from './constants.js'
  import { setSidebar } from './context.svelte.js'
  import type { HTMLAttributes } from 'svelte/elements'

  let {
    ref = $bindable(null),
    open = $bindable(true),
    onOpenChange = () => {},
    class: className,
    style,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLDivElement>> & {
    open?: boolean
    onOpenChange?: (open: boolean) => void
  } = $props()

  setSidebar({
    open: () => open,
    setOpen: (value: boolean) => {
      open = value
      onOpenChange(value)
      // No cookie for the sidebar state: nothing reads it, and any cookie on a visitor's requests turns off the
      // visitors' edge cache for them (src/core/edge-cache.ts).
    },
  })
</script>

<!-- No tooltip provider: the shell's menu buttons carry no tooltips, and bits-ui's tooltip code would add to every
     first load (docs/performance.md). -->
<div
    data-slot="sidebar-wrapper"
    style="--sidebar-width: {SIDEBAR_WIDTH}; --sidebar-width-icon: {SIDEBAR_WIDTH_ICON}; {style}"
    class={cn(
      'group/sidebar-wrapper flex min-h-svh w-full has-data-[variant=inset]:bg-sidebar',
      className,
    )}
    bind:this={ref}
    {...restProps}
  >
    {@render children?.()}
  </div>
