<script lang="ts">
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { refreshAll } from "$app/navigation";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import * as Empty from "#lib/components/ui/empty/index.js";
  import AppWindow from "@lucide/svelte/icons/app-window";
  import AdminPageHeader from "#lib/components/admin-page-header.svelte";
  import * as AlertDialog from "#lib/components/ui/alert-dialog/index.js";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import { toast } from "svelte-sonner";
  import type { PageData } from "./$types";

  import {
    createOidcClient,
    updateOidcClient,
    deleteOidcClient,
    regenerateOidcClientSecret,
  } from "../settings/data.remote";
  import {
    createOidcClientSchema,
    updateOidcClientSchema,
    deleteOidcClientSchema,
    regenerateOidcClientSecretSchema,
  } from "../settings/schema";

  import Trash2 from "@lucide/svelte/icons/trash-2";
  import Edit3 from "@lucide/svelte/icons/edit-3";
  import Copy from "@lucide/svelte/icons/copy";
  import Key from "@lucide/svelte/icons/key";
  import Info from "@lucide/svelte/icons/info";
  import ExternalLink from "@lucide/svelte/icons/external-link";
  import RotateCcwKey from "@lucide/svelte/icons/rotate-ccw-key";
  import IdCardLanyard from "@lucide/svelte/icons/id-card-lanyard";
  import Binary from "@lucide/svelte/icons/binary";
  import ArrowRight from "@lucide/svelte/icons/arrow-right";
  import CloudSync from "@lucide/svelte/icons/cloud-sync";
  import { browser } from "$app/env";
  import OidcClientConfig from "#lib/components/oidc-client-config.svelte";
  import { OPENID_CLAIM_KEYS } from "#lib/shared/oidc.js";
  import { getClaimsForScopes } from "#lib/utils.js";

  let { data }: { data: PageData } = $props();

  const oidcAdmin = $derived($LL.admin.settings.oidc);

  // OIDC modal / form state
  let showCreateOidcModal = $state(false);
  let editingOidcClient = $state<{
    id: string;
    name: string;
    redirectUris: string;
    scopes: string[];
    version: string;
    requiredGroupIds: string[] | null;
    sharedGroupIds: string[];
    requireActiveMembership: boolean;
  } | null>(null);

  let newCreatedSecret = $state<string | null>(null);

  function copyToClipboard(text: string) {
    navigator.clipboard.writeText(text);
    toast.success(oidcAdmin.toast.copiedToClipboard());
  }

  const sortedOidcClients = $derived(
    data.oidcClients.toSorted((a, b) => a.name.localeCompare(b.name, $locale, { sensitivity: "base" })),
  );

  let restrictGroups = $state(false);
  let required = $state<string[]>([]);
  const missingSelection = $derived(restrictGroups && !required.length);

  const defaultCreateScopes = ["profile", "email", "membership"];
  let createAllowedScopes = $state<string[]>([...defaultCreateScopes]);
  const origin = browser ? location.origin : "";
  const endpoints = $derived([
    {
      label: oidcAdmin.endpoints.discovery(),
      url: `${origin}/.well-known/openid-configuration`,
    },
    { label: oidcAdmin.endpoints.authorization(), url: `${origin}/oidc/authorize` },
    { label: oidcAdmin.endpoints.token(), url: `${origin}/oidc/token` },
    { label: oidcAdmin.endpoints.userinfo(), url: `${origin}/oidc/userinfo` },
    { label: oidcAdmin.endpoints.jwks(), url: `${origin}/oidc/jwks` },
    { label: oidcAdmin.endpoints.logout(), url: `${origin}/oidc/logout` },
  ]);
  let showInfoModal = $state(false);
  let deletingClient = $state<{ id: string; name: string } | null>(null);
  let regeneratingClient = $state<{ id: string; name: string } | null>(null);
  let regeneratedSecret = $state<string | null>(null);

  // The create dialog's form is keyed on the open state, so it mounts on every open, even
  // during the close animation. Start it from the defaults, and reset the form so the
  // remote form also drops its input and issues from the last submission.
  function resetCreateForm(form: HTMLFormElement) {
    restrictGroups = false;
    required = [];
    createAllowedScopes = [...defaultCreateScopes];
    form.reset();
  }
</script>

{#snippet newApplication()}
  <Button type="button" onclick={() => (showCreateOidcModal = true)}>{oidcAdmin.newClient()}</Button>
{/snippet}

<main class="container mx-auto max-w-[1400px] px-4 py-6">
  {#snippet groupList(fieldName: string, selected: string[], signIn = false)}
    <div class="max-h-52 overflow-y-auto rounded-md border">
      {#each data.groups.filter((group) => !group.archivedAt || selected.includes(group.id)) as group (group.id)}
        <label class="flex min-h-10 items-center gap-2 px-3 py-1 text-sm hover:bg-muted/50">
          {#if signIn}
            <input type="checkbox" name={fieldName} value={group.id} bind:group={required} />
          {:else}
            <input type="checkbox" name={fieldName} value={group.id} checked={selected.includes(group.id)} />
          {/if}
          <span class="min-w-0 wrap-anywhere">
            {group.displayName} <code class="text-xs text-muted-foreground">{group.slug}</code>
          </span>
          {#if group.archivedAt}<Badge variant="secondary">{$LL.admin.groups.archived()}</Badge>{/if}
        </label>
      {:else}
        <p class="p-3 text-sm">{$LL.admin.groups.empty()}</p>
      {/each}
    </div>
  {/snippet}
  {#snippet signInRules(
    membersName: string,
    restrictName: string,
    groupsName: string,
    membersOnly: boolean,
    selected: string[],
  )}
    <fieldset class="space-y-2 text-sm">
      <legend class="font-medium">{oidcAdmin.form.signInRules()}</legend>
      <label class="flex items-start gap-2 text-xs">
        <Checkbox name={membersName} checked={membersOnly} class="mt-0.5" />
        <span>
          <span class="font-medium text-foreground">{oidcAdmin.form.membersOnly()}</span>
          <span class="block text-muted-foreground">{oidcAdmin.form.membersOnlyDescription()}</span>
        </span>
      </label>
      <label class="flex items-center gap-2 text-xs font-medium">
        <Checkbox name={restrictName} bind:checked={restrictGroups} />
        {oidcAdmin.form.requireGroup()}
      </label>
      {#if restrictGroups}
        <p class="text-xs text-muted-foreground">{oidcAdmin.form.groupHint()}</p>
        {@render groupList(groupsName, selected, true)}
      {/if}
    </fieldset>
  {/snippet}
  <AdminPageHeader title={oidcAdmin.title()} description={oidcAdmin.description()}>
    {#snippet actions()}
      <Button type="button" variant="outline" onclick={() => (showInfoModal = true)}>
        {oidcAdmin.endpoints.button()}
      </Button>
      {#if data.canWrite && sortedOidcClients.length}
        {@render newApplication()}
      {/if}
    {/snippet}
  </AdminPageHeader>
  <div class={sortedOidcClients.length ? "rounded-xl border border-border/60 bg-card p-5 shadow-xs" : undefined}>
    <!-- Create New Application Form / Popup Modal -->
    <AlertDialog.Root open={showCreateOidcModal} onOpenChange={(open) => (showCreateOidcModal = open)}>
      <AlertDialog.Content class="max-h-[85vh] overflow-y-auto p-6 sm:max-w-2xl">
        {#key showCreateOidcModal}
          {#if showCreateOidcModal}
            <form
              {...createOidcClient.preflight(createOidcClientSchema).enhance(async ({ submit }) => {
                await submit();
                if (!createOidcClient.result?.success) {
                  return;
                }

                if (createOidcClient.result.clientSecret) {
                  newCreatedSecret = createOidcClient.result.clientSecret;
                }
                showCreateOidcModal = false;
                await refreshAll();
                toast.success(oidcAdmin.toast.createSuccess());
              })}
              {@attach resetCreateForm}
              class="space-y-4"
            >
              <div class="flex items-center justify-between border-b border-border/60 pb-3">
                <AlertDialog.Title class="text-base font-semibold text-foreground">
                  {oidcAdmin.form.createTitle()}
                </AlertDialog.Title>
                <div class="flex items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onclick={() => (showCreateOidcModal = false)}>
                    {$LL.common.cancel()}
                  </Button>
                  <Button type="submit" size="sm" disabled={missingSelection || !!createOidcClient.pending}>
                    {$LL.common.create()}
                  </Button>
                </div>
              </div>

              <div>
                <label for="create-app-name" class="block text-xs font-medium text-foreground">
                  {oidcAdmin.form.applicationName()}
                </label>
                <Input
                  type="text"
                  id="create-app-name"
                  name={createOidcClient.fields.name.as("text").name}
                  placeholder={oidcAdmin.form.applicationNamePlaceholder()}
                  class="mt-1"
                  required
                />
                {#if createOidcClient.fields.name.issues()?.length}
                  <p class="mt-1 text-xs text-destructive">{createOidcClient.fields.name.issues()?.[0]?.message}</p>
                {/if}
              </div>

              <div>
                <label for="create-redirect-uris" class="block text-xs font-medium text-foreground">
                  {oidcAdmin.redirectUris()}
                  {$LL.common.onePerLine()}
                </label>
                <textarea
                  id="create-redirect-uris"
                  name={createOidcClient.fields.redirectUris.as("text").name}
                  rows={3}
                  placeholder={oidcAdmin.form.redirectUrisPlaceholder()}
                  class="mt-1 flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  required></textarea>
                {#if createOidcClient.fields.redirectUris.issues()?.length}
                  <p class="mt-1 text-xs text-destructive">
                    {createOidcClient.fields.redirectUris.issues()?.[0]?.message}
                  </p>
                {/if}
              </div>

              {@render signInRules(
                createOidcClient.fields.requireActiveMembership.as("checkbox").name,
                createOidcClient.fields.restrictGroups.as("checkbox").name,
                createOidcClient.fields.requiredGroupIds.as("checkbox", "group").name,
                false,
                [],
              )}

              <!-- Configurable Scopes Section -->
              <OidcClientConfig
                bind:scopes={createAllowedScopes}
                claimsName={createOidcClient.fields.idTokenClaims.as("checkbox", "openid").name}
                testIdPrefix="scope_category_create"
              />
              {#if createAllowedScopes.includes("groups")}
                <fieldset class="space-y-2">
                  <legend class="text-sm font-medium">{oidcAdmin.form.shareGroups()}</legend>
                  {@render groupList(createOidcClient.fields.sharedGroupIds.as("checkbox", "group").name, [])}
                </fieldset>
              {/if}
            </form>
          {/if}
        {/key}
      </AlertDialog.Content>
    </AlertDialog.Root>

    <!-- Edit Application Form / Popup Modal -->
    <AlertDialog.Root
      open={!!editingOidcClient}
      onOpenChange={(open) => {
        if (!open) editingOidcClient = null;
      }}
    >
      {#if editingOidcClient}
        <AlertDialog.Content class="max-h-[85vh] overflow-y-auto p-6 sm:max-w-2xl">
          <form
            {...updateOidcClient.preflight(updateOidcClientSchema).enhance(async ({ submit }) => {
              await submit();
              if (!updateOidcClient.result?.success) {
                return;
              }

              editingOidcClient = null;
              await refreshAll();
              toast.success(oidcAdmin.toast.updateSuccess());
            })}
            class="space-y-4"
          >
            <input {...updateOidcClient.fields.id.as("hidden", editingOidcClient.id)} />
            <input {...updateOidcClient.fields.version.as("hidden", editingOidcClient.version)} />
            {#each updateOidcClient.fields.issues() ?? [] as issue, i (i)}
              <p class="text-sm text-destructive">{issue.message}</p>
            {/each}

            <div class="flex items-center justify-between border-b border-border/60 pb-3">
              <AlertDialog.Title class="text-base font-semibold text-foreground">
                {oidcAdmin.form.editTitle({ name: editingOidcClient.name })}
              </AlertDialog.Title>
              <div class="flex items-center gap-2">
                <Button type="button" variant="outline" size="sm" onclick={() => (editingOidcClient = null)}>
                  {$LL.common.cancel()}
                </Button>
                <Button type="submit" size="sm" disabled={missingSelection || !!updateOidcClient.pending}>
                  {$LL.common.save()}
                </Button>
              </div>
            </div>

            <div>
              <label for="edit-name" class="text-xs font-medium text-foreground">
                {oidcAdmin.form.applicationName()}
              </label>
              <Input
                id="edit-name"
                name={updateOidcClient.fields.name.as("text").name}
                type="text"
                bind:value={editingOidcClient.name}
                required
                class="mt-1"
              />
            </div>

            <div>
              <label for="edit-redirect-uris" class="text-xs font-medium text-foreground">
                {oidcAdmin.redirectUris()}
                {$LL.common.onePerLine()}
              </label>
              <textarea
                id="edit-redirect-uris"
                name={updateOidcClient.fields.redirectUris.as("text").name}
                rows={3}
                bind:value={editingOidcClient.redirectUris}
                class="mt-1 flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                required></textarea>
              {#if updateOidcClient.fields.redirectUris.issues()?.length}
                <p class="mt-1 text-xs text-destructive">
                  {updateOidcClient.fields.redirectUris.issues()?.[0]?.message}
                </p>
              {/if}
            </div>

            {@render signInRules(
              updateOidcClient.fields.requireActiveMembership.as("checkbox").name,
              updateOidcClient.fields.restrictGroups.as("checkbox").name,
              updateOidcClient.fields.requiredGroupIds.as("checkbox", "group").name,
              editingOidcClient.requireActiveMembership,
              editingOidcClient.requiredGroupIds ?? [],
            )}

            <!-- Configurable Scopes Section -->
            <OidcClientConfig
              bind:scopes={editingOidcClient.scopes}
              claimsName={updateOidcClient.fields.idTokenClaims.as("checkbox", "openid").name}
              testIdPrefix="scope_category_edit"
            />
            {#if editingOidcClient.scopes.includes("groups")}
              <fieldset class="space-y-2">
                <legend class="text-sm font-medium">{oidcAdmin.form.shareGroups()}</legend>
                {@render groupList(
                  updateOidcClient.fields.sharedGroupIds.as("checkbox", "group").name,
                  editingOidcClient.sharedGroupIds,
                )}
              </fieldset>
            {/if}
          </form>
        </AlertDialog.Content>
      {/if}
    </AlertDialog.Root>

    <!-- Registered Clients List -->
    <div class="space-y-3">
      {#each sortedOidcClients as client (client.clientId)}
        <div
          class="rounded-xl border border-border bg-card p-4 transition-all hover:border-border/80"
          data-testid={`oidc-client-row-${client.clientId}`}
        >
          <div class="flex flex-col">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="flex flex-wrap gap-3">
                <h2 class="font-semibold text-foreground">{client.name}</h2>
                <div class="flex flex-wrap items-center gap-1.5">
                  <Badge
                    variant="outline"
                    class="gap-1 border-blue-500/30 bg-blue-500/10 font-mono text-[10px] text-blue-700 dark:text-blue-300"
                  >
                    <Binary class="size-3" />
                    <span>{client.type}</span>
                  </Badge>
                  {#if client.requireActiveMembership}
                    <Badge variant="outline" class="text-[10px]">{oidcAdmin.form.membersOnly()}</Badge>
                  {/if}

                  <ArrowRight class="size-3 shrink-0 text-muted-foreground/70" />

                  <Badge
                    variant="outline"
                    class="gap-1 border-primary/30 bg-primary/10 font-mono text-[10px] text-primary"
                  >
                    <IdCardLanyard class="size-3" />
                    <span>id_token</span>
                  </Badge>

                  {#if client.scopes?.includes("offline_access")}
                    <Badge
                      variant="outline"
                      class="gap-1 border-primary/30 bg-primary/10 font-mono text-[10px] text-primary"
                    >
                      <CloudSync class="size-3" />
                      <span>refresh_token</span>
                    </Badge>
                  {/if}
                </div>
              </div>

              <div class="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  title={oidcAdmin.secret.regenerate()}
                  onclick={() => {
                    regeneratedSecret = null;
                    regeneratingClient = { id: client.clientId, name: client.name };
                  }}
                  disabled={!data.canWrite}
                  class="h-8"
                >
                  <RotateCcwKey class="size-3.5" />
                  <span class="sr-only">{oidcAdmin.secret.regenerate()}</span>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onclick={() => {
                    required = [...(client.requiredGroupIds ?? [])];
                    restrictGroups = client.requiredGroupIds !== null;
                    editingOidcClient = {
                      version: client.updatedAt.toISOString(),
                      requiredGroupIds: client.requiredGroupIds,
                      id: client.clientId,
                      name: client.name,
                      redirectUris: client.redirectUris.join("\n"),
                      scopes: [...client.scopes],
                      sharedGroupIds: client.sharedGroupIds,
                      requireActiveMembership: client.requireActiveMembership,
                    };
                  }}
                  disabled={!data.canWrite}
                  class="h-8"
                  title={$LL.common.edit()}
                >
                  <Edit3 class="size-3.5" />
                  <span class="sr-only">{$LL.common.edit()}</span>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onclick={() => (deletingClient = { id: client.clientId, name: client.name })}
                  disabled={!data.canWrite}
                  class="h-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                  title={$LL.common.delete()}
                >
                  <Trash2 class="size-3.5" />
                  <span class="sr-only">{$LL.common.delete()}</span>
                </Button>
              </div>
            </div>

            <div class="space-y-2">
              <div>
                <p class="text-[11px] font-medium text-muted-foreground">{oidcAdmin.clientId()}</p>
                <div class="flex flex-wrap items-center text-xs text-muted-foreground">
                  <div
                    class="flex items-center gap-1.5 rounded-md border border-border/60 bg-muted/20 px-2.5 py-1 font-mono text-xs"
                  >
                    <span class="text-foreground">{client.clientId}</span>
                    <button
                      type="button"
                      onclick={() => copyToClipboard(client.clientId)}
                      class="hover:text-foreground"
                    >
                      <Copy class="size-3" />
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <div class="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                  <span>{oidcAdmin.claims()}</span>
                </div>
                <div class="mt-1.5 flex flex-wrap gap-1">
                  {#each getClaimsForScopes(client.scopes) as claimKey (claimKey)}
                    {#if OPENID_CLAIM_KEYS.has(claimKey)}
                      <Badge
                        variant="secondary"
                        class="bg-orange-500/15 px-1.5 py-0.5 font-mono text-[10px] text-orange-700 dark:text-orange-300"
                      >
                        {claimKey}
                      </Badge>
                    {:else}
                      <Badge variant="secondary" class="bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] text-primary">
                        {claimKey}
                      </Badge>
                    {/if}
                  {/each}
                </div>
              </div>

              {#if client.requiredGroupIds}
                <div class="flex flex-wrap gap-1 text-xs">
                  <span class="text-muted-foreground">{oidcAdmin.form.selectedGroups()}</span>
                  {#each data.groups.filter((group) => client.requiredGroupIds?.includes(group.id)) as group (group.id)}
                    <Badge variant="secondary">
                      {group.displayName}{group.archivedAt ? " (" + $LL.admin.groups.archived() + ")" : ""}
                    </Badge>
                  {/each}
                </div>
              {/if}
              {#if client.scopes.includes("groups")}
                <div class="flex flex-wrap gap-1 text-xs">
                  <span class="text-muted-foreground">{$LL.nav.admin.groups()}</span>
                  {#each data.groups.filter((group) => client.sharedGroupIds.includes(group.id)) as group (group.id)}
                    <Badge variant="secondary">
                      {group.displayName}{group.archivedAt ? " (" + $LL.admin.groups.archived() + ")" : ""}
                    </Badge>
                  {:else}
                    <span>—</span>
                  {/each}
                </div>
              {/if}
              {#if client.type === "authorization_code" && client.redirectUris.length > 0}
                <div>
                  <p class="text-[11px] font-medium text-muted-foreground">{oidcAdmin.redirectUris()}:</p>
                  <div class="mt-1 flex flex-wrap gap-1.5">
                    {#each client.redirectUris as uri, idx (`uri-${uri}-${idx}`)}
                      <div
                        class="flex items-center gap-1.5 rounded-md border border-border/60 bg-muted/20 px-2.5 py-1 font-mono text-xs"
                      >
                        <span class="break-all text-foreground">{uri}</span>
                        <button
                          type="button"
                          onclick={() => copyToClipboard(uri)}
                          title={$LL.common.copyUri()}
                          class="shrink-0 text-muted-foreground transition-colors hover:text-foreground"
                        >
                          <Copy class="size-3" />
                        </button>
                      </div>
                    {/each}
                  </div>
                </div>
              {/if}
            </div>
          </div>
        </div>
      {:else}
        <Empty.Root class="border">
          <Empty.Header>
            <Empty.Media variant="icon"><AppWindow /></Empty.Media>
            <Empty.Title>{oidcAdmin.emptyState()}</Empty.Title>
          </Empty.Header>
          {#if data.canWrite}
            <Empty.Content>{@render newApplication()}</Empty.Content>
          {/if}
        </Empty.Root>
      {/each}
    </div>
  </div>
</main>

<!-- Regenerate Secret Confirmation & Display Modal -->
<AlertDialog.Root
  open={!!regeneratingClient}
  onOpenChange={(open) => {
    if (open) return;
    regeneratingClient = null;
    regeneratedSecret = null;
  }}
>
  {#if regeneratingClient}
    <AlertDialog.Content class="sm:max-w-md">
      {#if !regeneratedSecret}
        <!-- Confirmation Step -->
        <AlertDialog.Header>
          <AlertDialog.Title class="flex items-center gap-2">
            <RotateCcwKey class="size-5 text-amber-500" />
            <span>{oidcAdmin.secret.regenerateTitle()}</span>
          </AlertDialog.Title>
          <AlertDialog.Description class="text-xs leading-relaxed">
            <p class="mb-2 text-sm font-medium text-amber-500">{regeneratingClient.name}</p>
            <p>{oidcAdmin.secret.regenerateWarning()}</p>
          </AlertDialog.Description>
        </AlertDialog.Header>

        <form
          {...regenerateOidcClientSecret
            .for(regeneratingClient.id)
            .preflight(regenerateOidcClientSecretSchema)
            .enhance(async ({ submit }) => {
              const targetClientId = regeneratingClient?.id;
              if (!targetClientId) return;
              await submit();
              const res = regenerateOidcClientSecret.for(targetClientId).result;
              if (!(res?.success && res.clientSecret)) {
                return;
              }

              regeneratedSecret = res.clientSecret;
              await refreshAll();
              toast.success(oidcAdmin.toast.newSecret());
            })}
        >
          <input
            {...regenerateOidcClientSecret.for(regeneratingClient.id).fields.id.as("hidden", regeneratingClient.id)}
          />
          <AlertDialog.Footer class="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onclick={() => {
                regeneratingClient = null;
                regeneratedSecret = null;
              }}
            >
              {$LL.common.cancel()}
            </Button>
            <Button
              type="submit"
              size="sm"
              variant="destructive"
              disabled={!!regenerateOidcClientSecret.for(regeneratingClient.id).pending}
              class="bg-amber-500 hover:bg-amber-500/90"
            >
              <RotateCcwKey class="mr-1 size-3.5" />
              <span>{oidcAdmin.secret.regenerate()}</span>
            </Button>
          </AlertDialog.Footer>
        </form>
      {:else}
        <!-- New Secret Display Step -->
        <AlertDialog.Header>
          <AlertDialog.Title class="flex items-center gap-2 text-green-700 dark:text-green-400">
            <Key class="size-5" />
            <span>{oidcAdmin.secret.newTitle()}</span>
          </AlertDialog.Title>
          <AlertDialog.Description class="pt-2 text-xs leading-relaxed">
            {oidcAdmin.secret.newDescription()}
          </AlertDialog.Description>
        </AlertDialog.Header>

        <div class="flex items-center gap-2">
          <code
            class="flex-1 rounded border border-border bg-background px-3 py-1.5 font-mono text-xs font-semibold break-all text-foreground select-all"
          >
            {regeneratedSecret}
          </code>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onclick={() => regeneratedSecret && copyToClipboard(regeneratedSecret)}
            class="h-8 shrink-0 gap-1.5 px-2.5"
          >
            <Copy class="size-3.5" />
          </Button>
        </div>

        <AlertDialog.Footer class="flex justify-end">
          <Button
            type="button"
            size="sm"
            onclick={() => {
              regeneratingClient = null;
              regeneratedSecret = null;
            }}
          >
            {$LL.common.done()}
          </Button>
        </AlertDialog.Footer>
      {/if}
    </AlertDialog.Content>
  {/if}
</AlertDialog.Root>

<!-- New Client Secret Display Modal -->
<AlertDialog.Root
  open={!!newCreatedSecret}
  onOpenChange={(open) => {
    if (!open) newCreatedSecret = null;
  }}
>
  {#if newCreatedSecret}
    <AlertDialog.Content class="sm:max-w-md">
      <AlertDialog.Header>
        <AlertDialog.Title class="flex items-center gap-2 text-green-700 dark:text-green-400">
          <Key class="size-5" />
          <span>{oidcAdmin.secret.newTitle()}</span>
        </AlertDialog.Title>
        <AlertDialog.Description class="pt-2 text-xs leading-relaxed">
          {oidcAdmin.secret.newDescription()}
        </AlertDialog.Description>
      </AlertDialog.Header>

      <div class="flex items-center gap-2">
        <code
          class="flex-1 rounded border border-border bg-background px-3 py-1.5 font-mono text-xs font-semibold break-all text-foreground select-all"
        >
          {newCreatedSecret}
        </code>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onclick={() => newCreatedSecret && copyToClipboard(newCreatedSecret)}
          class="h-8 shrink-0 gap-1.5 px-2.5"
        >
          <Copy class="size-3.5" />
        </Button>
      </div>

      <AlertDialog.Footer class="flex justify-end">
        <Button
          type="button"
          size="sm"
          onclick={() => {
            newCreatedSecret = null;
          }}
        >
          {$LL.common.done()}
        </Button>
      </AlertDialog.Footer>
    </AlertDialog.Content>
  {/if}
</AlertDialog.Root>

<!-- Delete Client Confirmation Modal -->
<AlertDialog.Root
  open={!!deletingClient}
  onOpenChange={(open) => {
    if (!open) deletingClient = null;
  }}
>
  {#if deletingClient}
    <AlertDialog.Content class="sm:max-w-md">
      <AlertDialog.Header>
        <AlertDialog.Title class="flex items-center gap-2">
          <Trash2 class="size-5 text-destructive" />
          <span>{oidcAdmin.delete.title()}</span>
        </AlertDialog.Title>
        <AlertDialog.Description class="flex flex-col text-xs leading-relaxed">
          <p class="mb-2 text-sm font-medium text-destructive">{deletingClient.name}</p>
          <p>{oidcAdmin.delete.description()}</p>
        </AlertDialog.Description>
      </AlertDialog.Header>

      <form
        {...deleteOidcClient
          .for(deletingClient.id)
          .preflight(deleteOidcClientSchema)
          .enhance(async ({ submit }) => {
            await submit();
            deletingClient = null;
            await refreshAll();
            toast.success(oidcAdmin.toast.deleteSuccess());
          })}
      >
        <input {...deleteOidcClient.for(deletingClient.id).fields.id.as("hidden", deletingClient.id)} />
        <AlertDialog.Footer class="flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onclick={() => (deletingClient = null)}>
            {$LL.common.cancel()}
          </Button>
          <Button
            type="submit"
            size="sm"
            variant="destructive"
            disabled={!!deleteOidcClient.for(deletingClient.id).pending}
          >
            <Trash2 class="mr-1 size-3.5" />
            <span>{$LL.common.delete()}</span>
          </Button>
        </AlertDialog.Footer>
      </form>
    </AlertDialog.Content>
  {/if}
</AlertDialog.Root>

<!-- Endpoints Modal -->
<AlertDialog.Root open={showInfoModal} onOpenChange={(open) => (showInfoModal = open)}>
  <AlertDialog.Content class="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
    <AlertDialog.Header class="flex flex-row items-center justify-between">
      <div>
        <AlertDialog.Title class="flex items-center gap-2 text-base font-semibold">
          <Info class="size-5 text-primary" />
          <span>{oidcAdmin.endpoints.title()}</span>
        </AlertDialog.Title>
        <AlertDialog.Description class="text-xs">
          {oidcAdmin.endpoints.description()}
        </AlertDialog.Description>
      </div>

      <Button type="button" size="sm" variant="outline" onclick={() => (showInfoModal = false)}>
        {$LL.common.close()}
      </Button>
    </AlertDialog.Header>

    <div class="mt-4 space-y-3 text-xs">
      <div class="grid grid-cols-1 gap-2">
        {#each endpoints as ep (ep.url)}
          <div class="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/20 px-3 py-2">
            <div class="min-w-0 flex-1">
              <p class="font-medium text-foreground">{ep.label}</p>
              <code class="block truncate font-mono text-[11px] text-muted-foreground select-all">{ep.url}</code>
            </div>
            <div class="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onclick={() => browser && window.open(ep.url, "_blank")}
                class="h-7 px-2 text-muted-foreground hover:text-foreground"
                title={oidcAdmin.endpoints.openLink()}
              >
                <ExternalLink class="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onclick={() => copyToClipboard(ep.url)}
                class="h-7 px-2 text-muted-foreground hover:text-foreground"
                title={oidcAdmin.endpoints.copyLink()}
              >
                <Copy class="size-3.5" />
              </Button>
            </div>
          </div>
        {/each}
      </div>
    </div>
  </AlertDialog.Content>
</AlertDialog.Root>
