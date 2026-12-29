<script lang="ts">
  import type { PageData } from "./$types";
  import { afterNavigate } from "$app/navigation";
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import ShieldKeyhole from "@lucide/svelte/icons/shield-keyhole";
  import ScopeIcon from "#lib/components/oidc-icon.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Label } from "#lib/components/ui/label/index.js";
  import { signIn } from "../../../[locale=locale]/(public)/sign-in/data.remote";
  import { signInSchema } from "../../../[locale=locale]/(public)/sign-in/schema";

  import { OIDC_SCOPES } from "#lib/shared/oidc.js";
  import { route } from "#lib/ROUTES.js";
  import { formatDisplayName } from "#lib/utils.js";

  let { data }: { data: PageData } = $props();

  // The response headers allow this page's forms to redirect to the client app (CSP form-action).
  // After a client-side navigation (e.g. returning from sign-in) the browser still enforces the
  // previous page's policy, so load the page fully.
  afterNavigate(({ type, shallow }) => {
    if (shallow && type === "goto") return;
    if (type !== "enter") location.reload();
  });
  const textLocale = $derived($locale === "fi" ? "fi" : "en");
  const sharingLabels = $derived({
    now: $LL.oidc.consent.groupsNow(),
    later: $LL.oidc.consent.groupsLater(),
    restored: $LL.oidc.consent.groupsRestored(),
  });
</script>

<svelte:head>
  <title>{$LL.app.title()} - {$LL.oidc.consent.title()}</title>
</svelte:head>

<div class="my-auto flex w-full items-center justify-center p-4 py-8">
  <div class="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-md sm:p-8">
    <!-- Header -->
    <div class="flex shrink-0 flex-col items-center text-center">
      <div class="flex size-12 items-center justify-center rounded-2xl bg-emerald-500/20 text-primary">
        <ShieldKeyhole class="size-6 text-emerald-500" />
      </div>
      <h1 class="mt-2 text-lg font-bold tracking-tight text-foreground sm:text-xl">
        {data.client.name}
      </h1>
      <p class="mt-2 text-xs text-muted-foreground">
        {$LL.oidc.consent.introduction()}
      </p>
    </div>

    <!-- User Info Card or Sign-in form -->
    {#if data.user}
      <div
        class="mt-4 flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-border/80 bg-muted/40 p-3"
      >
        <div class="min-w-0 flex-auto text-xs wrap-anywhere">
          <p class="font-medium text-foreground">
            {formatDisplayName(data.user)}
          </p>
          <p class="text-muted-foreground">{data.user.email}</p>
        </div>

        <form method="POST" action="?/switchAccount">
          <Button type="submit" variant="ghost" size="sm" class="-mx-2 h-8 px-2 text-xs">
            {$LL.oidc.consent.switchAccount()}
          </Button>
        </form>
      </div>
    {:else if data.reauthRequired}
      <form
        method="POST"
        action="?/switchAccount"
        class="mt-4 space-y-3 rounded-xl border border-border/80 bg-muted/30 p-4 text-center"
        data-testid="oidc-reauth"
      >
        <p class="text-sm text-foreground">{$LL.oidc.consent.reauthRequired()}</p>
        <Button type="submit" class="w-full">{$LL.oidc.consent.signInAgain()}</Button>
      </form>
    {:else}
      <div class="mt-4 space-y-3 rounded-xl border border-border/80 bg-muted/30 p-4">
        <div class="text-center">
          <h2 class="text-base font-semibold text-foreground">{$LL.auth.signInOrCreateAccount()}</h2>
          <p class="mt-0.5 text-xs text-muted-foreground">{$LL.auth.signInDescription()}</p>
        </div>

        <form {...signIn.preflight(signInSchema)} class="flex flex-col gap-3">
          <div>
            <Label for="email" class="mb-1 block text-xs font-medium text-foreground">{$LL.auth.email()}</Label>
            <Input
              {...signIn.fields.email.as("email")}
              id="email"
              autocomplete="email"
              autocapitalize="none"
              autocorrect="off"
              placeholder="member@kilta.fi"
              required
              class="w-full"
            />
          </div>
          <Button type="submit" disabled={!!signIn.pending} class="w-full">
            {$LL.auth.continue()}
          </Button>
        </form>

        {#each signIn.fields.allIssues() as issue, i (i)}
          <p class="text-center text-xs text-red-600">{issue.message}</p>
        {/each}
      </div>
    {/if}

    {#if data.user && data.denial}
      <div
        class="mt-4 space-y-4"
        data-testid={data.denial === "membership" ? "oidc-members-only" : "oidc-role-required"}
      >
        <p class="rounded-xl border border-border/80 bg-muted/30 p-4 text-center text-sm text-foreground">
          {data.denial === "membership" ? $LL.oidc.consent.membersOnly() : $LL.oidc.consent.groupRequired()}
        </p>
        <div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="submit" form="deny-form" variant="outline" class="w-full sm:w-auto">
            {$LL.common.cancel()}
          </Button>
          {#if data.denial === "membership"}
            <Button href={route("/[locale=locale]/new", { locale: $locale })} class="w-full sm:w-auto">
              {$LL.oidc.consent.getMembership()}
            </Button>
          {/if}
        </div>
      </div>

      <form id="deny-form" method="POST" action="?/deny" class="hidden"></form>
    {:else if data.user}
      <form method="POST" action="?/accept" class="mt-4 flex min-h-0 flex-1 flex-col justify-between space-y-4">
        <input type="hidden" name="selection" value={data.selection} />
        <section>
          <h2 class="text-base font-bold">{$LL.oidc.consent.requestedPermissions()}</h2>
          <div class="mt-2 divide-y rounded-xl border px-3">
            {#each OIDC_SCOPES.filter((item) => data.scopes.includes(item.key)) as item (item.key)}
              <div class="flex items-start gap-3 py-3">
                <ScopeIcon scopeId={item.key} class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div class="min-w-0 flex-1">
                  <h3 class="text-sm font-semibold">
                    {item.key === "openid" ? $LL.oidc.consent.accountId() : item.title[textLocale]}
                  </h3>
                  {#if item.key === "groups"}
                    {#if data.groups.length}
                      <p class="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {$LL.oidc.consent.groupSharing()}
                      </p>
                      {#each Object.entries(sharingLabels) as [sharing, label] (sharing)}
                        {const groups = $derived(data.groups.filter((group) => group.sharing === sharing))}
                        {#if groups.length}
                          <p class="mt-3 text-xs font-medium">{label}</p>
                          <ul aria-label={label} class="mt-1 flex flex-wrap gap-1">
                            {#each groups as group (group.slug)}
                              <li class="max-w-full">
                                <Badge
                                  variant={sharing === "now" ? "secondary" : "outline"}
                                  class="max-w-full wrap-anywhere whitespace-normal"
                                >
                                  {group.name}
                                </Badge>
                              </li>
                            {/each}
                          </ul>
                        {:else if sharing === "now"}
                          <p class="mt-2 text-xs">{$LL.oidc.consent.noGroupsNow()}</p>
                        {/if}
                      {/each}
                    {:else}
                      <p class="mt-1 text-xs text-muted-foreground">{$LL.oidc.consent.noGroupsSelected()}</p>
                    {/if}
                  {/if}
                </div>
              </div>
            {/each}
          </div>
        </section>

        <!-- Action Buttons (Accept All / Deny All) -->
        <div class="flex shrink-0 flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="submit" form="deny-form" variant="outline" class="w-full sm:w-auto">
            {$LL.oidc.consent.deny()}
          </Button>
          <Button type="submit" class="w-full sm:w-auto">
            {$LL.oidc.consent.allowAccess()}
          </Button>
        </div>
      </form>

      <form id="deny-form" method="POST" action="?/deny" class="hidden"></form>
    {/if}
  </div>
</div>
