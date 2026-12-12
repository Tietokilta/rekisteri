<script lang="ts">
  import { refreshAll } from "$app/navigation";
  import { LL } from "#lib/i18n/i18n-svelte.js";
  import * as Dialog from "#lib/components/ui/alert-dialog/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { formatDisplayName, matchesSearchTokens } from "#lib/utils.js";
  import { assign, directory } from "./data.remote";

  const {
    group,
    members,
    onclose,
  }: { group: { id: string; displayName: string }; members: { id: string }[]; onclose: () => void } = $props();
  let search = $state("");
  let userId = $state("");
  let failed = $state(false);
  const users = $derived(directory());
  const memberIds = $derived(new Set(members.map((member) => member.id)));
  const results = $derived(
    users.current
      ?.filter(
        (u) =>
          !memberIds.has(u.id) && matchesSearchTokens(search, [u.email, u.firstNames, u.preferredName, u.lastName]),
      )
      .slice(0, 20),
  );
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!userId || assign.pending) return;
    failed = false;
    try {
      await assign({ groupId: group.id, userId });
      await refreshAll();
      onclose();
    } catch {
      failed = true;
    }
  }
</script>

<Dialog.Root
  open
  onOpenChange={(open) => {
    if (!open) onclose();
  }}
>
  <Dialog.Content class="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
    <Dialog.Header>
      <Dialog.Title>{$LL.admin.groups.add()}</Dialog.Title>
      <Dialog.Description>{group.displayName}</Dialog.Description>
    </Dialog.Header>
    <form class="grid gap-4 text-sm" onsubmit={submit}>
      <fieldset disabled={!!assign.pending} class="grid min-w-0 gap-4">
        <label>
          {$LL.admin.groups.search()}<Input type="search" bind:value={search} oninput={() => (userId = "")} />
        </label>
        <div class="max-h-36 overflow-y-auto rounded-md border p-2">
          {#each results ?? [] as person (person.id)}
            <label class="flex items-center gap-2 p-1 hover:bg-muted">
              <input type="radio" name="user" bind:group={userId} value={person.id} />
              <span class="wrap-anywhere">
                {formatDisplayName(person, "—")} <span class="text-muted-foreground">{person.email}</span>
              </span>
            </label>
          {:else}
            {users.loading ? $LL.common.loading() : $LL.admin.users.table.noResults()}
          {/each}
        </div>
      </fieldset>
      {#if failed}<p class="text-destructive" role="alert">{$LL.error.updateFailed()}</p>{/if}
      <Dialog.Footer>
        <Dialog.Cancel disabled={!!assign.pending}>{$LL.common.cancel()}</Dialog.Cancel>
        <Button type="submit" disabled={!!assign.pending || !userId}>{$LL.admin.groups.apply()}</Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
