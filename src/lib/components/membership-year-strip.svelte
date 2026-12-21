<script lang="ts">
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { cn, formatDate, formatDateTime } from "#lib/utils.js";
  import { Badge, type BadgeVariant } from "#lib/components/ui/badge/index.js";
  import LegalName from "#lib/components/legal-name.svelte";
  import type { MemberStatus } from "#lib/shared/enums.js";
  import {
    academicYearsCovered,
    findBlockingMergeConflicts,
    formatAcademicYear,
    type MembershipHistoryEntry,
  } from "#lib/shared/membership-years.js";
  import ArrowLeftRight from "@lucide/svelte/icons/arrow-left-right";
  import ArrowRight from "@lucide/svelte/icons/arrow-right";
  import CircleCheck from "@lucide/svelte/icons/circle-check";
  import Clock from "@lucide/svelte/icons/clock";
  import CircleMinus from "@lucide/svelte/icons/circle-minus";
  import CircleX from "@lucide/svelte/icons/circle-x";
  import Equal from "@lucide/svelte/icons/equal";
  import TriangleAlert from "@lucide/svelte/icons/triangle-alert";
  import UserX from "@lucide/svelte/icons/user-x";

  type AccountUser = {
    firstNames?: string | null;
    lastName?: string | null;
    preferredName?: string | null;
    lastActiveAt?: Date | null;
    role?: { label: string; variant: BadgeVariant };
  };

  type Account = {
    label: string;
    members: MembershipHistoryEntry[];
    user?: AccountUser;
  };

  /** Merge membership comparison by academic year: full 3-column table (Source → Target = Result) or 2-column period rows only. */
  const {
    primary,
    secondary,
    loading = false,
    rowsOnly = false,
    onclearsource,
    onswap,
    class: className,
  }: {
    primary: Account;
    secondary?: Account;
    loading?: boolean;
    rowsOnly?: boolean;
    onclearsource?: () => void;
    onswap?: () => void;
    class?: string;
  } = $props();

  function latestDate(a?: Date | null, b?: Date | null): Date | null {
    if (!a) return b ?? null;
    if (!b) return a;
    return a.getTime() >= b.getTime() ? a : b;
  }

  const secondaryMembers = $derived(secondary?.members ?? []);

  const conflictIds = $derived(
    new Set(
      findBlockingMergeConflicts(primary.members, secondaryMembers).flatMap((c) => [
        c.primary.memberId,
        c.secondary.memberId,
      ]),
    ),
  );

  const resultingUser = $derived<AccountUser | undefined>(
    secondary && (primary.user || secondary.user)
      ? {
          firstNames: primary.user?.firstNames || secondary.user?.firstNames,
          lastName: primary.user?.lastName || secondary.user?.lastName,
          preferredName: primary.user?.preferredName || secondary.user?.preferredName,
          lastActiveAt: latestDate(primary.user?.lastActiveAt, secondary.user?.lastActiveAt),
          role: primary.user?.role,
        }
      : undefined,
  );

  const sourceColumn = $derived({
    key: "secondary" as const,
    heading: $LL.admin.users.merge.secondaryUser(),
    headingClass: "text-destructive",
    cardClass: "border-destructive/20 bg-destructive/5",
    placeholderClass: "border-dashed border-destructive/30 bg-destructive/5",
    label: secondary?.label,
    user: secondary?.user,
    members: secondaryMembers,
    merged: false,
  });

  const targetColumn = $derived({
    key: "primary" as const,
    heading: $LL.admin.users.merge.primaryUser(),
    headingClass: "text-foreground",
    cardClass: "border-border bg-muted/40",
    placeholderClass: "border-dashed border-border bg-muted/40",
    label: primary.label,
    user: primary.user,
    members: primary.members,
    merged: false,
  });

  const resultColumn = $derived({
    key: "merged" as const,
    heading: $LL.admin.users.yearStrip.merged(),
    headingClass: "text-green-700 dark:text-green-400",
    cardClass: "border-green-600/25 bg-green-600/5 dark:border-green-500/25 dark:bg-green-500/10",
    placeholderClass: "border-dashed border-green-600/25 bg-green-600/5 dark:border-green-500/25 dark:bg-green-500/10",
    label: secondary ? primary.label : undefined,
    user: resultingUser,
    members: [...primary.members, ...secondaryMembers].toSorted((a, b) => +a.startTime - +b.startTime),
    merged: true,
  });

  /** Left-to-right order in the main merge UI: Source → Target = Result. */
  const mergeColumns = $derived([sourceColumn, targetColumn, resultColumn]);

  /** Left-to-right order in merge suggestions: Primary, Secondary. */
  const suggestionColumns = $derived([targetColumn, sourceColumn]);

  const years = $derived.by(() => {
    const covered = [...primary.members, ...secondaryMembers].flatMap((m) =>
      academicYearsCovered(m.startTime, m.endTime),
    );
    if (!covered.length) return [];
    const first = Math.min(...covered);
    const last = Math.max(...covered);
    return Array.from({ length: last - first + 1 }, (_, i) => last - i);
  });

  // The words carry the status; icon and colour only group them into held, pending and ended.
  const statusStyles: Record<MemberStatus, { icon: typeof CircleCheck; iconClass: string; text: string }> = {
    active: { icon: CircleCheck, iconClass: "text-green-700 dark:text-green-400", text: "font-medium" },
    awaiting_payment: { icon: Clock, iconClass: "text-amber-700 dark:text-amber-400", text: "" },
    awaiting_approval: { icon: Clock, iconClass: "text-amber-700 dark:text-amber-400", text: "" },
    resigned: { icon: CircleMinus, iconClass: "text-muted-foreground", text: "text-muted-foreground" },
    rejected: { icon: CircleX, iconClass: "text-muted-foreground", text: "text-muted-foreground" },
  };

  function statusLabel(status: MemberStatus): string {
    const t = $LL.admin.members.table;
    switch (status) {
      case "active":
        return t.active();
      case "awaiting_payment":
        return t.awaitingPayment();
      case "awaiting_approval":
        return t.awaitingApproval();
      case "resigned":
        return t.resigned();
      case "rejected":
        return t.rejected();
    }
  }
</script>

{#snippet membership(entry: MembershipHistoryEntry, conflict: boolean)}
  {@const style = statusStyles[entry.status]}
  {@const Icon = style.icon}
  <li
    class="grid grid-cols-[auto_1fr] gap-x-1.5"
    title={`${formatDate(entry.startTime, $locale)}–${formatDate(entry.endTime, $locale)}`}
    data-status={entry.status}
    data-conflict={conflict || undefined}
  >
    <Icon class={cn("mt-0.5 size-3.5", style.iconClass)} aria-hidden="true" />
    <span class={style.text}>{statusLabel(entry.status)}</span>
    <span class="col-start-2 text-muted-foreground">
      {$locale === "fi" ? entry.membershipTypeName.fi : entry.membershipTypeName.en}
    </span>
  </li>
{/snippet}

<div class={className} data-testid="membership-year-strip">
  {#if rowsOnly}
    <div role="region" aria-label={$LL.admin.users.yearStrip.caption()}>
      {#if loading}
        <p class="border-t border-border pt-2.5 text-sm text-muted-foreground">
          {$LL.admin.users.merge.checkingMemberships()}
        </p>
      {:else if years.length === 0}
        <p class="border-t border-border pt-2.5 text-sm text-muted-foreground">
          {$LL.admin.users.yearStrip.empty()}
        </p>
      {:else}
        <div class="divide-y divide-border border-t border-border text-xs">
          {#each years as year (year)}
            <div class="grid gap-2 py-2.5 last:pb-0 sm:grid-cols-[5rem_minmax(0,1fr)_minmax(0,1fr)]" data-year={year}>
              <p class="font-medium whitespace-nowrap text-muted-foreground tabular-nums">
                {formatAcademicYear(year)}
              </p>
              {#each suggestionColumns as col (col.key)}
                {@const entries = col.members.filter((m) =>
                  academicYearsCovered(m.startTime, m.endTime).includes(year),
                )}
                <div class="min-w-0" data-column={col.key}>
                  {#if entries.length > 0}
                    <ul class="space-y-1.5">
                      {#each entries as entry (entry.memberId)}
                        {@render membership(entry, false)}
                      {/each}
                    </ul>
                  {:else}
                    <span class="text-muted-foreground" aria-hidden="true">–</span>
                  {/if}
                </div>
              {/each}
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {:else}
    <div
      class="overflow-x-auto rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      role="region"
      aria-label={$LL.admin.users.yearStrip.caption()}
    >
      <table class="w-full min-w-[660px] table-fixed border-separate border-spacing-0 text-left text-xs">
        <caption class="sr-only">{$LL.admin.users.yearStrip.caption()}</caption>
        <colgroup>
          <col class="w-20" />
          <col />
          <col class="w-8" />
          <col />
          <col class="w-8" />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th scope="col" class="pr-2 pb-1.5 align-bottom font-normal text-muted-foreground">
              <span class="sr-only">{$LL.admin.users.yearStrip.caption()}</span>
            </th>
            {#each mergeColumns as col, i (col.key)}
              {#if i > 0}
                <td aria-hidden="true"></td>
              {/if}
              <th scope="col" class="pb-1.5 align-bottom font-normal">
                <p class={cn("text-xs font-medium", col.headingClass)}>{col.heading}</p>
              </th>
            {/each}
          </tr>
          <tr>
            <td aria-hidden="true"></td>
            {#each mergeColumns as col, i (col.key)}
              {#if i === 1}
                <td aria-hidden="true" class="pb-3 text-center align-middle">
                  <ArrowRight class="mx-auto size-4 text-muted-foreground" />
                </td>
              {:else if i === 2}
                <td aria-hidden="true" class="pb-3 text-center align-middle">
                  <Equal class="mx-auto size-4 text-muted-foreground" />
                </td>
              {/if}
              <th scope="col" class="h-px pb-3 align-top font-normal">
                {#if col.label}
                  <div
                    class={cn("flex h-full flex-col justify-start space-y-0.5 rounded-md border p-2.5", col.cardClass)}
                  >
                    <div class="flex items-center gap-1.5">
                      <p class="min-w-0 truncate font-mono text-xs text-foreground" title={col.label}>{col.label}</p>
                      {#if col.user?.role}
                        <Badge variant={col.user.role.variant} class="px-1.5 py-0 text-[10px] leading-4">
                          {col.user.role.label}
                        </Badge>
                      {/if}
                      {#if col.key === "secondary" && onclearsource}
                        <button
                          type="button"
                          onclick={onclearsource}
                          class="ml-auto shrink-0 cursor-pointer rounded-sm p-1 text-destructive transition-colors hover:bg-destructive/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:hover:bg-destructive/25"
                          title={$LL.admin.users.merge.clearSource()}
                          aria-label={$LL.admin.users.merge.clearSource()}
                          data-testid="merge-clear-source"
                        >
                          <UserX class="size-4" />
                        </button>
                      {:else if col.key === "primary" && secondary && onswap}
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
                    {#if col.user?.firstNames || col.user?.lastName}
                      <p class="truncate text-xs text-muted-foreground">
                        <LegalName user={col.user} />
                      </p>
                    {/if}
                    {#if col.user && "lastActiveAt" in col.user}
                      <p class="truncate text-xs text-muted-foreground">
                        {$LL.admin.users.table.lastActive()}:
                        {col.user.lastActiveAt
                          ? formatDateTime(col.user.lastActiveAt, $locale)
                          : $LL.admin.users.table.never()}
                      </p>
                    {/if}
                  </div>
                {:else}
                  <div
                    class={cn(
                      "flex h-full min-h-[70px] items-center justify-center rounded-md border p-2.5 text-center text-xs text-muted-foreground",
                      col.placeholderClass,
                    )}
                  >
                    {col.key === "secondary" ? $LL.admin.users.merge.selectSourcePrompt() : "–"}
                  </div>
                {/if}
              </th>
            {/each}
          </tr>
        </thead>
        {#if secondary}
          <tbody>
            {#if loading}
              <tr>
                <td colspan="6" class="border-t border-border py-3 text-sm text-muted-foreground">
                  {$LL.admin.users.merge.checkingMemberships()}
                </td>
              </tr>
            {:else if years.length === 0}
              <tr>
                <td colspan="6" class="border-t border-border py-3 text-sm text-muted-foreground">
                  {$LL.admin.users.yearStrip.empty()}
                </td>
              </tr>
            {:else}
              {#each years as year (year)}
                <tr data-year={year}>
                  <th
                    scope="row"
                    class="border-t border-border py-2.5 pr-2 align-top text-xs font-medium whitespace-nowrap text-muted-foreground tabular-nums"
                  >
                    {formatAcademicYear(year)}
                  </th>
                  {#each mergeColumns as col, i (col.key)}
                    {#if i > 0}
                      <td aria-hidden="true" class="border-t border-border"></td>
                    {/if}
                    {@const entries = col.members.filter((m) =>
                      academicYearsCovered(m.startTime, m.endTime).includes(year),
                    )}
                    {@const blocking = col.merged ? entries.filter((m) => conflictIds.has(m.memberId)) : []}
                    {@const rest = entries.filter((m) => !blocking.includes(m))}
                    <td
                      class="border-t border-border py-2.5 align-top"
                      data-column={col.key}
                      data-conflict={blocking.length > 0 || undefined}
                    >
                      {#if blocking.length > 0}
                        <div class="mb-1.5 rounded-md bg-destructive/10 p-1.5 ring-1 ring-destructive/50 ring-inset">
                          <p class="mb-1 flex gap-1.5 font-semibold text-destructive">
                            <TriangleAlert class="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                            {$LL.admin.users.yearStrip.blocksMerge()}
                          </p>
                          <ul class="space-y-1.5">
                            {#each blocking as entry (entry.memberId)}
                              {@render membership(entry, true)}
                            {/each}
                          </ul>
                        </div>
                      {/if}
                      {#if rest.length > 0}
                        <ul class="space-y-1.5">
                          {#each rest as entry (entry.memberId)}
                            {@render membership(entry, false)}
                          {/each}
                        </ul>
                      {:else if blocking.length === 0}
                        <span class="text-muted-foreground" aria-hidden="true">–</span>
                      {/if}
                    </td>
                  {/each}
                </tr>
              {/each}
            {/if}
          </tbody>
        {/if}
      </table>
    </div>
  {/if}
</div>
