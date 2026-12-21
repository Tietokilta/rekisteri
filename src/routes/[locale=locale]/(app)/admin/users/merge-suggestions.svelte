<script lang="ts">
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { cn, formatDateTime } from "#lib/utils.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import LegalName from "#lib/components/legal-name.svelte";
  import MembershipYearStrip from "#lib/components/membership-year-strip.svelte";
  import type { MembershipHistoryEntry } from "#lib/shared/membership-years.js";
  import type { MergeSuggestion } from "#lib/server/merge-suggestions.js";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import Merge from "@lucide/svelte/icons/merge";
  import X from "@lucide/svelte/icons/x";
  import { SvelteSet } from "svelte/reactivity";
  import { toast } from "svelte-sonner";
  import SuggestionSignals from "./suggestion-signals.svelte";
  import { dismissMergeSuggestion } from "./suggestions.remote";

  type User = {
    id: string;
    email: string;
    firstNames: string | null;
    lastName: string | null;
    preferredName: string | null;
    lastActiveAt: Date | null;
  };

  type Props = {
    /** Where the suggestions query is: still loading, failed, or ready to show */
    status: "loading" | "error" | "ready";
    suggestions: MergeSuggestion[];
    history: Record<string, MembershipHistoryEntry[]>;
    users: Map<string, User>;
    onreview: (suggestion: MergeSuggestion) => void;
  };

  /** Likely duplicate accounts as compact rows; each opens its year strip on demand. Hidden when there are none. */
  const { status, suggestions, history, users, onreview }: Props = $props();

  const t = $derived($LL.admin.users.suggestions);
  const pageSize = 10;
  let shown = $state(pageSize);
  let dismissing = $state<string | null>(null);
  const expanded = new SvelteSet<string>();

  const keyOf = (s: MergeSuggestion) => `${s.primaryUserId}:${s.secondaryUserId}`;

  function toggle(key: string) {
    if (expanded.has(key)) expanded.delete(key);
    else expanded.add(key);
  }

  async function dismiss(suggestion: MergeSuggestion) {
    dismissing = keyOf(suggestion);
    try {
      await dismissMergeSuggestion({ userAId: suggestion.primaryUserId, userBId: suggestion.secondaryUserId });
      toast.success(t.dismissed());
    } catch {
      toast.error(t.dismissFailed());
    } finally {
      dismissing = null;
    }
  }
</script>

{#snippet account(user: User)}
  <div class="min-w-0">
    <p class="truncate font-mono text-sm" title={user.email}>{user.email}</p>
    <p class="truncate text-xs text-muted-foreground">
      {#if user.firstNames || user.lastName}<LegalName {user} /> ·{/if}
      {$LL.admin.users.table.lastActive()}:
      {user.lastActiveAt ? formatDateTime(user.lastActiveAt, $locale) : $LL.admin.users.table.never()}
    </p>
  </div>
{/snippet}

{#if status === "error"}
  <p class="mb-8 text-sm text-destructive">{t.loadFailed()}</p>
{:else if status === "loading"}
  <section class="mb-8" aria-busy="true" data-testid="merge-suggestions-loading">
    <h2 class="mb-1 text-xl font-semibold">{t.title()}</h2>
    <p class="flex items-center gap-2 text-sm text-muted-foreground">
      <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
      {t.loading()}
    </p>
  </section>
{:else if suggestions.length > 0}
  <section class="mb-8" data-testid="merge-suggestions" aria-labelledby="merge-suggestions-title">
    <div class="mb-1 flex flex-wrap items-baseline gap-x-3">
      <h2 id="merge-suggestions-title" class="text-xl font-semibold">{t.title()}</h2>
      <span class="text-sm text-muted-foreground tabular-nums">{t.count({ count: suggestions.length })}</span>
    </div>
    <p class="mb-4 text-sm text-muted-foreground">{t.description()}</p>

    <ul class="divide-y rounded-md border">
      {#each suggestions.slice(0, shown) as suggestion (keyOf(suggestion))}
        {@const key = keyOf(suggestion)}
        {@const primary = users.get(suggestion.primaryUserId)}
        {@const secondary = users.get(suggestion.secondaryUserId)}
        {#if primary && secondary}
          <li
            class="px-4 py-3"
            data-testid="merge-suggestion"
            data-primary-user-id={primary.id}
            data-secondary-user-id={secondary.id}
          >
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0 flex-1 pt-1">
                <SuggestionSignals {suggestion} />
              </div>
              <div class="ml-auto flex flex-wrap items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-expanded={expanded.has(key)}
                  onclick={() => toggle(key)}
                  data-testid="merge-suggestion-years"
                >
                  <ChevronDown class={cn("size-4 transition-transform", expanded.has(key) && "rotate-180")} />
                  {t.showYears()}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={dismissing === key}
                  onclick={() => dismiss(suggestion)}
                  data-testid="merge-suggestion-dismiss"
                >
                  <X class="size-4" />
                  {t.dismiss()}
                </Button>
                <Button size="sm" onclick={() => onreview(suggestion)} data-testid="merge-suggestion-review">
                  <Merge class="size-4" />
                  {t.review()}
                </Button>
              </div>
            </div>
            <div class="mt-1 grid gap-2 sm:grid-cols-[5rem_minmax(0,1fr)_minmax(0,1fr)]">
              <div class="hidden sm:block" aria-hidden="true"></div>
              {@render account(primary)}
              {@render account(secondary)}
            </div>
            {#if expanded.has(key)}
              <MembershipYearStrip
                rowsOnly
                class="mt-2.5"
                primary={{ label: primary.email, members: history[primary.id] ?? [] }}
                secondary={{ label: secondary.email, members: history[secondary.id] ?? [] }}
              />
            {/if}
          </li>
        {/if}
      {/each}
    </ul>

    {#if suggestions.length > shown}
      <Button variant="outline" size="sm" class="mt-3" onclick={() => (shown += pageSize)}>
        {t.showMore({ count: Math.min(pageSize, suggestions.length - shown) })}
      </Button>
    {/if}
  </section>
{/if}
