<script lang="ts">
  import type { PageProps } from "./$types";
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { route } from "#lib/ROUTES.js";
  import * as Empty from "#lib/components/ui/empty/index.js";
  import Users from "@lucide/svelte/icons/users";
  import AdminPageHeader from "#lib/components/admin-page-header.svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import GroupEditor from "./group-editor.svelte";
  const { data }: PageProps = $props();
</script>

{#snippet newGroup()}
  <GroupEditor />
{/snippet}

<main class="container mx-auto max-w-[1400px] px-4 py-6">
  <AdminPageHeader
    title={$LL.nav.admin.groups()}
    description={$LL.admin.groups.intro()}
    actions={data.canWrite && data.groups.length ? newGroup : undefined}
  />
  <div class={data.groups.length ? "divide-y rounded-md border" : undefined}>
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
      <Empty.Root class="border">
        <Empty.Header>
          <Empty.Media variant="icon"><Users /></Empty.Media>
          <Empty.Title>{$LL.admin.groups.empty()}</Empty.Title>
        </Empty.Header>
        {#if data.canWrite}
          <Empty.Content>{@render newGroup()}</Empty.Content>
        {/if}
      </Empty.Root>
    {/each}
  </div>
</main>
