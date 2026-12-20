<script lang="ts">
  import { isHttpError } from "@sveltejs/kit";
  import { SvelteSet } from "svelte/reactivity";
  import { refreshAll } from "$app/navigation";
  import { LL } from "#lib/i18n/i18n-svelte.js";
  import * as Dialog from "#lib/components/ui/alert-dialog/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import { formatDisplayName, matchesSearchTokens } from "#lib/utils.js";
  import { assign, directory } from "./data.remote";

  const {
    group,
    members,
    onclose,
  }: {
    group: { id: string; displayName: string };
    members: { id: string; assignmentId: string | null }[];
    onclose: () => void;
  } = $props();
  const previewSections = ["matches", "inherited", "duplicates"] as const;
  let search = $state("");
  const checked = new SvelteSet<string>();
  let emails = $state("");
  let preview = $state<Awaited<ReturnType<typeof assign>>>();
  let failure = $state("");
  const users = $derived(directory());
  let includeInherited = $state(false);
  const selected = $derived(
    preview && (includeInherited ? [...preview.matches, ...preview.inherited] : preview.matches),
  );
  const memberIds = $derived(new Set(members.filter((m) => m.assignmentId).map((member) => member.id)));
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
    failure = "";
    try {
      const result = await assign({
        groupId: group.id,
        userIds: [...checked],
        emails,
        includeInherited,
        confirm: selected?.map((u) => u.id),
      });
      if (!preview) {
        includeInherited = false;
        preview = result;
        return;
      }
      await refreshAll();
      onclose();
    } catch (err) {
      failure = isHttpError(err, 413) ? err.body.message : $LL.admin.groups.stale();
      preview = undefined;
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
      <Dialog.Title>{preview ? $LL.admin.groups.preview() : $LL.admin.groups.add()}</Dialog.Title>
      <Dialog.Description>{group.displayName}</Dialog.Description>
    </Dialog.Header>
    <form class="grid gap-4 text-sm" onsubmit={submit}>
      {#if preview}
        {#each previewSections as key (key)}
          {@const people = preview[key]}
          {#if people.length}<div>
              <h3 class="font-semibold">{$LL.admin.groups[key]()} ({people.length})</h3>
              {#each people as person (person.id)}
                <p class="wrap-anywhere">
                  {formatDisplayName(person, "—")} <span class="text-muted-foreground">{person.email}</span>
                </p>
              {/each}
              {#if key === "inherited"}
                <label class="mt-2 flex items-center gap-2">
                  <input type="checkbox" bind:checked={includeInherited} />{$LL.admin.groups.alsoDirect()}
                </label>
              {/if}
            </div>{/if}
        {/each}
        {#if preview.unmatched.length}<div>
            <h3 class="font-semibold">{$LL.admin.groups.unmatched()} ({preview.unmatched.length})</h3>
            <p class="wrap-anywhere">{preview.unmatched.join(", ")}</p>
          </div>{/if}
      {:else}
        <fieldset disabled={!!assign.pending} class="grid min-w-0 gap-4">
          <label>{$LL.admin.groups.search()}<Input type="search" bind:value={search} /></label>
          <div class="max-h-36 overflow-y-auto rounded-md border p-2">
            {#each results ?? [] as person (person.id)}
              <label class="flex items-center gap-2 p-1 hover:bg-muted">
                <input
                  type="checkbox"
                  checked={checked.has(person.id)}
                  onchange={(e) => (e.currentTarget.checked ? checked.add(person.id) : checked.delete(person.id))}
                />
                <span class="wrap-anywhere">
                  {formatDisplayName(person, "—")} <span class="text-muted-foreground">{person.email}</span>
                </span>
              </label>
            {:else}
              {users.loading ? $LL.common.loading() : $LL.admin.users.table.noResults()}
            {/each}
          </div>
          <p>{$LL.admin.groups.selected({ count: checked.size })}</p>
          <label>{$LL.admin.groups.paste()}<Textarea rows={2} maxlength={50000} bind:value={emails} /></label>
        </fieldset>
      {/if}
      {#if failure}<p class="text-destructive" role="alert">{failure}</p>{/if}
      <Dialog.Footer>
        <Dialog.Cancel disabled={!!assign.pending}>{$LL.common.cancel()}</Dialog.Cancel>
        {#if preview}
          <Button variant="outline" disabled={!!assign.pending} onclick={() => (preview = undefined)}>
            {$LL.common.edit()}
          </Button>
          <Button type="submit" disabled={!!assign.pending || !selected?.length}>
            {$LL.admin.groups.apply({ count: selected?.length ?? 0 })}
          </Button>
        {:else}
          <Button type="submit" disabled={!!assign.pending || (!checked.size && !emails.trim())}>
            {$LL.admin.groups.preview()}
          </Button>
        {/if}
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
