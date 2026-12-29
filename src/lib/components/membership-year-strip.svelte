<script lang="ts">
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { cn, formatDate } from "#lib/utils.js";
  import type { BadgeVariant } from "#lib/components/ui/badge/index.js";
  import MergeAccountBox from "#lib/components/merge-account-box.svelte";
  import type { MemberStatus } from "#lib/shared/enums.js";
  import {
    academicYearsCovered,
    findBlockingMergeConflicts,
    formatAcademicYear,
    type MembershipHistoryEntry,
  } from "#lib/shared/membership-years.js";
  import ArrowRight from "@lucide/svelte/icons/arrow-right";
  import CircleCheck from "@lucide/svelte/icons/circle-check";
  import Clock from "@lucide/svelte/icons/clock";
  import CircleMinus from "@lucide/svelte/icons/circle-minus";
  import CircleX from "@lucide/svelte/icons/circle-x";
  import Equal from "@lucide/svelte/icons/equal";
  import TriangleAlert from "@lucide/svelte/icons/triangle-alert";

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

  type MatchHighlight = {
    sameName?: boolean;
    sharedAddresses?: string[];
    sharedLocalParts?: string[];
  };

  /** Merge membership comparison by academic year: full 3-column table (Source → Target = Result) or 2-column period rows only. */
  const {
    primary,
    secondary,
    highlight,
    loading = false,
    rowsOnly = false,
    onclearsource,
    onswap,
    class: className,
  }: {
    primary: Account;
    secondary?: Account;
    highlight?: MatchHighlight;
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
    headingClass: "text-amber-600 dark:text-amber-400",
    cardClass: "border-amber-500/35 bg-amber-500/10 dark:border-amber-500/25 dark:bg-amber-500/10",
    placeholderClass: "border-dashed border-amber-500/40 bg-amber-500/8 dark:border-amber-500/30 dark:bg-amber-500/10",
    label: secondary?.label,
    user: secondary?.user,
    members: secondaryMembers,
    merged: false,
  });

  const targetColumn = $derived({
    key: "primary" as const,
    heading: $LL.admin.users.merge.primaryUser(),
    headingClass: "text-foreground",
    cardClass: "border-border bg-muted/70 dark:bg-muted/40",
    placeholderClass: "border-dashed border-border bg-muted/70 dark:bg-muted/40",
    label: primary.label,
    user: primary.user,
    members: primary.members,
    merged: false,
  });

  const resultColumn = $derived({
    key: "merged" as const,
    heading: $LL.admin.users.yearStrip.merged(),
    headingClass: "text-green-600 dark:text-green-400",
    cardClass: "border-green-500/35 bg-green-500/10 dark:border-green-500/25 dark:bg-green-500/10",
    placeholderClass: "border-dashed border-green-500/40 bg-green-500/8 dark:border-green-500/25 dark:bg-green-500/10",
    label: secondary ? primary.label : undefined,
    user: resultingUser,
    members: [...primary.members, ...secondaryMembers].toSorted((a, b) => +a.startTime - +b.startTime),
    merged: true,
  });

  /** Left-to-right order in the main merge UI: Source → Target = Result. */
  const mergeColumns = $derived([sourceColumn, targetColumn, resultColumn]);

  /** Left-to-right order in merge suggestions: Source, Target (matching the merge wizard). */
  const suggestionColumns = $derived([sourceColumn, targetColumn]);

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
    active: { icon: CircleCheck, iconClass: "text-green-600 dark:text-green-400", text: "font-medium" },
    awaiting_payment: { icon: Clock, iconClass: "text-amber-600 dark:text-amber-400", text: "" },
    awaiting_approval: { icon: Clock, iconClass: "text-amber-600 dark:text-amber-400", text: "" },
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
  {const style = $derived(statusStyles[entry.status])}
  {const Icon = $derived(style.icon)}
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
    <div class="contents" role="region" aria-label={$LL.admin.users.yearStrip.caption()}>
      {#if loading}
        <p class="border-t border-border pt-2.5 text-sm text-muted-foreground sm:col-span-4">
          {$LL.admin.users.merge.checkingMemberships()}
        </p>
      {:else if years.length === 0}
        <p class="border-t border-border pt-2.5 text-sm text-muted-foreground sm:col-span-4">
          {$LL.admin.users.yearStrip.empty()}
        </p>
      {:else}
        {#each years as year (year)}
          <div
            class="grid items-start gap-y-2 border-t border-border py-2.5 text-xs last:pb-0 sm:col-span-4 sm:grid-cols-subgrid"
            data-year={year}
          >
            {#each suggestionColumns as col, i (col.key)}
              {#if i > 0}
                <div class="hidden sm:block" aria-hidden="true"></div>
              {/if}
              {const entries = $derived(
                col.members.filter((m) => academicYearsCovered(m.startTime, m.endTime).includes(year)),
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
            <p class="font-medium whitespace-nowrap text-muted-foreground tabular-nums sm:pl-2.5">
              {formatAcademicYear(year)}
            </p>
          </div>
        {/each}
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
                <MergeAccountBox
                  label={col.label}
                  user={col.user}
                  cardClass={col.cardClass}
                  placeholderClass={col.placeholderClass}
                  placeholderText={col.key === "secondary" ? $LL.admin.users.merge.selectSourcePrompt() : "–"}
                  highlight={col.merged ? undefined : highlight}
                  onclear={col.key === "secondary" ? onclearsource : undefined}
                  onswap={col.key === "primary" && secondary ? onswap : undefined}
                />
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
                    {const entries = $derived(
                      col.members.filter((m) => academicYearsCovered(m.startTime, m.endTime).includes(year)),
                    )}
                    {const blocking = $derived(col.merged ? entries.filter((m) => conflictIds.has(m.memberId)) : [])}
                    {const rest = $derived(entries.filter((m) => !blocking.includes(m)))}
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
