<script lang="ts">
  import type { PageProps } from "./$types";
  import { LL } from "#lib/i18n/i18n-svelte.js";
  const { data }: PageProps = $props();
</script>

<h1 class="mb-6 text-2xl font-semibold">{$LL.settings.myGroups()}</h1>
<ul class="divide-y rounded-md border">
  {#each data.groups as group (group.id)}
    <li class="p-4 wrap-anywhere">
      <span class="font-medium">{group.displayName}</span>
      <span class="ml-2 font-mono text-sm text-muted-foreground">{group.slug}</span>
      {#if group.via.length}
        <p class="text-sm text-muted-foreground">
          {group.direct ? $LL.admin.groups.directAndVia() : $LL.admin.groups.via()}
          {group.via.join(", ")}
        </p>
      {/if}
    </li>
  {:else}
    <li class="p-4 text-muted-foreground">{$LL.settings.noGroups()}</li>
  {/each}
</ul>
{#if data.customizations?.overseerContact}
  <p class="mt-4 text-sm">
    {$LL.settings.correctGroups()}
    <a class="underline" href="mailto:{data.customizations.overseerContact}">{data.customizations.overseerContact}</a>
  </p>
{/if}
