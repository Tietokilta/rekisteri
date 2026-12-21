<script lang="ts">
  import { refreshAll } from "$app/navigation";
  import { LL } from "#lib/i18n/i18n-svelte.js";
  import * as Dialog from "#lib/components/ui/alert-dialog/index.js";
  import { Button, type ButtonSize } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import Edit3 from "@lucide/svelte/icons/edit-3";
  import { create, edit } from "./data.remote";

  const {
    group,
    size,
    iconOnly = false,
    oncreated,
  }: {
    group?: { id: string; slug: string; displayName: string; description: string | null };
    size?: ButtonSize;
    iconOnly?: boolean;
    oncreated?: (id: string) => void;
  } = $props();
  let open = $state(false);
  let message = $state("");
  let name = $state("");
  let customSlug = $state<string>();
  const slug = $derived(
    group?.slug ??
      customSlug ??
      name
        .normalize("NFD")
        .replaceAll(/\p{M}/gu, "")
        .toLowerCase()
        .replaceAll(/[^a-z0-9]+/g, "-")
        .replace(/^-/, "")
        .slice(0, 100)
        .replace(/-$/, ""),
  );

  async function save(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const details = { displayName: String(form.get("displayName")), description: String(form.get("description")) };
    try {
      if (group) {
        await edit({ id: group.id, ...details });
        await refreshAll();
      } else {
        const id = await create({ slug: String(form.get("slug")), ...details });
        if (!id) {
          message = $LL.admin.groups.taken();
          return;
        }
        await refreshAll();
        open = false;
        oncreated?.(id);
        return;
      }
      open = false;
    } catch {
      message = $LL.error.updateFailed();
    }
  }
</script>

<Button
  variant={iconOnly && group ? "ghost" : group ? "outline" : "default"}
  size={size ?? (iconOnly ? "sm" : "default")}
  title={iconOnly && group ? $LL.admin.groups.editGroup() : undefined}
  aria-label={iconOnly && group ? $LL.admin.groups.editGroup() : undefined}
  onclick={() => {
    message = "";
    name = group?.displayName ?? "";
    customSlug = undefined;
    open = true;
  }}
>
  {#if iconOnly && group}
    <Edit3 class="size-4" />
  {:else}
    {group ? $LL.common.edit() : $LL.admin.groups.newGroup()}
  {/if}
</Button>
<Dialog.Root bind:open>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>{group ? $LL.admin.groups.editGroup() : $LL.admin.groups.newGroup()}</Dialog.Title>
      <Dialog.Description>{$LL.admin.groups.slugHint()}</Dialog.Description>
    </Dialog.Header>
    <form class="grid gap-4 text-sm font-medium" onsubmit={save}>
      <label>
        {$LL.admin.groups.name()}<Input
          name="displayName"
          required
          pattern=".*\S.*"
          bind:value={name}
          maxlength={150}
        />
      </label>
      <label>
        {$LL.admin.groups.slug()}<Input
          name="slug"
          required
          readonly={!!group}
          value={slug}
          oninput={(event) => (customSlug = event.currentTarget.value)}
          pattern="[a-z0-9]+([._\-][a-z0-9]+)*"
          maxlength={100}
        />
      </label>
      <label>
        {$LL.admin.groups.description()}<Textarea
          name="description"
          value={group?.description ?? ""}
          maxlength={2000}
        />
      </label>
      {#if message}<p role="alert" class="text-destructive">{message}</p>{/if}
      <Dialog.Footer>
        <Dialog.Cancel>{$LL.common.cancel()}</Dialog.Cancel>
        <Button type="submit" disabled={!!(create.pending || edit.pending)}>
          {group ? $LL.common.save() : $LL.common.create()}
        </Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>
