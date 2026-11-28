<script lang="ts">
  import { LL } from "#lib/i18n/i18n-svelte.js";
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

  /** The selected user's suggested matches in the merge dialog, each one click away. */
  const { matches, onselect }: { matches: Match[]; onselect: (suggestion: MergeSuggestion) => void } = $props();
</script>

<div data-testid="merge-likely-matches">
  <p class="mb-2 text-sm font-medium">{$LL.admin.users.suggestions.likelyMatches()}</p>
  <div class="space-y-2">
    {#each matches as { user, suggestion } (user.id)}
      <!-- Opens the suggestion in its own direction, which may swap the account kept -->
      <button
        type="button"
        onclick={() => onselect(suggestion)}
        class="flex w-full flex-col gap-2 rounded-md border p-3 text-left hover:bg-muted"
        data-testid="merge-likely-match"
      >
        <span>
          <span class="block font-mono text-sm">{user.email}</span>
          {#if user.firstNames || user.lastName}
            <span class="block text-sm text-muted-foreground"><LegalName {user} /></span>
          {/if}
        </span>
        <SuggestionSignals {suggestion} />
      </button>
    {/each}
  </div>
</div>
