<script lang="ts">
  import type { PageProps } from "./$types";
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { route } from "#lib/ROUTES.js";
  import AdminPageHeader from "#lib/components/admin-page-header.svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import GroupEditor from "./group-editor.svelte";
  const { data }: PageProps = $props();
</script>

<main class="container mx-auto max-w-[1400px] px-4 py-6">
  <AdminPageHeader title={$LL.nav.admin.groups()} description={$LL.admin.groups.intro()}>
    {#snippet actions()}
      {#if data.canWrite}<GroupEditor />{/if}
    {/snippet}
  </AdminPageHeader>
  <div class="divide-y rounded-md border">
    {#each data.groups as group (group.id)}
      <a
        href={route("/[locale=locale]/admin/groups/[id]", { locale: $locale, id: group.id })}
        class="flex items-center gap-3 p-4 hover:bg-muted/50"
      >
        <div class="min-w-0 flex-1 wrap-anywhere">
          <div class="font-medium">{group.displayName}</div>
          <div class="font-mono text-sm text-muted-foreground">{group.slug}</div>
          {#if group.description}<p class="mt-1 truncate text-sm">{group.description}</p>{/if}
        </div>
        <span class="text-sm text-muted-foreground">{$LL.admin.groups.members()} ({group.memberCount})</span>
        {#if group.archivedAt}<Badge variant="secondary">{$LL.admin.groups.archived()}</Badge>{/if}
        <ChevronRight class="size-4" />
      </a>
    {:else}
      <p class="p-6 text-center text-muted-foreground">{$LL.admin.groups.empty()}</p>
    {/each}
  </div>
</main>
