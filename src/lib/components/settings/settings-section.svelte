<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  interface Props extends HTMLAttributes<HTMLElement> {
    // Also the anchor that links and redirects land on, e.g. #emails
    id: string;
    title: string;
    description?: string;
    action?: Snippet;
    children: Snippet;
  }

  let { id, title, description, action, children, ...rest }: Props = $props();
</script>

<section {id} aria-labelledby="{id}-title" class="scroll-mt-6 space-y-4 py-8 first:pt-0 last:pb-0" {...rest}>
  <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
    <div class="min-w-0 space-y-1">
      <h2 id="{id}-title" class="text-lg font-semibold">{title}</h2>
      {#if description}
        <p class="text-sm text-muted-foreground">{description}</p>
      {/if}
    </div>
    {#if action}
      <div class="shrink-0">{@render action()}</div>
    {/if}
  </div>
  {@render children()}
</section>
