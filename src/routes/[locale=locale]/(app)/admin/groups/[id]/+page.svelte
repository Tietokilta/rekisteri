<script lang="ts">
  import type { PageProps } from "./$types";
  import { refreshAll } from "$app/navigation";
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { route } from "#lib/ROUTES.js";
  import { formatDisplayName } from "#lib/utils.js";
  import * as Empty from "#lib/components/ui/empty/index.js";
  import Users from "@lucide/svelte/icons/users";
  import AdminPageHeader from "#lib/components/admin-page-header.svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Table from "#lib/components/ui/table/index.js";
  import * as Dialog from "#lib/components/ui/alert-dialog/index.js";
  import GroupEditor from "../group-editor.svelte";
  import AddUsers from "../add-users.svelte";
  import IncludeGroup from "./include-group.svelte";
  import { archive, removeMember } from "../data.remote";

  const { data }: PageProps = $props();
  const group = $derived(data.group);
  const t = $derived($LL.admin.groups);
  const archiveLabel = $derived(group.archivedAt ? t.restore() : t.archive());
  type Member = PageProps["data"]["members"][number];
  const canAdd = $derived(data.canWrite && !group.archivedAt);
  let adding = $state(false);
  let open = $state(false);
  let member = $state<Member>();
  let linking = $state(false);
  let unlinking = $state<PageProps["data"]["children"][number]>();
  let failed = $state(false);
  const pending = $derived(!!(archive.pending || removeMember.pending));

  function show(person?: Member) {
    if (pending) return;
    member = person;
    failed = false;
    open = true;
  }

  async function change() {
    try {
      if (member) {
        if (!member.assignmentId) return;
        await removeMember({ groupId: group.id, assignmentId: member.assignmentId });
      } else await archive({ id: group.id, archived: !group.archivedAt });
      open = false;
      await refreshAll();
    } catch {
      failed = true;
    }
  }
</script>

{#snippet addUser()}
  <Button onclick={() => (adding = true)}>{t.add()}</Button>
{/snippet}

{#snippet includeButton()}
  <Button variant="outline" onclick={() => (linking = true)}>{t.include()}</Button>
{/snippet}

{#snippet groupLink(source: { id: string; name: string; slug?: string; archivedAt?: Date | null })}
  <a
    class="wrap-anywhere underline underline-offset-2"
    href={route("/[locale=locale]/admin/groups/[id]", { locale: $locale, id: source.id })}
  >
    {source.name}
  </a>
  {#if source.slug}<span class="wrap-anywhere text-muted-foreground"> {source.slug}</span>{/if}
  {#if source.archivedAt}<Badge variant="secondary">{t.archived()}</Badge>{/if}
{/snippet}

<main class="container mx-auto max-w-[1400px] px-4 py-6">
  <a
    class="mb-3 inline-block text-sm text-muted-foreground hover:underline"
    href={route("/[locale=locale]/admin/groups", { locale: $locale })}
  >
    ← {$LL.nav.admin.groups()}
  </a>
  <AdminPageHeader title={group.displayName} description={group.slug}>
    {#snippet actions()}
      {#if data.canWrite}
        <GroupEditor {group} />
        <Button variant="outline" onclick={() => show()}>{archiveLabel}</Button>
      {/if}
    {/snippet}
  </AdminPageHeader>
  {#if group.description}<p class="mb-4 wrap-anywhere whitespace-pre-line">{group.description}</p>{/if}
  {#if data.parents.length}
    <p class="mb-3 text-sm text-muted-foreground">
      {t.includedIn()}
      {#each data.parents as parent, i (parent.id)}{#if i},
        {/if}{@render groupLink(parent)}{/each}
    </p>
  {/if}
  {#if data.signInApps.length}
    <p class="mb-3 text-sm wrap-anywhere">{t.signInApps({ apps: data.signInApps.join(", ") })}</p>
  {/if}
  {#if group.archivedAt}<Badge variant="secondary">{t.archivedHint()}</Badge>{/if}
  {#if data.children.length}
    <div class="my-4 flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-xl font-semibold">{t.included()}</h2>
      {#if canAdd}{@render includeButton()}{/if}
    </div>
    <ul class="divide-y rounded-md border">
      {#each data.children as child (child.link)}
        <li class="flex items-center justify-between gap-2 p-2 text-sm">
          <div>{@render groupLink(child)}</div>
          {#if data.canWrite}
            <Button
              size="sm"
              variant="ghost"
              onclick={() => {
                unlinking = child;
                linking = true;
              }}
            >
              {t.unlink()}
            </Button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  <div class="my-4 flex flex-wrap items-center justify-between gap-2">
    <h2 class="text-xl font-semibold">{t.members()} ({data.members.length})</h2>
    {#if canAdd}
      <div class="flex flex-wrap gap-2">
        {#if !data.children.length}{@render includeButton()}{/if}
        {#if data.members.length}{@render addUser()}{/if}
      </div>
    {/if}
  </div>
  {#if !data.members.length}
    <Empty.Root class="border">
      <Empty.Header>
        <Empty.Media variant="icon"><Users /></Empty.Media>
        <Empty.Title>{t.noMembers()}</Empty.Title>
      </Empty.Header>
      {#if canAdd}
        <Empty.Content>{@render addUser()}</Empty.Content>
      {/if}
    </Empty.Root>
  {:else}
    <div class="rounded-md border">
      <Table.Root>
        <Table.Body>
          {#each data.members as person (person.id)}
            <Table.Row>
              <Table.Cell class="wrap-anywhere whitespace-normal">
                {formatDisplayName(person, "—")}
                <div class="text-muted-foreground">{person.email}</div>
                {#if person.via.length}
                  <div class="text-muted-foreground">
                    {person.assignmentId ? t.directAndVia() : t.via()}
                    {#each person.via as source, i (source.id)}
                      {#if i},
                      {/if}{@render groupLink(source)}
                    {/each}
                  </div>
                {/if}
              </Table.Cell>
              {#if data.canWrite}
                <Table.Cell class="text-right">
                  {#if person.assignmentId}<Button
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      onclick={() => show(person)}
                    >
                      {t.remove()}
                    </Button>{/if}
                </Table.Cell>
              {/if}
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
    </div>
  {/if}
</main>

{#if adding}<AddUsers {group} members={data.members} onclose={() => (adding = false)} />{/if}
{#if linking}
  <IncludeGroup
    {group}
    child={unlinking}
    apps={data.signInApps}
    onclose={() => {
      linking = false;
      unlinking = undefined;
    }}
  />
{/if}

<Dialog.Root bind:open>
  <Dialog.Content class="max-h-[90dvh] overflow-y-auto">
    <Dialog.Header>
      <Dialog.Title>{member ? t.removeFrom({ group: group.displayName }) : archiveLabel}</Dialog.Title>
      <Dialog.Description class="wrap-anywhere">
        {#if member}
          {formatDisplayName(member, "—")} ({member.email})
          {#if member.via.length}
            {t.remains({ groups: member.via.map((g) => g.name).join(", ") })}
          {/if}
        {:else}
          {group.displayName} ({group.slug})
          {group.archivedAt ? t.restoreHint() : t.archiveHint()}
        {/if}
        {#if data.signInApps.length}
          {t.signInApps({ apps: data.signInApps.join(", ") })}
        {/if}
      </Dialog.Description>
    </Dialog.Header>
    {#if failed}
      <p class="text-destructive" role="alert">{$LL.error.updateFailed()}</p>
    {/if}
    <Dialog.Footer>
      <Dialog.Cancel disabled={pending}>{$LL.common.cancel()}</Dialog.Cancel>
      <Button variant={member ? "destructive" : "default"} disabled={pending || failed} onclick={change}>
        {member ? t.remove() : archiveLabel}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
