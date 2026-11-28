<script lang="ts">
  import { LL } from "#lib/i18n/i18n-svelte.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import CalendarX from "@lucide/svelte/icons/calendar-x";
  import TriangleAlert from "@lucide/svelte/icons/triangle-alert";
  import type { MergeSuggestion } from "#lib/server/merge-suggestions.js";

  /** The evidence behind a suggested merge, strongest first, then what speaks against it. */
  const { suggestion }: { suggestion: MergeSuggestion } = $props();

  const t = $derived($LL.admin.users.suggestions);
</script>

<div class="flex flex-wrap items-center gap-1.5" data-testid="suggestion-signals">
  {#if suggestion.blocksRenewal}
    <Badge
      class="border-amber-600/40 bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
      title={t.blocksRenewalHint()}
      data-signal="blocks-renewal"
    >
      <CalendarX aria-hidden="true" />
      {t.blocksRenewal()}
    </Badge>
  {/if}
  {#if suggestion.weak}
    <Badge variant="outline" class="border-dashed text-muted-foreground" title={t.weakHint()} data-signal="weak">
      {t.weak()}
    </Badge>
  {/if}
  {#each suggestion.sharedAddresses as address (address)}
    <Badge variant="secondary" data-signal="shared-address">{t.sharedAddress({ address })}</Badge>
  {/each}
  {#if suggestion.sameName}
    <Badge variant="secondary" data-signal="same-name">{t.sameName()}</Badge>
  {/if}
  {#each suggestion.sharedLocalParts as localPart (localPart)}
    <Badge variant="outline" data-signal="same-local-part">{t.sameLocalPart({ localPart })}</Badge>
  {/each}
  {#if suggestion.nameCount !== null && suggestion.nameCount > 2}
    <Badge variant="outline" class="text-amber-800 dark:text-amber-300" data-signal="common-name">
      <TriangleAlert aria-hidden="true" />
      {t.commonName({ count: suggestion.nameCount })}
    </Badge>
  {/if}
  {#if suggestion.pastOverlap}
    <Badge
      variant="outline"
      class="text-amber-800 dark:text-amber-300"
      title={t.pastOverlapHint()}
      data-signal="past-overlap"
    >
      <TriangleAlert aria-hidden="true" />
      {t.pastOverlap()}
    </Badge>
  {/if}
</div>
