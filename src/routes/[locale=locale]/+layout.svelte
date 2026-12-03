<script lang="ts">
  import { onMount } from "svelte";
  import { locale } from "#lib/i18n/i18n-svelte.js";
  import "../../app.css";
  import { ModeWatcher } from "mode-watcher";
  import { Toaster } from "#lib/components/ui/sonner/index.js";
  import type { LayoutData } from "./$types";

  let { data, children }: { data: LayoutData; children: import("svelte").Snippet } = $props();

  // e2e tests wait for this before using UI that needs JavaScript
  onMount(() => {
    document.documentElement.dataset.hydrated = "";
  });
</script>

<svelte:head>
  <title>
    {data.customizations.appName[$locale]}
  </title>
  <link rel="icon" href={data.customizations.faviconUrl} type="image/png" media="(prefers-color-scheme: light)" />
  <link rel="icon" href={data.customizations.faviconDarkUrl} type="image/png" media="(prefers-color-scheme: dark)" />
  {#if data.customizations.accentColor}
    <!-- Inject Accent Color value as primary. Only admin can set and it's validated as an RGB hex -->
    <!-- eslint-disable-next-line svelte/no-at-html-tags -->
    {@html `<style>:root { --primary: ${data.customizations.accentColor}; }</style>`}
  {/if}
</svelte:head>

<ModeWatcher disableHeadScriptInjection />
<Toaster position="top-center" />
{@render children()}
