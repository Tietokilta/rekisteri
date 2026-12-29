<script lang="ts">
  import { cn, type WithElementRef } from "#lib/utils.js";
  import type { HTMLAttributes } from "svelte/elements";

  let {
    ref = $bindable(null),
    class: className,
    children,
    ...restProps
  }: WithElementRef<HTMLAttributes<HTMLTableSectionElement>> = $props();
</script>

<thead
  bind:this={ref}
  data-slot="table-header"
  class={cn(
    "[&_th]:bg-[color-mix(in_oklab,var(--muted),var(--primary)_8%)] dark:[&_th]:bg-[color-mix(in_oklab,var(--muted),var(--primary)_16%)] [&_th_[data-slot=checkbox]]:border-foreground/30 [&_th_button:hover]:bg-foreground/10 dark:[&_th_button:hover]:bg-foreground/10 [&_th:first-child]:rounded-tl-md [&_th:last-child]:rounded-tr-md [&_tr]:border-b",
    className,
  )}
  {...restProps}
>
  {@render children?.()}
</thead>
