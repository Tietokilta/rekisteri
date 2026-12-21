<script lang="ts">
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { cn, formatDateTime } from "#lib/utils.js";
  import { Badge, type BadgeVariant } from "#lib/components/ui/badge/index.js";
  import HighlightedEmail from "#lib/components/highlighted-email.svelte";
  import LegalName from "#lib/components/legal-name.svelte";
  import ArrowLeftRight from "@lucide/svelte/icons/arrow-left-right";
  import X from "@lucide/svelte/icons/x";

  type AccountUser = {
    firstNames?: string | null;
    lastName?: string | null;
    preferredName?: string | null;
    lastActiveAt?: Date | null;
    role?: { label: string; variant: BadgeVariant };
  };

  type MatchHighlight = {
    sameName?: boolean;
    sharedAddresses?: string[];
    sharedLocalParts?: string[];
  };

  const {
    label,
    user,
    cardClass,
    placeholderClass,
    placeholderText,
    highlight,
    onclear,
    onswap,
  }: {
    label?: string;
    user?: AccountUser;
    cardClass: string;
    placeholderClass: string;
    placeholderText: string;
    highlight?: MatchHighlight;
    onclear?: () => void;
    onswap?: () => void;
  } = $props();

  const extraShared = $derived(
    label && highlight?.sharedAddresses
      ? highlight.sharedAddresses.filter((addr) => addr !== label.trim().toLowerCase())
      : [],
  );
</script>

{#if label}
  <div class={cn("flex h-full flex-col justify-start space-y-0.5 rounded-md border p-2.5", cardClass)}>
    <div class="flex items-center gap-1.5">
      <p class="min-w-0 truncate font-mono text-xs text-foreground" title={label}>
        {#if highlight}
          <HighlightedEmail
            email={label}
            sharedAddresses={highlight.sharedAddresses}
            sharedLocalParts={highlight.sharedLocalParts}
          />
        {:else}
          {label}
        {/if}
      </p>
      {#if user?.role}
        <Badge variant={user.role.variant} class="px-1.5 py-0 text-[10px] leading-4">
          {user.role.label}
        </Badge>
      {/if}
      {#if onclear}
        <button
          type="button"
          onclick={onclear}
          class="ml-auto shrink-0 cursor-pointer rounded-sm p-1 text-amber-600 transition-colors hover:bg-amber-500/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:text-amber-400 dark:hover:bg-amber-500/20"
          title={$LL.admin.users.merge.clearSource()}
          aria-label={$LL.admin.users.merge.clearSource()}
          data-testid="merge-clear-source"
        >
          <X class="size-4" />
        </button>
      {:else if onswap}
        <button
          type="button"
          onclick={onswap}
          class="ml-auto shrink-0 cursor-pointer rounded-sm p-1 text-foreground/80 transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:hover:bg-foreground/15"
          title={$LL.admin.users.merge.swapAccounts()}
          aria-label={$LL.admin.users.merge.swapAccounts()}
          data-testid="merge-swap-accounts"
        >
          <ArrowLeftRight class="size-4" />
        </button>
      {/if}
    </div>
    {#if extraShared.length > 0}
      <p class="truncate font-mono text-xs text-muted-foreground">
        {#each extraShared as address, idx (address)}
          {#if idx > 0},
          {/if}<mark
            class="bg-transparent font-medium text-amber-600 dark:text-amber-400"
            data-highlight="shared-address"
          >
            {address}
          </mark>
        {/each}
      </p>
    {/if}
    {#if user?.firstNames || user?.lastName}
      <p class="truncate text-xs text-muted-foreground">
        {#if highlight?.sameName}
          <mark class="bg-transparent font-medium text-amber-600 dark:text-amber-400" data-highlight="same-name">
            <LegalName {user} />
          </mark>
        {:else}
          <LegalName {user} />
        {/if}
      </p>
    {/if}
    {#if user && "lastActiveAt" in user}
      <p class="truncate text-xs text-muted-foreground">
        {$LL.admin.users.table.lastActive()}:
        {user.lastActiveAt ? formatDateTime(user.lastActiveAt, $locale) : $LL.admin.users.table.never()}
      </p>
    {/if}
  </div>
{:else}
  <div
    class={cn(
      "flex h-full min-h-[70px] items-center justify-center rounded-md border p-2.5 text-center text-xs text-muted-foreground",
      placeholderClass,
    )}
  >
    {placeholderText}
  </div>
{/if}
