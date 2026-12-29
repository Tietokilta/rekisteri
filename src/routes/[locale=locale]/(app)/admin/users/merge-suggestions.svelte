<script lang="ts">
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { cn, formatDateTime } from "#lib/utils.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Tooltip from "#lib/components/ui/tooltip/index.js";
  import HighlightedEmail from "#lib/components/highlighted-email.svelte";
  import LegalName from "#lib/components/legal-name.svelte";
  import MembershipYearStrip from "#lib/components/membership-year-strip.svelte";
  import type { MembershipHistoryEntry } from "#lib/shared/membership-years.js";
  import type { MergeSuggestion } from "#lib/server/merge-suggestions.js";
  import ArrowRight from "@lucide/svelte/icons/arrow-right";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import CopyX from "@lucide/svelte/icons/copy-x";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import Merge from "@lucide/svelte/icons/merge";
  import Tags from "@lucide/svelte/icons/tags";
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

{#snippet account(user: User, suggestion: MergeSuggestion, side: "primary" | "secondary", roleLabel: string)}
  {const extraShared = $derived(suggestion.sharedAddresses.filter((addr) => addr !== user.email.trim().toLowerCase()))}
  <div class="min-w-0" data-account={side}>
    <div class="flex min-h-5 flex-wrap items-center gap-1.5">
      <p class="text-[11px] font-medium text-muted-foreground">{roleLabel}</p>
      <SuggestionSignals {suggestion} account={side} />
    </div>
    <p class="truncate font-mono text-sm text-foreground" title={user.email}>
      <HighlightedEmail
        email={user.email}
        sharedAddresses={suggestion.sharedAddresses}
        sharedLocalParts={suggestion.sharedLocalParts}
      />
    </p>
    {#if extraShared.length > 0}
      <p class="truncate font-mono text-xs text-muted-foreground">
        {#each extraShared as address, i (address)}
          {#if i > 0},
          {/if}<mark
            class="bg-transparent font-medium text-amber-600 dark:text-amber-400"
            data-highlight="shared-address"
          >
            {address}
          </mark>
        {/each}
      </p>
    {/if}
    <p class="truncate text-xs text-muted-foreground">
      {#if user.firstNames || user.lastName}
        {#if suggestion.sameName}
          <mark class="bg-transparent font-medium text-amber-600 dark:text-amber-400" data-highlight="same-name">
            <LegalName {user} />
          </mark>
        {:else}
          <LegalName {user} />
        {/if}
        ·
      {/if}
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
    <p class="mb-4 text-sm text-muted-foreground">
      {t.description()}
      <span class="font-medium text-amber-600 dark:text-amber-400">{t.highlightLabel()}</span>
      {t.highlightExplainer()}
    </p>

    <ul class="divide-y divide-border rounded-lg border bg-card shadow-xs">
      {#each suggestions.slice(0, shown) as suggestion (keyOf(suggestion))}
        {const key = $derived(keyOf(suggestion))}
        {const primary = $derived(users.get(suggestion.primaryUserId))}
        {const secondary = $derived(users.get(suggestion.secondaryUserId))}
        {#if primary && secondary}
          <li
            class="px-4 py-3.5"
            data-testid="merge-suggestion"
            data-primary-user-id={primary.id}
            data-secondary-user-id={secondary.id}
          >
            <div
              class="grid items-center gap-y-2 sm:grid-cols-[minmax(0,1fr)_1.5rem_minmax(0,1fr)_auto] sm:gap-x-4 lg:grid-cols-[minmax(0,1fr)_1.5rem_minmax(0,1fr)_auto_auto]"
            >
              {@render account(secondary, suggestion, "secondary", $LL.admin.users.merge.secondaryUser())}
              <div
                class={cn(
                  "items-center justify-items-center gap-1.5 sm:grid sm:grid-rows-[1rem_1rem_1rem] sm:gap-0.5",
                  suggestion.pastOverlap || suggestion.differentActiveMemberships ? "flex" : "hidden",
                )}
              >
                {#if suggestion.pastOverlap}
                  <Tooltip.Root>
                    <Tooltip.Trigger
                      class="inline-flex cursor-help rounded-xs text-destructive focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:row-start-1"
                      aria-label={t.pastOverlap()}
                      data-signal="past-overlap"
                    >
                      <CopyX class="size-4" aria-hidden="true" />
                    </Tooltip.Trigger>
                    <Tooltip.Content side="top" class="max-w-xs space-y-0.5">
                      <p class="font-medium">{t.pastOverlap()}</p>
                      <p class="text-background/80">{t.pastOverlapHint()}</p>
                    </Tooltip.Content>
                  </Tooltip.Root>
                {/if}
                <ArrowRight class="hidden size-4 text-muted-foreground sm:row-start-2 sm:block" aria-hidden="true" />
                {#if suggestion.differentActiveMemberships}
                  <Tooltip.Root>
                    <Tooltip.Trigger
                      class="inline-flex cursor-help rounded-xs text-sky-600 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:row-start-3 dark:text-sky-400"
                      aria-label={t.differentActiveMemberships()}
                      data-signal="different-active-memberships"
                    >
                      <Tags class="size-4" aria-hidden="true" />
                    </Tooltip.Trigger>
                    <Tooltip.Content side="bottom" class="max-w-xs space-y-0.5">
                      <p class="font-medium">{t.differentActiveMemberships()}</p>
                      <p class="text-background/80">{t.differentActiveMembershipsHint()}</p>
                    </Tooltip.Content>
                  </Tooltip.Root>
                {/if}
              </div>
              {@render account(primary, suggestion, "primary", $LL.admin.users.merge.primaryUser())}
              <div>
                <Button
                  variant="ghost"
                  size="sm"
                  class="text-muted-foreground hover:text-foreground"
                  aria-expanded={expanded.has(key)}
                  onclick={() => toggle(key)}
                  data-testid="merge-suggestion-years"
                >
                  <ChevronDown class={cn("size-4 transition-transform", expanded.has(key) && "rotate-180")} />
                  {t.showYears()}
                </Button>
              </div>
              <div class="flex shrink-0 items-center justify-end gap-1 sm:col-span-4 lg:col-span-1 lg:-ml-3">
                <Button
                  variant="ghost"
                  size="sm"
                  class="text-muted-foreground hover:text-foreground"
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
              {#if expanded.has(key)}
                <MembershipYearStrip
                  rowsOnly
                  class="mt-1 sm:col-span-4 sm:grid sm:grid-cols-subgrid"
                  primary={{ label: primary.email, members: history[primary.id] ?? [] }}
                  secondary={{ label: secondary.email, members: history[secondary.id] ?? [] }}
                />
              {/if}
            </div>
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
