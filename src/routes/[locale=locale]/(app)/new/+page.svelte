<script lang="ts">
  import type { PageProps } from "./$types";
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { tick, untrack } from "svelte";
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { route } from "#lib/ROUTES.js";
  import * as Alert from "#lib/components/ui/alert/index.js";
  import * as Card from "#lib/components/ui/card/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import ProfileIncompleteCard from "#lib/components/profile-incomplete-card.svelte";
  import StudentEmailVerification from "#lib/components/student-email-verification.svelte";
  import PersonalEmailPrompt from "#lib/components/personal-email-prompt.svelte";
  import CircleAlert from "@lucide/svelte/icons/circle-alert";
  import ExternalLink from "@lucide/svelte/icons/external-link";
  import { payMembership } from "./data.remote";
  import { payMembershipSchema } from "./schema";
  import { getStripePriceMetadata } from "#lib/api/stripe.remote.js";
  import { formatMembershipPeriod, formatPrice } from "#lib/utils.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import { BLOCKING_MEMBER_STATUSES } from "#lib/shared/enums.js";
  import { PersistedState } from "runed";

  interface PurchaseFormState {
    membershipId: string;
    description: string;
  }

  const formPersist = new PersistedState<PurchaseFormState | null>("purchase-form-state", null, {
    storage: "session",
  });

  const { data }: PageProps = $props();

  const memberships = $derived(data.memberships);
  const availableMemberships = $derived(data.availableMemberships);
  // Only show memberships that have a Stripe price ID
  // Only block memberships that are active or pending - allow repurchasing cancelled/expired memberships
  const filteredMemberships = $derived(
    availableMemberships.filter(
      (a): a is typeof a & { stripePriceId: string } =>
        !!a.stripePriceId && memberships.every((b) => !(a.id === b.id && BLOCKING_MEMBER_STATUSES.has(b.status))),
    ),
  );

  const first = $derived(filteredMemberships[0]);
  const sharedPeriod = $derived(
    first &&
      filteredMemberships.every(
        (m) => m.startTime.getTime() === first.startTime.getTime() && m.endTime.getTime() === first.endTime.getTime(),
      )
      ? first
      : null,
  );

  // Check if profile is complete
  const isProfileComplete = $derived(Boolean(data.user.firstNames && data.user.lastName && data.user.homeMunicipality));

  let restored = $state(false);
  let requireStudentVerification = $derived(
    availableMemberships.find((e) => e.id === payMembership.fields.membershipId.value())?.requiresStudentVerification ??
      false,
  );
  const needsStudentEmail = $derived(requireStudentVerification && !data.hasValidAaltoEmail);
  let disableForm = $derived(needsStudentEmail || filteredMemberships.length === 0);

  const rulesUrl = $derived(page.data.customizations?.organizationRulesUrl?.[$locale]);

  // Reapply a link on Back as well as on mount. Editing the draft must not trigger a restore.
  $effect(() => {
    const saved = untrack(() => formPersist.current);
    const id = page.url.searchParams.has("membership") ? data.selectedMembershipId : saved?.membershipId;
    const selected = filteredMemberships.find((membership) => membership.id === id);
    void tick().then(() => {
      payMembership.fields.membershipId.set(selected?.id ?? "");
      payMembership.fields.description.set(selected && saved?.membershipId === selected.id ? saved.description : "");
      restored = true;
    });
  });

  $effect(() => {
    if (!restored) return;
    formPersist.current = {
      membershipId: payMembership.fields.membershipId.value() ?? "",
      description: payMembership.fields.description.value() ?? "",
    };
  });
</script>

<div class="container mx-auto max-w-2xl px-4 py-8">
  {#if data.needsPersonalEmail}
    <div class="mb-4">
      <PersonalEmailPrompt domain={data.user.email.split("@", 2)[1] ?? ""} />
    </div>
  {/if}
  {#if !isProfileComplete}
    <ProfileIncompleteCard next={route("/[locale=locale]/new", { locale: $locale })} />
  {:else}
    <Card.Root>
      <Card.Header>
        <Card.Title><h1>{$LL.membership.buy()}</h1></Card.Title>
        <Card.Description>
          {sharedPeriod
            ? $LL.join.period({ dates: formatMembershipPeriod(sharedPeriod, $locale) })
            : $LL.membership.select()}
        </Card.Description>
      </Card.Header>
      <!-- Show membership options when profile is complete -->
      <Card.Content>
        <form id="pay-membership-form" {...payMembership.preflight(payMembershipSchema)} class="flex flex-col gap-4">
          {#if filteredMemberships.length === 0}
            <Alert.Root>
              <CircleAlert class="h-4 w-4" />
              <Alert.Description>{$LL.membership.noAvailableMemberships()}</Alert.Description>
            </Alert.Root>
          {/if}
          <fieldset class="min-w-0 space-y-3">
            <legend class="sr-only">{$LL.membership.select()}</legend>
            {#each filteredMemberships as membership (membership.id)}
              {const typeName = $derived(
                $locale === "fi" ? membership.membershipType.name.fi : membership.membershipType.name.en,
              )}
              {const typeDescription = $derived(
                membership.membershipType.description
                  ? $locale === "fi"
                    ? membership.membershipType.description.fi
                    : membership.membershipType.description.en
                  : null,
              )}
              <label
                class="flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors focus-within:border-primary hover:border-primary has-checked:border-primary has-checked:bg-accent/50"
              >
                <input
                  {...payMembership.fields.membershipId.as("radio", membership.id)}
                  required
                  class="mt-1"
                  onchange={() => {
                    if (!page.url.searchParams.has("membership")) return;
                    const url = new URL(page.url.href);
                    url.searchParams.set("membership", membership.id);
                    void goto(url, { reset: false, replace: true, state: page.state });
                  }}
                />
                <div class="flex flex-col gap-1">
                  <span class="font-medium">
                    {typeName}
                    <svelte:boundary>
                      {const priceMetadata = $derived(await getStripePriceMetadata(membership.stripePriceId))}
                      ({formatPrice(priceMetadata.priceCents, priceMetadata.currency, $locale)})
                      {#snippet failed()}
                        <span class="font-normal text-muted-foreground">({$LL.membership.priceUnavailable()})</span>
                      {/snippet}
                    </svelte:boundary>
                  </span>
                  {#if !sharedPeriod}
                    <span class="text-sm text-muted-foreground">{formatMembershipPeriod(membership, $locale)}</span>
                  {/if}
                  {#if membership.willAutoApprove}
                    <span class="text-xs text-green-700 dark:text-green-400">{$LL.membership.willAutoApprove()}</span>
                  {:else}
                    <span class="text-xs text-muted-foreground">{$LL.membership.willRequireApproval()}</span>
                  {/if}
                  {#if typeDescription}
                    <span class="text-sm text-muted-foreground">{typeDescription}</span>
                  {/if}
                </div>
              </label>
            {/each}

            {#if rulesUrl}
              <a
                href={rulesUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground hover:underline"
              >
                <ExternalLink class="size-4" />
                {$LL.membership.moreInfoInBylaws()}
              </a>
            {/if}
          </fieldset>

          {#if payMembership.fields.membershipId.value()}
            <div class="space-y-2">
              <label for="description" class="text-sm font-medium">
                {$LL.membership.description()}
                {#if requireStudentVerification}
                  <span class="font-normal text-muted-foreground">({$LL.common.optional()})</span>
                {/if}
              </label>
              <Textarea
                id="description"
                {...payMembership.fields.description.as("text")}
                rows={3}
                required={!requireStudentVerification}
                placeholder={$LL.membership.descriptionPlaceholder()}
              />
            </div>
          {/if}
        </form>

        {#if requireStudentVerification}
          <div class="mt-4">
            <StudentEmailVerification
              domain="aalto.fi"
              verifiedEmail={data.validAaltoEmail}
              verifiedUntil={data.aaltoEmailExpiry ?? null}
              expiredEmail={data.expiredAaltoEmail}
              expiredAt={data.expiredAaltoEmail ? (data.aaltoEmailExpiry ?? null) : null}
              next={page.url.pathname + page.url.search}
            />
          </div>
        {/if}

        <!-- Outside the form so the verification above can use its own forms -->
        <Button
          type="submit"
          form="pay-membership-form"
          disabled={disableForm || !!payMembership.pending}
          aria-describedby={requireStudentVerification ? "buy-student-note" : undefined}
          class="mt-4 w-full"
        >
          {$LL.membership.buy()}
          {#if payMembership.fields.membershipId.value()}
            {const selectedMembership = $derived(
              availableMemberships.find((x) => x.id === payMembership.fields.membershipId.value()),
            )}
            {#if selectedMembership?.stripePriceId}
              <svelte:boundary>
                {const priceMetadata = $derived(await getStripePriceMetadata(selectedMembership.stripePriceId))}
                ({formatPrice(priceMetadata.priceCents, priceMetadata.currency, $locale)})
                {#snippet failed()}
                  <span>(-)</span>
                {/snippet}
              </svelte:boundary>
            {/if}
          {/if}
        </Button>
        <!-- Staff have aalto.fi addresses too, so buying is where the user declares they are a student -->
        {#if requireStudentVerification}
          <p id="buy-student-note" class="mt-2 text-sm text-muted-foreground">
            {needsStudentEmail
              ? $LL.membership.verifyStudentEmailToBuy({ domain: "aalto.fi" })
              : $LL.membership.studentDeclaration()}
          </p>
        {/if}
        {#each payMembership.fields.allIssues() as issue, i (i)}
          <p class="mt-2 text-sm text-destructive" role="alert" data-testid="pay-membership-error">{issue.message}</p>
        {/each}
      </Card.Content>
    </Card.Root>
  {/if}
</div>
