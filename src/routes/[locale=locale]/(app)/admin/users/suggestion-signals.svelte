<script lang="ts">
  import { LL } from "#lib/i18n/i18n-svelte.js";
  import { cn } from "#lib/utils.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import * as Tooltip from "#lib/components/ui/tooltip/index.js";
  import CalendarX from "@lucide/svelte/icons/calendar-x";
  import CopyX from "@lucide/svelte/icons/copy-x";
  import Tags from "@lucide/svelte/icons/tags";
  import type { MergeSuggestion } from "#lib/server/merge-suggestions.js";

  /** Actionable membership and match-caution badges shared by merge suggestions and the merge wizard. */
  const {
    suggestion,
    account,
    candidateUserId,
  }: {
    suggestion: MergeSuggestion;
    /** When set, shows compact inline badges for that side of a merge suggestion row instead of the full set. */
    account?: "primary" | "secondary";
    /** In the merge wizard's likely matches list, the candidate source user ID (so we know whether source or target is unrenewed). */
    candidateUserId?: string;
  } = $props();

  const t = $derived($LL.admin.users.suggestions);

  const compact = $derived(account !== undefined);
  const sizeClass = $derived(compact ? "px-1.5 py-0 text-[11px] leading-4" : "");

  const matchTone = "border-dashed border-foreground/20 bg-transparent text-muted-foreground";

  const showRenewal = $derived(account ? suggestion.unrenewedAccount === account : suggestion.blocksRenewal);
  const unrenewedUserId = $derived(
    suggestion.unrenewedAccount === "primary"
      ? suggestion.primaryUserId
      : suggestion.unrenewedAccount === "secondary"
        ? suggestion.secondaryUserId
        : null,
  );
  const unrenewedIsSource = $derived(
    candidateUserId === undefined ? suggestion.unrenewedAccount === "secondary" : unrenewedUserId === candidateUserId,
  );
  const renewalLabel = $derived(
    compact ? t.notRenewed() : unrenewedIsSource ? t.sourceNotRenewed() : t.targetNotRenewed(),
  );
  const renewalHint = $derived(
    compact ? t.notRenewedHint() : unrenewedIsSource ? t.sourceNotRenewedHint() : t.targetNotRenewedHint(),
  );
  const showPairMembership = $derived(!account);
  const showMatch = $derived(!account || account === "secondary");
  const hasCommonName = $derived(suggestion.nameCount !== null && suggestion.nameCount > 2);
  const hasAny = $derived(
    showRenewal ||
      (showPairMembership && (suggestion.pastOverlap || suggestion.differentActiveMemberships)) ||
      (showMatch && (hasCommonName || suggestion.weak)),
  );
</script>

{#snippet signalBadge(
  label: string,
  hint: string,
  signal: string,
  className: string,
  variant: "default" | "outline" = "default",
  Icon?: typeof CalendarX,
)}
  <Tooltip.Root>
    <Tooltip.Trigger>
      {#snippet child({ props })}
        <Badge
          {...props}
          {variant}
          tabindex={compact ? 0 : undefined}
          class={cn(compact && "cursor-help", className)}
          data-signal={signal}
        >
          {#if Icon}
            <Icon aria-hidden="true" />
          {/if}
          {label}
        </Badge>
      {/snippet}
    </Tooltip.Trigger>
    <Tooltip.Content class="max-w-xs">{hint}</Tooltip.Content>
  </Tooltip.Root>
{/snippet}

{#if hasAny}
  <div
    class={compact ? "inline-flex flex-wrap items-center gap-1" : "flex flex-wrap items-center gap-1.5"}
    data-testid="suggestion-signals"
  >
    {#if showRenewal}
      {@render signalBadge(
        renewalLabel,
        renewalHint,
        "blocks-renewal",
        cn("border-transparent bg-violet-500/12 text-violet-600 dark:bg-violet-500/20 dark:text-violet-300", sizeClass),
        "default",
        CalendarX,
      )}
    {/if}
    {#if showPairMembership}
      {#if suggestion.pastOverlap}
        {@render signalBadge(
          t.pastOverlap(),
          t.pastOverlapHint(),
          "past-overlap",
          "border-transparent bg-destructive/12 text-destructive dark:bg-destructive/20",
          "default",
          CopyX,
        )}
      {/if}
      {#if suggestion.differentActiveMemberships}
        {@render signalBadge(
          t.differentActiveMemberships(),
          t.differentActiveMembershipsHint(),
          "different-active-memberships",
          "border-transparent bg-sky-500/12 text-sky-600 dark:bg-sky-500/20 dark:text-sky-300",
          "default",
          Tags,
        )}
      {/if}
    {/if}
    {#if showMatch}
      {#if hasCommonName && suggestion.nameCount !== null}
        {@render signalBadge(
          t.commonName({ count: suggestion.nameCount }),
          t.commonNameHint(),
          "common-name",
          cn(matchTone, sizeClass),
          "outline",
        )}
      {/if}
      {#if suggestion.weak}
        {@render signalBadge(t.weak(), t.weakHint(), "weak", cn(matchTone, sizeClass), "outline")}
      {/if}
    {/if}
  </div>
{/if}
