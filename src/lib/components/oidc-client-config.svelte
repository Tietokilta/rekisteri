<script lang="ts">
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import Lock from "@lucide/svelte/icons/lock";
  import ScopeIcon from "#lib/components/oidc-icon.svelte";
  import { OPENID_CLAIMS, OIDC_SCOPES, OPTIONAL_CLAIMS } from "#lib/shared/oidc.js";

  let {
    scopes = $bindable([]),
    claimsName,
    testIdPrefix = "scope_claim",
  }: {
    scopes: string[];
    /** Form-scoped name of the remote form's `idTokenClaims` array field */
    claimsName: string;
    testIdPrefix?: string;
  } = $props();

  const oidcAdmin = $derived($LL.admin.settings.oidc);
  const currentLang = $derived($locale === "fi" ? "fi" : "en");

  function setScope(scopeKey: string, enabled: boolean) {
    if (enabled) {
      if (!scopes.includes(scopeKey)) scopes = [...scopes, scopeKey];
    } else {
      scopes = scopes.filter((item) => item !== scopeKey);
    }
  }
</script>

<div>
  <p class="mb-1 text-sm font-medium">{oidcAdmin.claims()}</p>

  <div class="space-y-4">
    <!-- Mandatory Protocol Claims Banner -->
    <div class="space-y-2.5 rounded-lg border border-orange-500/30 bg-orange-500/5 p-3.5 text-sm">
      <input type="hidden" name={claimsName} value="openid" />
      <div class="flex items-center justify-between gap-2 font-semibold text-orange-900 dark:text-orange-300">
        <div class="flex items-center gap-1.5">
          <ScopeIcon scopeId="openid" class="size-3.5 shrink-0 text-orange-600 dark:text-orange-400" />
          {oidcAdmin.form.openidClaims()}
        </div>
        <Badge variant="secondary" class="bg-orange-500/15 text-[10px] text-orange-700 dark:text-orange-300">
          <Lock />
          {$LL.common.required()}
        </Badge>
      </div>
      <div class="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
        {#each OPENID_CLAIMS as claim (claim.key)}
          <div
            class="flex items-center justify-between gap-2 rounded-md border border-orange-500/20 bg-background/60 p-2 text-xs"
          >
            <span class="truncate font-medium">{claim.title[currentLang]}</span>
            <Badge
              variant="secondary"
              class="bg-orange-500/15 px-1.5 py-0.5 font-mono text-[10px] text-orange-700 dark:text-orange-300"
            >
              {claim.key}
            </Badge>
          </div>
        {/each}
      </div>
    </div>

    <!-- Scopes -->
    {#each OIDC_SCOPES.filter((c) => c.key !== "openid") as scope (scope.key)}
      {const scopeClaims = $derived(OPTIONAL_CLAIMS.filter((c) => c.scope === scope.key))}
      {const enabled = $derived(scopes.includes(scope.key))}

      <label
        class="flex cursor-pointer flex-col gap-2 rounded-lg border p-2.5 transition-colors hover:bg-accent/40 {enabled
          ? 'border-primary/40 bg-primary/5'
          : 'border-border/60 bg-background'}"
      >
        <div
          class="flex items-center justify-between border-b pb-2 {enabled ? 'border-primary/30' : 'border-border/60'}"
        >
          <div class="flex items-center gap-2">
            <ScopeIcon scopeId={scope.key} class="size-3.5 shrink-0 text-muted-foreground" />
            <span class="text-sm font-medium">{scope.title[currentLang]}</span>
          </div>

          <Checkbox
            data-testid={`${testIdPrefix}_${scope.key}`}
            checked={enabled}
            onCheckedChange={(checked) => setScope(scope.key, checked)}
          />
        </div>

        <div class="flex flex-wrap gap-2">
          {#each scopeClaims as claim (claim.key)}
            <Badge variant="secondary" class="bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] text-primary">
              {claim.key}
            </Badge>
          {/each}
        </div>
      </label>
    {/each}
  </div>

  <!-- Hidden inputs for active claims form submit -->
  {#each scopes as s (s)}
    <input type="hidden" name={claimsName} value={s} />
  {/each}
</div>
