<script lang="ts">
  import * as Card from "#lib/components/ui/card/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { route } from "#lib/ROUTES.js";
  import WrapTranslation from "#lib/components/wrap-translation.svelte";
  import { toast } from "svelte-sonner";
  import { signOutOtherDevices } from "#lib/api/sessions.remote.js";

  // Other unexpired sessions of this account
  let { count }: { count: number } = $props();

  const applicationsHref = $derived(route("/[locale=locale]/settings/applications", { locale: $locale }));
</script>

<Card.Root data-testid="sign-out-other-devices">
  <Card.Header>
    <Card.Title>{$LL.signOutOtherDevices.title()}</Card.Title>
    <Card.Description>
      <WrapTranslation message={$LL.signOutOtherDevices.description()}>
        {#snippet children(infix)}
          <a href={applicationsHref} class="underline underline-offset-2">{infix}</a>
        {/snippet}
      </WrapTranslation>
    </Card.Description>
  </Card.Header>
  <Card.Content class="space-y-3">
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
  </Card.Content>
</Card.Root>
