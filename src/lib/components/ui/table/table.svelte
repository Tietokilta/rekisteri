<script lang="ts">
  import type { HTMLTableAttributes } from "svelte/elements";
  import { cn, type WithElementRef } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    stickyHeader = false,
    children,
    ...restProps
  }: WithElementRef<HTMLTableAttributes> & { stickyHeader?: boolean } = $props();
</script>

<div data-slot="table-container" class={cn("relative w-full overflow-x-auto", stickyHeader && "lg:overflow-x-visible")}>
  <table
    bind:this={ref}
    data-slot="table"
    class={cn(
      "w-full caption-bottom text-sm",
      stickyHeader &&
        "[&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:z-10 [&_thead_th]:shadow-[inset_0_-1px_0_0_var(--border)] [&_thead_tr]:border-b-0",
      className,
    )}
    {...restProps}
  >
    {@render children?.()}
  </table>
</div>
