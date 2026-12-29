<script lang="ts">
  import { LL } from "#lib/i18n/i18n-svelte.js";
  import HighlightedEmail from "#lib/components/highlighted-email.svelte";
  import LegalName from "#lib/components/legal-name.svelte";
  import type { MergeSuggestion } from "#lib/server/merge-suggestions.js";
  import SuggestionSignals from "./suggestion-signals.svelte";

  type Match = {
    user: {
      id: string;
      email: string;
      firstNames: string | null;
      lastName: string | null;
      preferredName: string | null;
    };
    suggestion: MergeSuggestion;
  };

  /** The selected target user's suggested source matches in the merge wizard, each one click away. */
  const { matches, onselect }: { matches: Match[]; onselect: (userId: string) => void } = $props();
</script>

<div data-testid="merge-likely-matches">
  <p class="mb-2 text-sm font-medium">{$LL.admin.users.suggestions.likelyMatches()}</p>
  <div class="grid gap-2 sm:grid-cols-2">
    {#each matches as { user, suggestion } (user.id)}
      {const extraShared = $derived(
        suggestion.sharedAddresses.filter((addr) => addr !== user.email.trim().toLowerCase()),
      )}
      <button
        type="button"
        onclick={() => onselect(user.id)}
        class="flex w-full min-w-0 flex-col gap-2 rounded-md border p-3 text-left hover:bg-muted"
        data-testid="merge-likely-match"
      >
        <span class="w-full min-w-0">
          <span class="block truncate font-mono text-sm" title={user.email}>
            <HighlightedEmail
              email={user.email}
              sharedAddresses={suggestion.sharedAddresses}
              sharedLocalParts={suggestion.sharedLocalParts}
            />
          </span>
          {#if extraShared.length > 0}
            <span class="block truncate font-mono text-xs text-muted-foreground">
              {#each extraShared as address, i (address)}
                {#if i > 0},
                {/if}<mark
                  class="bg-transparent font-medium text-amber-600 dark:text-amber-400"
                  data-highlight="shared-address"
                >
                  {address}
                </mark>
              {/each}
            </span>
          {/if}
          {#if user.firstNames || user.lastName}
            <span class="block truncate text-sm text-muted-foreground">
              {#if suggestion.sameName}
                <mark class="bg-transparent font-medium text-amber-600 dark:text-amber-400" data-highlight="same-name">
                  <LegalName {user} />
                </mark>
              {:else}
                <LegalName {user} />
              {/if}
            </span>
          {/if}
        </span>
        <SuggestionSignals {suggestion} candidateUserId={user.id} />
      </button>
    {/each}
  </div>
</div>
