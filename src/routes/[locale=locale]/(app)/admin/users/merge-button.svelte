<script lang="ts">
  import { LL } from "#lib/i18n/i18n-svelte.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Tooltip from "#lib/components/ui/tooltip/index.js";
  import Merge from "@lucide/svelte/icons/merge";

  /** The merge button in a user row, with a count badge when the user has suggested matches. */
  const { matchCount, onclick }: { matchCount: number; onclick: () => void } = $props();

  const badge = $derived($LL.admin.users.suggestions.badge({ count: matchCount }));
</script>

{#if matchCount > 0}
  <Tooltip.Root>
    <Tooltip.Trigger>
      {#snippet child({ props })}
        <Button
          {...props}
          size="sm"
          variant="ghost"
          class="relative"
          {onclick}
          aria-label={`${$LL.admin.users.table.merge()} (${badge})`}
        >
          <Merge class="size-4" />
          <span
            class="absolute top-0.5 right-0.5 flex size-3.5 items-center justify-center rounded-full bg-primary text-[9px] leading-none font-semibold text-primary-foreground tabular-nums"
            aria-hidden="true"
            data-testid="merge-suggestion-badge"
          >
            {matchCount}
          </span>
        </Button>
      {/snippet}
    </Tooltip.Trigger>
    <Tooltip.Content>{badge}</Tooltip.Content>
  </Tooltip.Root>
{:else}
  <Button
    size="sm"
    variant="ghost"
    {onclick}
    title={$LL.admin.users.table.merge()}
    aria-label={$LL.admin.users.table.merge()}
  >
    <Merge class="size-4" />
  </Button>
{/if}
