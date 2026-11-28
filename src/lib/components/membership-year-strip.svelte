<script lang="ts">
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { cn, formatDate } from "#lib/utils.js";
  import type { MemberStatus } from "#lib/shared/enums.js";
  import {
    academicYearsCovered,
    findBlockingMergeConflicts,
    formatAcademicYear,
    type MembershipHistoryEntry,
  } from "#lib/shared/membership-years.js";
  import CircleCheck from "@lucide/svelte/icons/circle-check";
  import Clock from "@lucide/svelte/icons/clock";
  import CircleMinus from "@lucide/svelte/icons/circle-minus";
  import CircleX from "@lucide/svelte/icons/circle-x";
  import TriangleAlert from "@lucide/svelte/icons/triangle-alert";

  type Account = { label: string; members: MembershipHistoryEntry[] };

  /** Two accounts side by side by academic year, with the result of merging them. */
  const { primary, secondary, class: className }: { primary: Account; secondary: Account; class?: string } = $props();

  const conflictIds = $derived(
    new Set(
      findBlockingMergeConflicts(primary.members, secondary.members).flatMap((c) => [
        c.primary.memberId,
        c.secondary.memberId,
      ]),
    ),
  );

  const rows = $derived([
    { key: "primary", label: primary.label, members: primary.members, merged: false },
    { key: "secondary", label: secondary.label, members: secondary.members, merged: false },
    {
      key: "merged",
      label: $LL.admin.users.yearStrip.merged(),
      members: [...primary.members, ...secondary.members].toSorted((a, b) => +a.startTime - +b.startTime),
      merged: true,
    },
  ]);

  const years = $derived.by(() => {
    const covered = [...primary.members, ...secondary.members].flatMap((m) =>
      academicYearsCovered(m.startTime, m.endTime),
    );
    if (!covered.length) return [];
    const first = Math.min(...covered);
    return Array.from({ length: Math.max(...covered) - first + 1 }, (_, i) => first + i);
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

  let scroller = $state<HTMLDivElement>();

  // When the years don't fit, open on the conflict, or on the latest years if there is none.
  $effect(() => {
    if (!scroller || years.length === 0) return;
    const conflict = scroller.querySelector<HTMLElement>("td[data-conflict]");
    scroller.scrollLeft = conflict
      ? conflict.offsetLeft - (scroller.clientWidth - conflict.offsetWidth) / 2
      : scroller.scrollWidth;
  });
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
  {#if years.length === 0}
    <p class="text-sm text-muted-foreground">{$LL.admin.users.yearStrip.empty()}</p>
  {:else}
    <!-- Focusable so keyboard users can scroll to years off-screen (Safari won't focus a scroller otherwise) -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div
      bind:this={scroller}
      class="@container overflow-x-auto rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      role="region"
      aria-label={$LL.admin.users.yearStrip.caption()}
      tabindex="0"
    >
      <table class="w-full border-collapse text-left text-xs">
        <caption class="pb-1 text-left text-sm font-medium">
          <span class="sticky left-0">{$LL.admin.users.yearStrip.caption()}</span>
        </caption>
        <thead>
          <tr>
            {#each years as year (year)}
              <th
                scope="col"
                class="min-w-28 px-2 py-1.5 font-normal text-muted-foreground tabular-nums first:pl-0 last:pr-0"
              >
                {formatAcademicYear(year)}
              </th>
            {/each}
          </tr>
        </thead>
        {#each rows as row (row.key)}
          <tbody class={cn("border-t", row.merged && "border-t-foreground/40")}>
            <tr>
              <th scope="rowgroup" colspan={years.length} class="px-0 pt-2 font-normal">
                <span
                  class={cn(
                    "sticky left-0 inline-block max-w-[100cqw] truncate align-bottom",
                    row.merged ? "font-semibold" : "font-mono",
                  )}
                  title={row.label}
                >
                  {row.label}
                </span>
              </th>
            </tr>
            <tr data-row={row.key}>
              {#each years as year (year)}
                {@const entries = row.members.filter((m) =>
                  academicYearsCovered(m.startTime, m.endTime).includes(year),
                )}
                {@const blocking = row.merged ? entries.filter((m) => conflictIds.has(m.memberId)) : []}
                {@const rest = entries.filter((m) => !blocking.includes(m))}
                <td
                  class="px-2 pt-1 pb-2 align-top first:pl-0 last:pr-0"
                  data-year={year}
                  data-conflict={blocking.length > 0 || undefined}
                >
                  {#if blocking.length > 0}
                    <div class="mb-1.5 rounded-md bg-destructive/10 p-1 ring-1 ring-destructive/50 ring-inset">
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
          </tbody>
        {/each}
      </table>
    </div>
  {/if}
</div>
