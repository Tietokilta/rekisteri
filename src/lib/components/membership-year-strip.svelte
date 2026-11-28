<script lang="ts">
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { cn, formatDate } from "#lib/utils.js";
  import type { MemberStatus } from "#lib/shared/enums.js";
  import {
    academicYearOf,
    academicYearsCovered,
    findBlockingMergeConflicts,
    formatAcademicYear,
    type MembershipHistoryEntry,
  } from "#lib/shared/membership-years.js";
  import CircleCheck from "@lucide/svelte/icons/circle-check";
  import Banknote from "@lucide/svelte/icons/banknote";
  import Hourglass from "@lucide/svelte/icons/hourglass";
  import CircleMinus from "@lucide/svelte/icons/circle-minus";
  import CircleX from "@lucide/svelte/icons/circle-x";
  import AlertCircle from "@lucide/svelte/icons/alert-circle";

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

  const currentYear = academicYearOf(new Date());

  const statusStyles: Record<MemberStatus, { icon: typeof CircleCheck; class: string }> = {
    active: {
      icon: CircleCheck,
      class: "border-green-600/30 bg-green-500/15 text-green-900 dark:text-green-200",
    },
    awaiting_payment: {
      icon: Banknote,
      class: "border-dashed border-amber-600/50 bg-amber-500/15 text-amber-900 dark:text-amber-200",
    },
    awaiting_approval: {
      icon: Hourglass,
      class: "border-dashed border-amber-600/50 bg-amber-500/15 text-amber-900 dark:text-amber-200",
    },
    resigned: { icon: CircleMinus, class: "border-border bg-muted text-muted-foreground" },
    rejected: { icon: CircleX, class: "border-border bg-muted text-muted-foreground line-through" },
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

  const usedStatuses = $derived(
    (Object.keys(statusStyles) as MemberStatus[]).filter((s) =>
      [...primary.members, ...secondary.members].some((m) => m.status === s),
    ),
  );
</script>

<div class={cn("space-y-2", className)} data-testid="membership-year-strip">
  {#if years.length === 0}
    <p class="text-sm text-muted-foreground">{$LL.admin.users.yearStrip.empty()}</p>
  {:else}
    <div class="overflow-x-auto rounded-md border">
      <table class="w-full border-collapse text-xs">
        <caption class="sr-only">{$LL.admin.users.yearStrip.caption()}</caption>
        <thead>
          <tr class="border-b bg-muted/50">
            <th scope="col" class="sticky left-0 z-10 bg-muted px-2 py-1.5 text-left font-medium">
              {$LL.admin.users.yearStrip.account()}
            </th>
            {#each years as year (year)}
              <th
                scope="col"
                class={cn(
                  "min-w-24 px-1.5 py-1.5 text-left font-medium whitespace-nowrap tabular-nums",
                  year === currentYear ? "text-foreground" : "text-muted-foreground",
                )}
                aria-current={year === currentYear ? "date" : undefined}
              >
                {formatAcademicYear(year)}
              </th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each rows as row (row.key)}
            <tr class={cn("border-b last:border-b-0", row.merged && "border-t-2 bg-muted/30")} data-row={row.key}>
              <th
                scope="row"
                class={cn(
                  "sticky left-0 z-10 max-w-36 truncate px-2 py-1.5 text-left font-normal",
                  row.merged ? "bg-muted font-semibold" : "bg-card font-mono",
                )}
                title={row.label}
              >
                {row.label}
              </th>
              {#each years as year (year)}
                {@const entries = row.members.filter((m) =>
                  academicYearsCovered(m.startTime, m.endTime).includes(year),
                )}
                {@const blocked = row.merged && entries.some((m) => conflictIds.has(m.memberId))}
                <td
                  class={cn("px-1 py-1 align-top", blocked && "bg-destructive/10")}
                  data-year={year}
                  data-conflict={blocked || undefined}
                >
                  <ul class="flex flex-col gap-0.5">
                    {#each entries as entry (entry.memberId)}
                      {@const style = statusStyles[entry.status]}
                      {@const Icon = style.icon}
                      {@const conflict = row.merged && conflictIds.has(entry.memberId)}
                      {@const name = $locale === "fi" ? entry.membershipTypeName.fi : entry.membershipTypeName.en}
                      <li
                        class={cn(
                          "flex items-center gap-1 rounded border px-1 py-0.5",
                          style.class,
                          conflict && "border-solid border-destructive text-destructive ring-1 ring-destructive",
                        )}
                        title={`${name} · ${statusLabel(entry.status)} · ${formatDate(entry.startTime, $locale)}–${formatDate(entry.endTime, $locale)}${conflict ? ` · ${$LL.admin.users.yearStrip.blocksMerge()}` : ""}`}
                        data-status={entry.status}
                        data-conflict={conflict || undefined}
                      >
                        {#if conflict}
                          <AlertCircle class="size-3 shrink-0" aria-hidden="true" />
                        {:else}
                          <Icon class="size-3 shrink-0" aria-hidden="true" />
                        {/if}
                        <span class="truncate">{name}</span>
                        <span class="sr-only">
                          {statusLabel(entry.status)}{conflict ? `, ${$LL.admin.users.yearStrip.blocksMerge()}` : ""}
                        </span>
                      </li>
                    {/each}
                  </ul>
                </td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <ul class="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground" aria-hidden="true">
      {#each usedStatuses as status (status)}
        {@const Icon = statusStyles[status].icon}
        <li class="flex items-center gap-1"><Icon class="size-3" />{statusLabel(status)}</li>
      {/each}
      {#if conflictIds.size > 0}
        <li class="flex items-center gap-1 text-destructive">
          <AlertCircle class="size-3" />{$LL.admin.users.yearStrip.blocksMerge()}
        </li>
      {/if}
    </ul>
  {/if}
</div>
