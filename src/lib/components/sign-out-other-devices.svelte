<script lang="ts">
  import SettingsSection from "#lib/components/settings/settings-section.svelte";
  import ConfirmDialog from "#lib/components/confirm-dialog.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { LL } from "#lib/i18n/i18n-svelte.js";
  import { toast } from "svelte-sonner";
  import { signOutOtherDevices } from "#lib/api/sessions.remote.js";

  interface Props {
    // Other unexpired sessions of this account
    count: number;
    // Whether the connected apps card is shown below, which this doesn't affect
    hasApps: boolean;
  }

  let { count, hasApps }: Props = $props();

  let confirmOpen = $state(false);
</script>

<SettingsSection
  id="devices"
  title={$LL.signOutOtherDevices.title()}
  description={hasApps ? $LL.signOutOtherDevices.descriptionWithApps() : $LL.signOutOtherDevices.description()}
  data-testid="sign-out-other-devices"
>
  <div class="flex flex-wrap items-center justify-between gap-3">
    <p class="text-sm" data-testid="other-sessions-count">
      {count === 0 ? $LL.signOutOtherDevices.none() : $LL.signOutOtherDevices.count({ count })}
    </p>
    <!-- Not disabled at zero: another device may have signed in since the page loaded -->
    <Button variant="outline" onclick={() => (confirmOpen = true)}>
      {$LL.signOutOtherDevices.button()}
    </Button>
  </div>
</SettingsSection>

<ConfirmDialog
  bind:open={confirmOpen}
  title={$LL.signOutOtherDevices.confirmTitle()}
  description={$LL.signOutOtherDevices.confirmDescription()}
>
  {#snippet action()}
    <form
      {...signOutOtherDevices.enhance(async ({ submit }) => {
        await submit();
        confirmOpen = false;
        if (signOutOtherDevices.result) {
          toast.success($LL.signOutOtherDevices.done());
        }
      })}
    >
      <Button type="submit" class="w-full" disabled={!!signOutOtherDevices.pending}>
        {$LL.signOutOtherDevices.confirmButton()}
      </Button>
    </form>
  {/snippet}
</ConfirmDialog>
