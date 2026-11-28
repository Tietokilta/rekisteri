<script lang="ts">
  import { page } from "$app/state";
  import { LL } from "#lib/i18n/i18n-svelte.js";
  import EmailsCard from "#lib/components/settings/emails-card.svelte";
  import PasskeysCard from "#lib/components/settings/passkeys-card.svelte";
  import SignOutOtherDevices from "#lib/components/sign-out-other-devices.svelte";
  import ApplicationsCard from "#lib/components/settings/applications-card.svelte";
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();

  // Connected apps only exist where the registry is set up as a sign-in provider for other apps
  const hasApps = $derived(Boolean(page.data.hasOidcClients));
</script>

<div class="space-y-8">
  <div class="space-y-1">
    <h1 class="text-2xl font-semibold">{$LL.settings.account.title()}</h1>
    <p class="text-sm text-muted-foreground">
      {hasApps ? $LL.settings.account.descriptionWithApps() : $LL.settings.account.description()}
    </p>
  </div>

  <div class="divide-y">
    <EmailsCard {data} />
    <PasskeysCard {data} />
    <SignOutOtherDevices count={data.otherSessions} {hasApps} />
    {#if hasApps}
      <ApplicationsCard {data} />
    {/if}
  </div>
</div>
