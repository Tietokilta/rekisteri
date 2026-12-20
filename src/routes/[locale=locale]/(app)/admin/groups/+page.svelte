<script lang="ts">
  import type { PageProps } from "./$types";
  import { refreshAll } from "$app/navigation";
  import { LL } from "#lib/i18n/i18n-svelte.js";
  import * as Empty from "#lib/components/ui/empty/index.js";
  import * as Table from "#lib/components/ui/table/index.js";
  import * as Dialog from "#lib/components/ui/alert-dialog/index.js";
  import Archive from "@lucide/svelte/icons/archive";
  import ArchiveRestore from "@lucide/svelte/icons/archive-restore";
  import Users from "@lucide/svelte/icons/users";
  import AdminPageHeader from "#lib/components/admin-page-header.svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import GroupEditor from "./group-editor.svelte";
  import GroupMembersModal from "./group-members-modal.svelte";
  import { archive } from "./data.remote";

  const { data }: PageProps = $props();
  const t = $derived($LL.admin.groups);
  type Group = PageProps["data"]["groups"][number];

  let showArchived = $state(false);
  const activeGroups = $derived(data.groups.filter((g) => !g.archivedAt));
  const archivedGroups = $derived(data.groups.filter((g) => !!g.archivedAt));
  const showingArchived = $derived(showArchived && archivedGroups.length > 0);
  const visibleGroups = $derived(showingArchived ? archivedGroups : activeGroups);

  let membersModal = $state<{ groupId: string; initialTab: "remove" | "add" } | null>(null);
  const managingGroup = $derived(
    membersModal ? (data.groups.find((g) => g.id === membersModal?.groupId) ?? null) : null,
  );

  let archiving = $state<Group | null>(null);
  let failed = $state(false);
  const pending = $derived(!!archive.pending);

  function openArchive(group: Group) {
    if (pending) return;
    archiving = group;
    failed = false;
  }

  async function toggleArchive() {
    if (!archiving) return;
    try {
      await archive({ id: archiving.id, archived: !archiving.archivedAt });
      archiving = null;
      await refreshAll();
      if (!archivedGroups.length) showArchived = false;
    } catch {
      failed = true;
    }
  }
</script>

{#snippet newGroup()}
  <GroupEditor
    oncreated={(id) => {
      showArchived = false;
      membersModal = { groupId: id, initialTab: "add" };
    }}
  />
{/snippet}

<main class="container mx-auto max-w-[1400px] px-4 py-6">
  <AdminPageHeader title={$LL.nav.admin.groups()} description={t.intro()}>
    {#snippet actions()}
      {#if archivedGroups.length}
        <Button
          variant="outline"
          aria-pressed={showingArchived}
          class={showingArchived
            ? "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary"
            : undefined}
          onclick={() => (showArchived = !showingArchived)}
        >
          <Archive />
          {`${t.archived()} (${archivedGroups.length})`}
        </Button>
      {/if}
      {#if data.canWrite && (activeGroups.length || showingArchived)}
        {@render newGroup()}
      {/if}
    {/snippet}
  </AdminPageHeader>

  {#if !visibleGroups.length}
    <Empty.Root class="border">
      <Empty.Header>
        <Empty.Media variant="icon"><Users /></Empty.Media>
        <Empty.Title>{t.empty()}</Empty.Title>
      </Empty.Header>
      {#if data.canWrite}
        <Empty.Content>{@render newGroup()}</Empty.Content>
      {/if}
    </Empty.Root>
  {:else}
    <div class="rounded-md border">
      <Table.Root stickyHeader>
        <Table.Header>
          <Table.Row>
            <Table.Head>{t.table.name()}</Table.Head>
            <Table.Head>{t.table.slug()}</Table.Head>
            <Table.Head>{t.table.members()}</Table.Head>
            <Table.Head class="w-full">{t.table.description()}</Table.Head>
            <Table.Head class="text-right">{t.table.actions()}</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each visibleGroups as group (group.id)}
            <Table.Row>
              <Table.Cell class="font-medium">
                <div class="flex items-center gap-2">
                  <span>{group.displayName}</span>
                  {#if group.archivedAt}
                    <Badge variant="secondary">{t.archived()}</Badge>
                  {/if}
                </div>
              </Table.Cell>
              <Table.Cell class="font-mono text-xs">{group.slug}</Table.Cell>
              <Table.Cell class="tabular-nums">{group.memberCount}</Table.Cell>
              <Table.Cell
                class="w-full max-w-0 min-w-48 truncate text-muted-foreground"
                title={group.description ?? undefined}
              >
                {group.description || "—"}
              </Table.Cell>
              <Table.Cell class="text-right">
                <div class="flex items-center justify-end gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    title={t.members()}
                    aria-label={t.members()}
                    onclick={() => (membersModal = { groupId: group.id, initialTab: "remove" })}
                  >
                    <Users class="size-4" />
                  </Button>
                  {#if data.canWrite}
                    <GroupEditor {group} iconOnly />
                    {const archiveLabel = $derived(group.archivedAt ? t.restore() : t.archive())}
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={pending}
                      title={archiveLabel}
                      aria-label={archiveLabel}
                      onclick={() => openArchive(group)}
                    >
                      {#if group.archivedAt}
                        <ArchiveRestore class="size-4" />
                      {:else}
                        <Archive class="size-4" />
                      {/if}
                    </Button>
                  {/if}
                </div>
              </Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
    </div>
  {/if}
</main>

{#if managingGroup && membersModal}
  {#key managingGroup.id}
    <GroupMembersModal
      group={managingGroup}
      canWrite={data.canWrite}
      initialTab={membersModal.initialTab}
      oninspect={(groupId) => (membersModal = { groupId, initialTab: "remove" })}
      onclose={() => (membersModal = null)}
    />
  {/key}
{/if}

<Dialog.Root
  open={!!archiving}
  onOpenChange={(open) => {
    if (!open) archiving = null;
  }}
>
  {#if archiving}
    {const archiveLabel = $derived(archiving.archivedAt ? t.restore() : t.archive())}
    <Dialog.Content class="max-h-[90dvh] overflow-y-auto">
      <Dialog.Header>
        <Dialog.Title>{archiveLabel}</Dialog.Title>
        <Dialog.Description class="wrap-anywhere">
          {archiving.displayName} ({archiving.slug})
          {archiving.archivedAt ? t.restoreHint() : t.archiveHint()}
          {#if archiving.signInApps.length}
            {t.signInApps({ apps: archiving.signInApps.join(", ") })}
          {/if}
        </Dialog.Description>
      </Dialog.Header>
      {#if failed}
        <p class="text-destructive" role="alert">{$LL.error.updateFailed()}</p>
      {/if}
      <Dialog.Footer>
        <Dialog.Cancel disabled={pending}>{$LL.common.cancel()}</Dialog.Cancel>
        <Button disabled={pending || failed} onclick={toggleArchive}>
          {archiveLabel}
        </Button>
      </Dialog.Footer>
    </Dialog.Content>
  {/if}
</Dialog.Root>
