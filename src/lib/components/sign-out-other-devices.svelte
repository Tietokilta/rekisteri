<script lang="ts">
  import SettingsSection from "#lib/components/settings/settings-section.svelte";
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
    <form
      {...signOutOtherDevices.enhance(async ({ submit }) => {
        if (!confirm($LL.signOutOtherDevices.confirm())) return;
        await submit();
        if (signOutOtherDevices.result) {
          toast.success($LL.signOutOtherDevices.done());
        }
      })}
    >
      <Button type="submit" variant="outline" disabled={count === 0 || !!signOutOtherDevices.pending}>
        {$LL.signOutOtherDevices.button()}
      </Button>
    </form>
  </div>
</SettingsSection>
