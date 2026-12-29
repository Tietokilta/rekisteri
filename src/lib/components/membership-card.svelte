<script lang="ts">
  import * as Card from "#lib/components/ui/card/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { route } from "#lib/ROUTES.js";
  import { formatDate } from "#lib/utils.js";
  import type { MemberStatus } from "#lib/shared/enums.js";
  import type { LocalizedString } from "#lib/server/db/schema.js";
  import { retryPayment } from "#lib/api/retry-payment.remote.js";
  import { retryPaymentSchema } from "#lib/api/retry-payment.schema.js";
  import MemberQrModal from "#lib/components/member-qr-modal.svelte";

  // Icons
  import CircleCheck from "@lucide/svelte/icons/circle-check";
  import CircleAlert from "@lucide/svelte/icons/circle-alert";
  import Hourglass from "@lucide/svelte/icons/hourglass";
  import Banknote from "@lucide/svelte/icons/banknote";
  import CreditCard from "@lucide/svelte/icons/credit-card";

  // Browsers limit setTimeout delays to a signed 32-bit integer.
  const MAX_TIMEOUT_DELAY_MS = 2_147_483_647;

  interface MembershipType {
    id: string;
    name: LocalizedString;
  }

  interface Membership {
    membershipType: MembershipType;
    startTime: Date;
    endTime: Date;
    status: MemberStatus;
    unique_id: string;
  }

  interface Props {
    memberships: Membership[];
    userName: string;
    qrToken: string | null;
    hasAvailableMemberships: boolean;
  }

  let { memberships, userName, qrToken, hasAvailableMemberships }: Props = $props();

  // Helper to get localized membership type name
  function getTypeName(membershipType: MembershipType): string {
    return $locale === "fi" ? membershipType.name.fi : membershipType.name.en;
  }

  // Get the most relevant membership (active > awaiting > expired)
  const currentMembership = $derived.by(() => {
    const active = memberships.find((m) => m.status === "active");
    if (active) return active;

    const awaiting = memberships.find((m) => m.status === "awaiting_payment" || m.status === "awaiting_approval");
    if (awaiting) return awaiting;

    // Return most recent membership
    return memberships[0] ?? null;
  });

  const hasActiveMembership = $derived(memberships.some((m) => m.status === "active"));
  const isAwaitingPayment = $derived(currentMembership?.status === "awaiting_payment");
  let currentTime = $state(new Date());
  const isRenewalDue = $derived(
    currentMembership?.status === "active" && currentMembership.endTime <= currentTime && hasAvailableMemberships,
  );
  const showQrButton = $derived(!!qrToken && !isAwaitingPayment && (hasActiveMembership || !!currentMembership));

  $effect(() => {
    const endTime = currentMembership?.endTime;
    if (!endTime || endTime <= currentTime) return;

    const remaining = endTime.getTime() - currentTime.getTime();
    const timeout = setTimeout(
      () => {
        currentTime = new Date();
      },
      Math.min(remaining, MAX_TIMEOUT_DELAY_MS),
    );
    return () => {
      clearTimeout(timeout);
    };
  });

  // Compute purchase/renew button config
  const purchaseAction = $derived.by(() => {
    if (isAwaitingPayment || !hasAvailableMemberships) return null;
    if (!currentMembership) return { label: $LL.dashboard.getFirstMembership(), variant: "default" as const };
    if (isRenewalDue) return { label: $LL.dashboard.renewMembership(), variant: "default" as const };
    if (hasActiveMembership)
      return {
        label: $LL.dashboard.purchaseNew(),
        variant: showQrButton ? ("outline" as const) : ("default" as const),
      };
    return {
      label: $LL.dashboard.renewMembership(),
      variant: showQrButton ? ("outline" as const) : ("default" as const),
    };
  });

  // Status badge variant and icon
  const statusConfig = $derived.by(() => {
    if (!currentMembership) {
      return {
        variant: "outline" as const,
        icon: CircleAlert,
        label: $LL.dashboard.noMembership(),
        cardClass: "border-muted",
      };
    }

    if (isRenewalDue) {
      return {
        variant: "secondary" as const,
        icon: Banknote,
        label: $LL.membership.status.activePaymentDue(),
        cardClass: "border-yellow-500/50 bg-yellow-500/5",
      };
    }

    switch (currentMembership.status) {
      case "active":
        return {
          variant: "default" as const,
          icon: CircleCheck,
          label: $LL.membership.status.active(),
          cardClass: "border-green-500/50 bg-green-500/5",
        };
      case "awaiting_payment":
        return {
          variant: "secondary" as const,
          icon: Banknote,
          label: $LL.membership.status.awaitingPayment(),
          cardClass: "border-yellow-500/50 bg-yellow-500/5",
        };
      case "awaiting_approval":
        return {
          variant: "secondary" as const,
          icon: Hourglass,
          label: $LL.membership.status.awaitingApproval(),
          cardClass: "border-yellow-500/50 bg-yellow-500/5",
        };
      case "resigned":
        return {
          variant: "destructive" as const,
          icon: CircleAlert,
          label: $LL.membership.status.resigned(),
          cardClass: "border-destructive/50 bg-destructive/5",
        };
      case "rejected":
        return {
          variant: "destructive" as const,
          icon: CircleAlert,
          label: $LL.membership.status.rejected(),
          cardClass: "border-destructive/50 bg-destructive/5",
        };
      default:
        return {
          variant: "outline" as const,
          icon: CircleAlert,
          label: $LL.membership.status.unknown(),
          cardClass: "border-muted",
        };
    }
  });
</script>

<Card.Root class={statusConfig.cardClass}>
  <Card.Header>
    <Card.Title><h1>{$LL.dashboard.membershipStatus()}</h1></Card.Title>
    <Card.Action>
      <Badge variant={statusConfig.variant}>
        {const Icon = $derived(statusConfig.icon)}
        <Icon class="mr-1 size-3" />
        {statusConfig.label}
      </Badge>
    </Card.Action>
  </Card.Header>
  <Card.Content class="space-y-4">
    {#if currentMembership}
      <div class="space-y-1">
        <p class="text-lg font-medium">{userName}</p>
        <p class="text-2xl font-semibold">{getTypeName(currentMembership.membershipType)}</p>
        <p class="text-sm text-muted-foreground">
          <time datetime={currentMembership.startTime.toISOString()}>
            {formatDate(currentMembership.startTime, $locale)}
          </time>
          –
          <time datetime={currentMembership.endTime.toISOString()}>
            {formatDate(currentMembership.endTime, $locale)}
          </time>
        </p>
      </div>
    {:else}
      <div class="flex flex-col items-center gap-2 py-4 text-center">
        <CreditCard class="size-12 text-muted-foreground" />
        <p class="text-muted-foreground">{$LL.dashboard.noMembership()}</p>
      </div>
    {/if}
  </Card.Content>
  <Card.Footer class="flex flex-wrap gap-2">
    {#if isAwaitingPayment && currentMembership}
      <form {...retryPayment.preflight(retryPaymentSchema)} class="flex-1">
        <input {...retryPayment.fields.memberId.as("hidden", currentMembership.unique_id)} />
        <Button type="submit" class="w-full" disabled={!!retryPayment.pending}>
          {#if retryPayment.pending}
            {$LL.common.loading()}
          {:else}
            {$LL.dashboard.completePayment()}
          {/if}
        </Button>
      </form>
    {/if}
    {#if showQrButton && qrToken}
      <MemberQrModal token={qrToken} {userName} class="flex-1" />
    {/if}
    {#if purchaseAction}
      <Button variant={purchaseAction.variant} href={route("/[locale=locale]/new", { locale: $locale })} class="flex-1">
        {purchaseAction.label}
      </Button>
    {/if}
    {#if memberships.length > 0}
      <Button variant="outline" href={route("/[locale=locale]/membership", { locale: $locale })} class="flex-1">
        {$LL.dashboard.viewAll()}
      </Button>
    {/if}
  </Card.Footer>
</Card.Root>
