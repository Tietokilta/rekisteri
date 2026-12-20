<script lang="ts">
  import { isHttpError } from "@sveltejs/kit";
  import { SvelteSet } from "svelte/reactivity";
  import { refreshAll } from "$app/navigation";
  import { LL } from "#lib/i18n/i18n-svelte.js";
  import * as Dialog from "#lib/components/ui/alert-dialog/index.js";
  import * as Tabs from "#lib/components/ui/tabs/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import { formatDisplayName, matchesSearchTokens } from "#lib/utils.js";
  import IncludeGroup from "./include-group.svelte";
  import type { PageData } from "./$types";
  import { assign, directory, groupMembers } from "./data.remote";

  type Group = PageData["groups"][number];
  const {
    group,
    oninspect,
    canWrite,
    initialTab = "remove",
    onclose,
  }: {
    group: Group;
    oninspect: (groupId: string) => void;
    canWrite: boolean;
    initialTab?: "remove" | "add";
    onclose: () => void;
  } = $props();

  const t = $derived($LL.admin.groups);
  let linking = $state<"include" | Group["children"][number]>();
  const canAdd = $derived(canWrite && !group.archivedAt);
  let activeTab = $state<"remove" | "add" | null>(null);
  const currentTab = $derived(activeTab ?? (initialTab === "add" && canAdd ? "add" : "remove"));

  // Existing members & removal selection state
  const membersQuery = $derived(groupMembers(group.id));
  const members = $derived(membersQuery.current ?? []);
  let memberSearch = $state("");
  const filteredMembers = $derived(
    members.filter((m) => matchesSearchTokens(memberSearch, [m.email, m.firstNames, m.preferredName, m.lastName])),
  );
  const checkedRemove = new SvelteSet<string>();

  // Add members selection state
  let search = $state("");
  const checkedAdd = new SvelteSet<string>();
  let emails = $state("");
  const pastedEmailCount = $derived(
    emails
      .split(/[,;\r\n]/)
      .map((s) => s.trim())
      .filter(Boolean).length,
  );
  const addSelectedCount = $derived(checkedAdd.size + pastedEmailCount);
  const hasSelection = $derived(checkedRemove.size > 0 || addSelectedCount > 0);

  const users = $derived(canAdd ? directory() : null);
  const memberIds = $derived(new Set(members.filter((m) => m.assignmentId).map((m) => m.id)));
  const results = $derived(
    users?.current
      ?.filter(
        (u) =>
          !memberIds.has(u.id) && matchesSearchTokens(search, [u.email, u.firstNames, u.preferredName, u.lastName]),
      )
      .slice(0, 20),
  );

  // Separate preview modal state
  let preview = $state<Awaited<ReturnType<typeof assign>>>();
  let failure = $state("");
  let includeInherited = $state(false);
  const additions = $derived(
    preview && includeInherited ? [...preview.matches, ...preview.inherited] : (preview?.matches ?? []),
  );
  const totalChanges = $derived(additions.length + (preview?.removals.length ?? 0));

  // Back to the member list, without the ticks that made the selection outdated
  async function handleFailure(err: unknown) {
    failure = isHttpError(err, 413) ? err.body.message : t.stale();
    preview = undefined;
    await membersQuery.refresh();
    const current = new Set(members.map((member) => member.assignmentId));
    for (const id of checkedRemove) if (!current.has(id)) checkedRemove.delete(id);
  }

  async function submitPreview(event: SubmitEvent) {
    event.preventDefault();
    if (!canWrite || !hasSelection) return;
    failure = "";
    try {
      includeInherited = false;
      preview = await assign({
        groupId: group.id,
        userIds: [...checkedAdd],
        emails,
        removeAssignmentIds: [...checkedRemove],
      });
    } catch (err) {
      await handleFailure(err);
    }
  }

  async function confirmApply() {
    if (!preview) return;
    try {
      await assign({
        groupId: group.id,
        userIds: [...checkedAdd],
        emails,
        removeAssignmentIds: [...checkedRemove],
        includeInherited,
        confirm: additions.map((u) => u.id),
        confirmRemovals: preview.removals.map((r) => ({
          assignmentId: r.assignmentId,
          via: r.via.map((g) => g.id),
        })),
      });
      await Promise.all([membersQuery.refresh(), refreshAll()]);
      onclose();
    } catch (err) {
      await handleFailure(err);
    }
  }
</script>

{#snippet memberInfo(person: (typeof members)[number])}
  <span class="wrap-anywhere">
    {formatDisplayName(person, "—")} <span class="text-muted-foreground">{person.email}</span>
    {#if person.via.length}
      <span class="block text-xs text-muted-foreground">
        {person.assignmentId ? t.directAndVia() : t.via()}
        {person.via.map((g) => g.name).join(", ")}
      </span>
    {/if}
  </span>
{/snippet}

{#snippet related(source: Group["parents"][number])}
  <button
    type="button"
    class="text-left wrap-anywhere underline underline-offset-2 disabled:no-underline"
    disabled={hasSelection}
    onclick={() => oninspect(source.id)}
  >
    {source.name}
  </button>
  <span class="wrap-anywhere text-muted-foreground">{source.slug}</span>
  {#if source.archivedAt}<Badge variant="secondary">{t.archived()}</Badge>{/if}
{/snippet}

<Dialog.Root
  open
  onOpenChange={(open) => {
    if (!open) onclose();
  }}
>
  <Dialog.Content class="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
    <Dialog.Header>
      <Dialog.Title>{group.displayName}</Dialog.Title>
      <Dialog.Description class="space-y-1">
        <span class="block font-mono text-xs">{group.slug}</span>
        {#if group.archivedAt}
          <Badge variant="secondary">{t.archivedHint()}</Badge>
        {/if}
        {#if group.signInApps.length}
          <span class="block text-xs wrap-anywhere">{t.signInApps({ apps: group.signInApps.join(", ") })}</span>
        {/if}
      </Dialog.Description>
    </Dialog.Header>

    {#if group.parents.length}
      <p class="text-sm">
        {t.includedIn()}
        {#each group.parents as parent, i (parent.id)}{#if i},
          {/if}{@render related(parent)}{/each}
      </p>
    {/if}
    {#if canAdd || group.children.length}
      <section class="grid gap-1 text-sm">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-semibold">{t.included()} ({group.children.length})</h3>
          {#if canAdd}
            <Button size="sm" variant="outline" disabled={hasSelection} onclick={() => (linking = "include")}>
              {t.include()}
            </Button>
          {/if}
        </div>
        {#each group.children as child (child.link)}
          <div class="flex items-center justify-between gap-2">
            <div>{@render related(child)}</div>
            {#if canWrite}
              <Button size="sm" variant="ghost" disabled={hasSelection} onclick={() => (linking = child)}>
                {t.unlink()}
              </Button>
            {/if}
          </div>
        {/each}
      </section>
    {/if}

    <form class="grid gap-4 text-sm" onsubmit={submitPreview}>
      <Tabs.Root
        value={currentTab}
        onValueChange={(value) => {
          if (value === "remove" || value === "add") {
            activeTab = value;
            failure = "";
          }
        }}
      >
        <Tabs.List class="grid w-full grid-cols-2">
          <Tabs.Trigger value="remove">
            {canWrite ? `${t.removeMembers()} (${checkedRemove.size})` : `${t.members()} (${members.length})`}
          </Tabs.Trigger>
          <Tabs.Trigger value="add" disabled={!canAdd}>
            {`${t.addMembers()} (${addSelectedCount})`}
          </Tabs.Trigger>
        </Tabs.List>

        <Tabs.Content value="remove" class="mt-0">
          {#if membersQuery.loading && !members.length}
            <p class="py-6 text-center text-muted-foreground">{$LL.common.loading()}</p>
          {:else if !members.length}
            <p class="py-6 text-center text-muted-foreground">{t.noMembers()}</p>
          {:else}
            <fieldset disabled={!!assign.pending} class="grid min-w-0 gap-4">
              <Input type="search" placeholder={t.search()} bind:value={memberSearch} />
              <div class="max-h-60 overflow-y-auto rounded-md border">
                {#each filteredMembers as person (person.id)}
                  {const assignmentId = $derived(person.assignmentId)}
                  {#if canWrite && assignmentId}
                    <label class="flex items-center gap-2 px-2.5 py-1.5 hover:bg-muted">
                      <Checkbox
                        variant="remove"
                        checked={checkedRemove.has(assignmentId)}
                        onCheckedChange={(isChecked) =>
                          isChecked ? checkedRemove.add(assignmentId) : checkedRemove.delete(assignmentId)}
                      />
                      {@render memberInfo(person)}
                    </label>
                  {:else}
                    <div class="px-2.5 py-1.5">{@render memberInfo(person)}</div>
                  {/if}
                {:else}
                  <p class="p-3 text-center text-muted-foreground">{$LL.admin.users.table.noResults()}</p>
                {/each}
              </div>
            </fieldset>
          {/if}
        </Tabs.Content>

        <Tabs.Content value="add" class="mt-0">
          <fieldset disabled={!!assign.pending} class="grid min-w-0 gap-4">
            <Input type="search" placeholder={t.search()} bind:value={search} />
            <div class="max-h-36 overflow-y-auto rounded-md border">
              {#each results ?? [] as person (person.id)}
                <label class="flex items-center gap-2 px-2.5 py-1.5 hover:bg-muted">
                  <Checkbox
                    variant="add"
                    checked={checkedAdd.has(person.id)}
                    onCheckedChange={(isChecked) =>
                      isChecked ? checkedAdd.add(person.id) : checkedAdd.delete(person.id)}
                  />
                  <span class="wrap-anywhere">
                    {formatDisplayName(person, "—")} <span class="text-muted-foreground">{person.email}</span>
                  </span>
                </label>
              {:else}
                <p class="p-3 text-center text-muted-foreground">
                  {users?.loading ? $LL.common.loading() : $LL.admin.users.table.noResults()}
                </p>
              {/each}
            </div>
            <label class="grid gap-1.5">
              <span>{t.paste()}</span>
              <Textarea rows={2} maxlength={50000} bind:value={emails} />
            </label>
          </fieldset>
        </Tabs.Content>
      </Tabs.Root>

      {#if failure}<p class="text-destructive" role="alert">{failure}</p>{/if}

      <Dialog.Footer>
        {#if canWrite}
          <Dialog.Cancel disabled={!!assign.pending}>{$LL.common.cancel()}</Dialog.Cancel>
          <Button type="submit" disabled={!!assign.pending || !hasSelection}>
            {t.preview()}
          </Button>
        {:else}
          <Dialog.Cancel>{$LL.common.close()}</Dialog.Cancel>
        {/if}
      </Dialog.Footer>
    </form>
  </Dialog.Content>

  {#if linking}
    <IncludeGroup
      {group}
      child={linking === "include" ? undefined : linking}
      apps={group.signInApps}
      onclose={() => (linking = undefined)}
    />
  {/if}

  <!-- Separate Preview Modal -->
  <Dialog.Root
    open={!!preview}
    onOpenChange={(open) => {
      if (!open) preview = undefined;
    }}
  >
    {#if preview}
      <Dialog.Content class="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <Dialog.Header>
          <Dialog.Title>{t.previewChanges()}</Dialog.Title>
          <Dialog.Description class="space-y-1">
            <span class="block">{group.displayName} ({group.slug})</span>
            {#if preview.removals.length && group.signInApps.length}
              <span class="block text-xs wrap-anywhere">{t.signInApps({ apps: group.signInApps.join(", ") })}</span>
            {/if}
          </Dialog.Description>
        </Dialog.Header>

        <div class="grid gap-4 text-sm">
          {#if preview.removals.length}
            <div class="space-y-1">
              <h3 class="font-semibold text-destructive">{t.toRemove()} ({preview.removals.length})</h3>
              {#each preview.removals as person (person.assignmentId)}
                <p class="wrap-anywhere">
                  {formatDisplayName(person, "—")} <span class="text-muted-foreground">{person.email}</span>
                  {#if person.via.length}
                    <span class="block text-muted-foreground">
                      {t.remains({ groups: person.via.map((g) => g.name).join(", ") })}
                    </span>
                  {/if}
                </p>
              {/each}
            </div>
          {/if}

          {#if preview.matches.length}
            <div class="space-y-1">
              <h3 class="font-semibold text-green-700 dark:text-green-400">{t.matches()} ({preview.matches.length})</h3>
              {#each preview.matches as person (person.id)}
                <p class="wrap-anywhere">
                  {formatDisplayName(person, "—")} <span class="text-muted-foreground">{person.email}</span>
                </p>
              {/each}
            </div>
          {/if}

          {#if preview.inherited.length}
            <div class="space-y-1">
              <h3 class="font-semibold">{t.inherited()} ({preview.inherited.length})</h3>
              {#each preview.inherited as person (person.id)}
                <p class="wrap-anywhere">
                  {formatDisplayName(person, "—")} <span class="text-muted-foreground">{person.email}</span>
                </p>
              {/each}
              <label class="flex items-center gap-2">
                <Checkbox variant="add" bind:checked={includeInherited} disabled={!!assign.pending} />
                {t.alsoDirect()}
              </label>
            </div>
          {/if}

          {#if preview.duplicates.length}
            <div class="space-y-1">
              <h3 class="font-semibold">{t.duplicates()} ({preview.duplicates.length})</h3>
              {#each preview.duplicates as person (person.id)}
                <p class="wrap-anywhere">
                  {formatDisplayName(person, "—")} <span class="text-muted-foreground">{person.email}</span>
                </p>
              {/each}
            </div>
          {/if}

          {#if preview.unmatched.length}
            <div class="space-y-1">
              <h3 class="font-semibold">{t.unmatched()} ({preview.unmatched.length})</h3>
              <p class="wrap-anywhere">{preview.unmatched.join(", ")}</p>
            </div>
          {/if}
        </div>

        <Dialog.Footer>
          <Dialog.Cancel disabled={!!assign.pending}>{$LL.common.cancel()}</Dialog.Cancel>
          <Button disabled={!!assign.pending || !totalChanges} onclick={confirmApply}>
            {t.applyChanges({ count: totalChanges })}
          </Button>
        </Dialog.Footer>
      </Dialog.Content>
    {/if}
  </Dialog.Root>
</Dialog.Root>
