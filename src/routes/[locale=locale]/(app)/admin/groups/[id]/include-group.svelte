<script lang="ts">
  import { refreshAll } from "$app/navigation";
  import { LL } from "#lib/i18n/i18n-svelte.js";
  import { matchesSearchTokens } from "#lib/utils.js";
  import * as Dialog from "#lib/components/ui/alert-dialog/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { choices, include, unlink } from "../data.remote";

  const {
    group,
    child,
    apps,
    onclose,
  }: {
    group: { id: string; displayName: string };
    child?: { link: string; name: string; slug: string };
    apps: string[];
    onclose: () => void;
  } = $props();
  const t = $derived($LL.admin.groups);
  const candidates = $derived(child ? undefined : choices(group.id));
  const pending = $derived(!!(include.pending || unlink.pending));
  let search = $state("");
  let id = $state("");
  let failed = $state(false);
  const selected = $derived(candidates?.current?.find((g) => g.id === id));
  const results = $derived(candidates?.current?.filter((g) => matchesSearchTokens(search, [g.displayName, g.slug])));

  async function save() {
    try {
      if (child) await unlink({ parent: group.id, link: child.link });
      else if (selected) await include({ parent: group.id, child: selected.id });
      onclose();
      await refreshAll();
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
  <Dialog.Content class="max-h-[90dvh] overflow-y-auto">
    <Dialog.Header>
      <Dialog.Title class="wrap-anywhere">
        {child
          ? t.unlinkTitle({ child: `${child.name} (${child.slug})`, parent: group.displayName })
          : t.includeTitle({ parent: group.displayName })}
      </Dialog.Title>
      <Dialog.Description>{child ? t.unlinkHint() : t.includeHint()}</Dialog.Description>
    </Dialog.Header>
    {#if !child}
      <label class="text-sm">
        {t.searchGroups()}<Input
          type="search"
          bind:value={search}
          oninput={() => {
            id = "";
            failed = false;
          }}
        />
      </label>
      <div class="max-h-48 overflow-y-auto rounded-md border p-2 text-sm">
        {#each results ?? [] as item (item.id)}
          <label class="flex items-center gap-2 rounded-sm p-2 hover:bg-muted">
            <input type="radio" name="child" value={item.id} bind:group={id} onchange={() => (failed = false)} />
            <span class="wrap-anywhere">{item.displayName} <span class="text-muted-foreground">{item.slug}</span></span>
          </label>
        {:else}
          {candidates?.loading ? $LL.common.loading() : t.noCandidates()}
        {/each}
      </div>
      {#if selected}
        <p class="text-sm wrap-anywhere">
          {t.includeSummary({ child: selected.displayName, count: selected.memberCount, parent: group.displayName })}
        </p>
      {/if}
    {/if}
    {#if apps.length}<p class="text-sm wrap-anywhere">{t.signInApps({ apps: apps.join(", ") })}</p>{/if}
    {#if failed}<p class="text-sm text-destructive" role="alert">{t.linkFailed()}</p>{/if}
    <Dialog.Footer>
      <Dialog.Cancel disabled={pending}>{$LL.common.cancel()}</Dialog.Cancel>
      <Button
        variant={child ? "destructive" : "default"}
        disabled={pending || failed || (!child && !selected)}
        onclick={save}
      >
        {child ? t.unlink() : t.include()}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
