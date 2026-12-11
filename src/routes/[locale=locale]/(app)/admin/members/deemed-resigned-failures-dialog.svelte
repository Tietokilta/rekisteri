<script lang="ts">
  import * as AlertDialog from "#lib/components/ui/alert-dialog/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import Check from "@lucide/svelte/icons/check";
  import Copy from "@lucide/svelte/icons/copy";
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import type { LocalizedString } from "#lib/server/db/schema.js";

  type FailedMembership = {
    name: LocalizedString;
    startDate: Date;
    endDate: Date;
  };

  type FailedNotice = {
    memberId: string;
    memberName: string;
    email: string | null;
    reason: "no_email" | "send_failed";
    memberships: FailedMembership[];
  };

  export type DeemedResignedFailuresState = {
    processedCount: number;
    sentCount: number;
    failed: FailedNotice[];
  };

  let {
    result = $bindable<DeemedResignedFailuresState | null>(null),
  }: {
    result: DeemedResignedFailuresState | null;
  } = $props();

  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  function formatFailureReason(reason: FailedNotice["reason"]): string {
    return reason === "no_email"
      ? $LL.admin.members.table.deemResignedNoticeReasonNoEmail()
      : $LL.admin.members.table.deemResignedNoticeReasonFailed();
  }

  function formatMemberships(memberships: FailedMembership[]): string {
    const formatter = new Intl.DateTimeFormat(`${$locale}-FI`, {
      dateStyle: "long",
      timeZone: "UTC",
    });
    return memberships
      .map(
        (m) =>
          `${m.name[$locale] || m.name.fi} (${formatter.format(new Date(m.startDate))} – ${formatter.format(new Date(m.endDate))})`,
      )
      .join(", ");
  }

  async function copyFailedList() {
    if (!result) return;
    const lines = result.failed.map((item) => {
      const contact = item.email ? `${item.memberName} <${item.email}>` : item.memberName;
      const memberships = formatMemberships(item.memberships);
      return memberships
        ? `${contact} — ${memberships} — ${formatFailureReason(item.reason)}`
        : `${contact} — ${formatFailureReason(item.reason)}`;
    });
    await navigator.clipboard.writeText(lines.join("\n"));
    copied = true;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      copied = false;
    }, 2000);
  }
</script>

<AlertDialog.Root
  open={result !== null}
  onOpenChange={(open) => {
    if (!open) {
      clearTimeout(copyTimer);
      copied = false;
      result = null;
    }
  }}
>
  <AlertDialog.Content>
    {#if result}
      <AlertDialog.Header>
        <AlertDialog.Title data-testid="deemed-resigned-failures-title">
          {$LL.admin.members.table.deemResignedNoticesFailedTitle()}
        </AlertDialog.Title>
        <AlertDialog.Description>
          {$LL.admin.members.table.deemResignedNoticesFailedDescription({
            processedCount: result.processedCount,
            sentCount: result.sentCount,
            failedCount: result.failed.length,
          })}
        </AlertDialog.Description>
      </AlertDialog.Header>

      <ul class="max-h-60 space-y-2 overflow-y-auto text-sm" data-testid="deemed-resigned-failures-list">
        {#each result.failed as item (item.memberId)}
          <li
            class="flex items-start justify-between gap-3 rounded-md border p-2.5"
            data-testid="deemed-resigned-failure-item"
          >
            <div class="min-w-0 space-y-0.5">
              <div class="truncate font-medium">{item.memberName}</div>
              {#if item.email}
                <div class="truncate text-xs text-muted-foreground">{item.email}</div>
              {/if}
              {#if item.memberships.length > 0}
                <div class="text-xs text-muted-foreground">{formatMemberships(item.memberships)}</div>
              {/if}
            </div>
            <Badge variant={item.reason === "no_email" ? "secondary" : "destructive"} class="shrink-0">
              {formatFailureReason(item.reason)}
            </Badge>
          </li>
        {/each}
      </ul>

      <AlertDialog.Footer>
        <Button variant="outline" onclick={copyFailedList} data-testid="deemed-resigned-failures-copy">
          {#if copied}
            <Check class="mr-2 size-4" />
            {$LL.admin.members.table.deemResignedNoticesCopied()}
          {:else}
            <Copy class="mr-2 size-4" />
            {$LL.admin.members.table.deemResignedNoticesCopyList()}
          {/if}
        </Button>
        <AlertDialog.Action onclick={() => (result = null)} data-testid="deemed-resigned-failures-close">
          {$LL.admin.members.table.close()}
        </AlertDialog.Action>
      </AlertDialog.Footer>
    {/if}
  </AlertDialog.Content>
</AlertDialog.Root>
