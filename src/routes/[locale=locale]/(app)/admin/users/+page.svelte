<script lang="ts">
  import type { PageProps } from "./$types";
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { formatDateTime } from "#lib/utils.js";
  import * as Table from "#lib/components/ui/table/index.js";
  import * as Select from "#lib/components/ui/select/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import AdminPageHeader from "#lib/components/admin-page-header.svelte";
  import * as Card from "#lib/components/ui/card/index.js";
  import * as Alert from "#lib/components/ui/alert/index.js";
  import Merge from "@lucide/svelte/icons/merge";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import X from "@lucide/svelte/icons/x";
  import AlertCircle from "@lucide/svelte/icons/alert-circle";
  import CheckCircle from "@lucide/svelte/icons/check-circle-2";
  import {
    updateUserRole,
    mergeUsers,
    mergeMeetingConflicts,
    mergeMembershipHistory,
    mergeAppUsage,
  } from "./data.remote";
  import MembershipYearStrip from "#lib/components/membership-year-strip.svelte";
  import {
    academicYearsCovered,
    findBlockingMergeConflicts,
    formatAcademicYear,
  } from "#lib/shared/membership-years.js";
  import { toast } from "svelte-sonner";
  import { refreshAll } from "$app/navigation";
  import { formatFullName, matchesSearchTokens } from "#lib/utils.js";
  import LegalName from "#lib/components/legal-name.svelte";
  import { ADMIN_ROLE_VALUES, type AdminRole } from "#lib/shared/enums.js";
  import * as Tooltip from "#lib/components/ui/tooltip/index.js";
  import { tick } from "svelte";
  import type { MergeSuggestion } from "#lib/server/merge-suggestions.js";
  import { mergeSuggestions } from "./suggestions.remote";
  import MergeSuggestions from "./merge-suggestions.svelte";
  import SuggestionSignals from "./suggestion-signals.svelte";

  const { data }: PageProps = $props();

  let searchQuery = $state("");
  let adminPage = $state(0);
  let userPage = $state(0);
  const pageSize = 50;

  // Merge users state
  type MergeStep = 1 | 2 | 3;
  let mergeModalOpen = $state(false);
  let mergeStep = $state<MergeStep>(1);
  let primaryUser = $state<(typeof data.users)[number] | null>(null);
  let secondaryUser = $state<(typeof data.users)[number] | null>(null);
  let secondarySearchQuery = $state("");
  let confirmPrimaryEmail = $state("");
  let confirmSecondaryEmail = $state("");
  let mergeInProgress = $state(false);

  function openMergeModal(user: (typeof data.users)[number]) {
    primaryUser = user;
    secondaryUser = null;
    secondarySearchQuery = "";
    confirmPrimaryEmail = "";
    confirmSecondaryEmail = "";
    mergeStep = 1;
    mergeModalOpen = true;
  }

  // Suggested merges (#314): only admins who can merge see them
  const suggestionsQuery = $derived(data.canWrite ? mergeSuggestions() : undefined);
  const usersById = $derived(new Map(data.users.map((u) => [u.id, u])));
  const suggestions = $derived(
    (suggestionsQuery?.current?.suggestions ?? []).filter(
      (s) => usersById.has(s.primaryUserId) && usersById.has(s.secondaryUserId),
    ),
  );
  const visibleSuggestions = $derived(
    suggestions.filter((s) =>
      [s.primaryUserId, s.secondaryUserId].some((id) => {
        const user = usersById.get(id);
        return user && matchesSearch(user);
      }),
    ),
  );

  /** Each user's suggested matches, as the other account of the pair. */
  const matchesByUser = $derived(
    Map.groupBy(
      suggestions.flatMap((suggestion) =>
        [
          [suggestion.primaryUserId, suggestion.secondaryUserId],
          [suggestion.secondaryUserId, suggestion.primaryUserId],
        ].flatMap(([self, other]) => {
          const user = usersById.get(other ?? "");
          return user ? [{ self, user, suggestion }] : [];
        }),
      ),
      (match) => match.self ?? "",
    ),
  );

  async function openSuggestedMerge(suggestion: MergeSuggestion) {
    const primary = usersById.get(suggestion.primaryUserId);
    const secondary = usersById.get(suggestion.secondaryUserId);
    if (!primary || !secondary) return;
    openMergeModal(primary);
    secondaryUser = secondary;
    mergeStep = 2;
    await tick();
    document.querySelector('[data-testid="merge-wizard"]')?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function closeMergeModal() {
    mergeModalOpen = false;
    primaryUser = null;
    secondaryUser = null;
    secondarySearchQuery = "";
    confirmPrimaryEmail = "";
    confirmSecondaryEmail = "";
    mergeStep = 1;
  }

  function nextStep() {
    if (mergeStep < 3) {
      mergeStep = (mergeStep + 1) as MergeStep;
    }
  }

  function previousStep() {
    if (mergeStep > 1) {
      mergeStep = (mergeStep - 1) as MergeStep;
    }
  }

  const availableSecondaryUsers = $derived(
    data.users.filter(
      (u) =>
        u.id !== primaryUser?.id &&
        matchesSearchTokens(secondarySearchQuery, [u.email, u.firstNames, u.preferredName, u.lastName]),
    ),
  );

  // Same arguments as the strip's query in step 2, so this reads the same cached result
  const mergeHistory = $derived(
    primaryUser && secondaryUser
      ? mergeMembershipHistory({ primaryUserId: primaryUser.id, secondaryUserId: secondaryUser.id })
      : undefined,
  );
  const mergeApps = $derived(
    primaryUser && secondaryUser
      ? mergeAppUsage({ primaryUserId: primaryUser.id, secondaryUserId: secondaryUser.id })
      : undefined,
  );
  // Wait for the strip and the app list before letting the admin on. If they fail to load, the server check still applies.
  const mergeBlocked = $derived(
    !mergeHistory ||
      mergeHistory.loading ||
      (!!mergeHistory.current &&
        findBlockingMergeConflicts(mergeHistory.current.primary, mergeHistory.current.secondary).length > 0) ||
      !mergeApps ||
      mergeApps.loading ||
      (!!mergeApps.current && mergeApps.current.primary.length > 0 && mergeApps.current.secondary.length > 0),
  );

  async function handleMerge() {
    if (!primaryUser || !secondaryUser) return;

    mergeInProgress = true;

    try {
      const result = await mergeUsers({
        primaryUserId: primaryUser.id,
        secondaryUserId: secondaryUser.id,
        confirmPrimaryEmail,
        confirmSecondaryEmail,
      });

      if (result.success) {
        toast.success($LL.admin.users.merge.success());
        closeMergeModal();
        // Refresh data to reflect changes
        await refreshAll();
      }
    } catch (err) {
      // Handle SvelteKit error responses
      let errorMessage = "Unknown error";
      if (err && typeof err === "object" && "error" in err) {
        const errorObj = err.error as { message?: string };
        errorMessage = errorObj.message ?? "Unknown error";
      } else if (err instanceof Error) {
        errorMessage = err.message;
      }
      toast.error(errorMessage);
    } finally {
      mergeInProgress = false;
    }
  }

  // Split users into admins (admin or readonly) and non-admins
  const admins = $derived(data.users.filter((u) => u.adminRole !== "none"));
  const regularUsers = $derived(data.users.filter((u) => u.adminRole === "none"));

  // Filter function
  function matchesSearch(user: (typeof data.users)[number]) {
    return matchesSearchTokens(searchQuery, [user.email, user.firstNames, user.preferredName, user.lastName, user.id]);
  }

  const filteredAdmins = $derived(admins.filter(matchesSearch));
  const filteredRegularUsers = $derived(regularUsers.filter(matchesSearch));

  // Pagination
  const paginatedAdmins = $derived(filteredAdmins.slice(adminPage * pageSize, (adminPage + 1) * pageSize));
  const paginatedRegularUsers = $derived(filteredRegularUsers.slice(userPage * pageSize, (userPage + 1) * pageSize));

  const totalAdminPages = $derived(Math.ceil(filteredAdmins.length / pageSize));
  const totalUserPages = $derived(Math.ceil(filteredRegularUsers.length / pageSize));

  // Reset pagination when search changes
  $effect(() => {
    void searchQuery;
    adminPage = 0;
    userPage = 0;
  });

  // Format last active date
  function formatLastActive(lastActiveAt: Date | null) {
    if (!lastActiveAt) return $LL.admin.users.table.never();
    return formatDateTime(lastActiveAt, $locale);
  }

  // Check if there's only one full admin (use total admins with 'admin' role, not filtered)
  const fullAdminCount = $derived(data.users.filter((u) => u.adminRole === "admin").length);

  function isAdminRole(value: string): value is AdminRole {
    return (ADMIN_ROLE_VALUES as readonly string[]).includes(value);
  }

  // Shared handler for role selector changes
  async function handleRoleChange(userId: string, currentRole: AdminRole, newRole: string) {
    if (!newRole || newRole === currentRole || !isAdminRole(newRole)) return;
    if (currentRole === "admin" && newRole !== "admin" && fullAdminCount <= 1) {
      toast.error($LL.admin.users.cannotDemoteLastAdmin());
      return;
    }
    try {
      await updateUserRole({ userId, role: newRole });
      await refreshAll();
    } catch {
      toast.error($LL.error.updateFailed());
    }
  }

  // Role display labels
  function getRoleLabel(role: AdminRole): string {
    switch (role) {
      case "admin":
        return $LL.admin.users.table.roleAdmin();
      case "readonly":
        return $LL.admin.users.table.roleReadonly();
      default:
        return $LL.admin.users.table.roleNone();
    }
  }

  // Role badge variant
  function getRoleBadgeVariant(role: AdminRole): "default" | "secondary" | "outline" {
    switch (role) {
      case "admin":
        return "default";
      case "readonly":
        return "secondary";
      default:
        return "outline";
    }
  }
</script>

{#snippet mergeButton(user: (typeof data.users)[number])}
  {@const matchCount = matchesByUser.get(user.id)?.length ?? 0}
  {#if matchCount > 0}
    {@const label = `${$LL.admin.users.table.merge()} (${$LL.admin.users.suggestions.badge({ count: matchCount })})`}
    <Tooltip.Root>
      <Tooltip.Trigger>
        {#snippet child({ props })}
          <Button
            {...props}
            size="sm"
            variant="ghost"
            class="relative"
            onclick={() => openMergeModal(user)}
            aria-label={label}
          >
            <Merge class="size-4" />
            <span
              class="absolute top-0.5 right-0.5 flex size-3.5 items-center justify-center rounded-full bg-primary text-[9px] leading-none font-semibold text-primary-foreground tabular-nums"
              aria-hidden="true"
              data-testid="merge-suggestion-badge"
            >
              {matchCount}
            </span>
          </Button>
        {/snippet}
      </Tooltip.Trigger>
      <Tooltip.Content>{$LL.admin.users.suggestions.badge({ count: matchCount })}</Tooltip.Content>
    </Tooltip.Root>
  {:else}
    <Button
      size="sm"
      variant="ghost"
      onclick={() => openMergeModal(user)}
      title={$LL.admin.users.table.merge()}
      aria-label={$LL.admin.users.table.merge()}
    >
      <Merge class="size-4" />
    </Button>
  {/if}
{/snippet}

<main class="container mx-auto max-w-[1400px] px-4 py-6" data-testid="admin-users-page">
  <AdminPageHeader title={$LL.admin.users.title()} description={$LL.admin.users.description()} />

  <!-- Merge Users Modal/Card (only for users with write access) -->
  {#if data.canWrite && mergeModalOpen && primaryUser}
    <Card.Root class="mb-6 border-2 border-primary" data-testid="merge-wizard">
      <Card.Header>
        <div class="flex items-start justify-between">
          <div>
            <Card.Title>{$LL.admin.users.merge.title()}</Card.Title>
            <Card.Description>{$LL.admin.users.merge.description()}</Card.Description>
          </div>
          <Button variant="ghost" size="icon" onclick={closeMergeModal} data-testid="merge-wizard-close">
            <X class="size-4" />
          </Button>
        </div>
      </Card.Header>
      <Card.Content>
        <!-- Step 1: Select secondary user -->
        {#if mergeStep === 1}
          <div class="space-y-4">
            <h3 class="text-lg font-semibold">{$LL.admin.users.merge.step1Title()}</h3>

            <div>
              <p class="mb-2 text-sm font-medium">{$LL.admin.users.merge.primaryUser()}</p>
              <div class="rounded-md border bg-muted p-3">
                <p class="font-mono text-sm">{primaryUser.email}</p>
                {#if primaryUser.firstNames || primaryUser.lastName}
                  <p class="text-sm text-muted-foreground">
                    <LegalName user={primaryUser} />
                  </p>
                {/if}
              </div>
            </div>

            <div>
              <p class="mb-2 text-sm font-medium">{$LL.admin.users.merge.selectSecondary()}</p>
              <Input
                placeholder={$LL.admin.users.merge.selectSecondaryPlaceholder()}
                type="search"
                bind:value={secondarySearchQuery}
              />
            </div>

            {#if !secondarySearchQuery && matchesByUser.get(primaryUser.id)?.length}
              <div data-testid="merge-likely-matches">
                <p class="mb-2 text-sm font-medium">{$LL.admin.users.suggestions.likelyMatches()}</p>
                <div class="space-y-2">
                  {#each matchesByUser.get(primaryUser.id) ?? [] as { user, suggestion } (user.id)}
                    <!-- Keeps the suggested direction, which may swap the account kept -->
                    <button
                      type="button"
                      onclick={() => openSuggestedMerge(suggestion)}
                      class="flex w-full flex-col gap-2 rounded-md border p-3 text-left hover:bg-muted"
                      data-testid="merge-likely-match"
                    >
                      <span>
                        <span class="block font-mono text-sm">{user.email}</span>
                        {#if user.firstNames || user.lastName}
                          <span class="block text-sm text-muted-foreground"><LegalName {user} /></span>
                        {/if}
                      </span>
                      <SuggestionSignals {suggestion} />
                    </button>
                  {/each}
                </div>
              </div>
            {/if}

            {#if secondarySearchQuery}
              <div class="max-h-64 space-y-2 overflow-y-auto rounded-md border p-2">
                {#each availableSecondaryUsers.slice(0, 10) as user (user.id)}
                  <button
                    type="button"
                    onclick={() => {
                      secondaryUser = user;
                      nextStep();
                    }}
                    class="flex w-full items-start justify-between rounded-md p-3 text-left hover:bg-muted"
                  >
                    <div>
                      <p class="font-mono text-sm">{user.email}</p>
                      {#if user.firstNames || user.lastName}
                        <p class="text-sm text-muted-foreground">
                          <LegalName {user} />
                        </p>
                      {/if}
                    </div>
                    <Badge variant={getRoleBadgeVariant(user.adminRole)}>
                      {getRoleLabel(user.adminRole)}
                    </Badge>
                  </button>
                {/each}
                {#if availableSecondaryUsers.length === 0}
                  <p class="py-4 text-center text-sm text-muted-foreground">
                    {$LL.admin.users.table.noResults()}
                  </p>
                {/if}
              </div>
            {/if}
          </div>
        {/if}

        <!-- Step 2: Review merge data -->
        {#if mergeStep === 2 && secondaryUser}
          <div class="space-y-4">
            <h3 class="text-lg font-semibold">{$LL.admin.users.merge.step2Title()}</h3>

            <div class="grid gap-4 md:grid-cols-2">
              <div>
                <p class="mb-2 text-sm font-medium text-primary">
                  {$LL.admin.users.merge.primaryUser()}
                </p>
                <div class="rounded-md border border-primary/20 bg-primary/5 p-3">
                  <p class="font-mono text-sm">{primaryUser.email}</p>
                  {#if primaryUser.firstNames || primaryUser.lastName}
                    <p class="text-sm text-muted-foreground">
                      <LegalName user={primaryUser} />
                    </p>
                  {/if}
                  <Badge variant={getRoleBadgeVariant(primaryUser.adminRole)} class="mt-2">
                    {getRoleLabel(primaryUser.adminRole)}
                  </Badge>
                </div>
              </div>

              <div>
                <p class="mb-2 text-sm font-medium text-destructive">
                  {$LL.admin.users.merge.secondaryUser()}
                </p>
                <div class="rounded-md border border-destructive/20 bg-destructive/5 p-3">
                  <p class="font-mono text-sm">{secondaryUser.email}</p>
                  {#if secondaryUser.firstNames || secondaryUser.lastName}
                    <p class="text-sm text-muted-foreground">
                      <LegalName user={secondaryUser} />
                    </p>
                  {/if}
                  <Badge variant={getRoleBadgeVariant(secondaryUser.adminRole)} class="mt-2">
                    {getRoleLabel(secondaryUser.adminRole)}
                  </Badge>
                </div>
              </div>
            </div>

            {#await mergeMembershipHistory({ primaryUserId: primaryUser.id, secondaryUserId: secondaryUser.id })}
              <p class="text-sm text-muted-foreground">{$LL.admin.users.merge.checkingMemberships()}</p>
            {:then history}
              {@const conflicts = findBlockingMergeConflicts(history.primary, history.secondary)}
              <MembershipYearStrip
                primary={{ label: primaryUser.email, members: history.primary }}
                secondary={{ label: secondaryUser.email, members: history.secondary }}
              />
              {#if conflicts.length > 0}
                <Alert.Root variant="destructive" data-testid="merge-membership-conflicts">
                  <AlertCircle class="size-4" />
                  <Alert.Title>{$LL.admin.users.yearStrip.conflictTitle()}</Alert.Title>
                  <Alert.Description>
                    {$LL.admin.users.yearStrip.conflictDescription({
                      memberships: conflicts
                        .map(({ secondary: m }) => {
                          const name = $locale === "fi" ? m.membershipTypeName.fi : m.membershipTypeName.en;
                          return `${name} ${academicYearsCovered(m.startTime, m.endTime).map(formatAcademicYear).join(", ")}`;
                        })
                        .join(", "),
                    })}
                  </Alert.Description>
                </Alert.Root>
              {/if}
            {/await}

            <Alert.Root>
              <CheckCircle class="size-4" />
              <Alert.Title>{$LL.admin.users.merge.willBeMerged()}</Alert.Title>
              <Alert.Description>
                <ul class="mt-2 list-inside list-disc space-y-1 text-sm">
                  <li>{$LL.admin.users.merge.primaryEmailWillBecome()}</li>
                  <li>{$LL.admin.users.merge.memberships()}</li>
                  <li>{$LL.admin.users.merge.secondaryEmails()}</li>
                  <li>{$LL.admin.users.merge.passkeys()}</li>
                  <li>{$LL.admin.users.merge.meetingAttendance()}</li>
                </ul>
              </Alert.Description>
            </Alert.Root>

            {#await mergeMeetingConflicts({ primaryUserId: primaryUser.id, secondaryUserId: secondaryUser.id }) then meetings}
              {#if meetings.length > 0}
                <Alert.Root variant="destructive" data-testid="merge-shared-meetings">
                  <AlertCircle class="size-4" />
                  <Alert.Title>{$LL.admin.users.merge.sharedMeetingsTitle()}</Alert.Title>
                  <Alert.Description>
                    {$LL.admin.users.merge.sharedMeetingsDescription({
                      meetings: meetings.map((meeting) => meeting.title).join(", "),
                    })}
                  </Alert.Description>
                </Alert.Root>
              {/if}
            {/await}

            {#await mergeAppUsage({ primaryUserId: primaryUser.id, secondaryUserId: secondaryUser.id }) then apps}
              {@const blocked = apps.primary.length > 0 && apps.secondary.length > 0}
              {#if apps.primary.length > 0 || apps.secondary.length > 0}
                <Alert.Root variant={blocked ? "destructive" : "default"} data-testid="merge-apps">
                  <AlertCircle class="size-4" />
                  <Alert.Title>{$LL.admin.users.merge.appsTitle()}</Alert.Title>
                  <Alert.Description>
                    <ul class="mt-2 list-inside list-disc space-y-1 text-sm">
                      <li>{primaryUser.email}: {apps.primary.join(", ") || $LL.admin.users.merge.appsNone()}</li>
                      <li>{secondaryUser.email}: {apps.secondary.join(", ") || $LL.admin.users.merge.appsNone()}</li>
                    </ul>
                    {#if blocked}
                      <p class="mt-2">
                        {$LL.admin.users.cannotMergeBothUsedApps({
                          primaryApps: apps.primary.join(", "),
                          secondaryApps: apps.secondary.join(", "),
                        })}
                      </p>
                    {:else if apps.secondary.length > 0}
                      <p class="mt-2">{$LL.admin.users.merge.appsKeepSecondary()}</p>
                    {/if}
                  </Alert.Description>
                </Alert.Root>
              {/if}
            {/await}

            <div class="flex gap-2">
              <Button variant="outline" onclick={previousStep}>{$LL.admin.users.merge.previous()}</Button>
              <Button onclick={nextStep} disabled={mergeBlocked}>{$LL.admin.users.merge.next()}</Button>
            </div>
          </div>
        {/if}

        <!-- Step 3: Confirm merge -->
        {#if mergeStep === 3 && secondaryUser}
          <div class="space-y-4">
            <h3 class="text-lg font-semibold">{$LL.admin.users.merge.step3Title()}</h3>

            <Alert.Root variant="destructive">
              <AlertCircle class="size-4" />
              <Alert.Title>{$LL.admin.users.merge.confirmByTyping()}</Alert.Title>
              <Alert.Description>
                {$LL.admin.users.merge.irreversibleWarning()}
              </Alert.Description>
            </Alert.Root>

            <div class="space-y-4">
              <div>
                <label for="confirmPrimaryEmail" class="mb-1 block text-sm font-medium">
                  {$LL.admin.users.merge.typePrimaryEmail()}
                </label>
                <p class="mb-2 font-mono text-sm text-primary">{primaryUser.email}</p>
                <Input id="confirmPrimaryEmail" type="email" bind:value={confirmPrimaryEmail} />
              </div>

              <div>
                <label for="confirmSecondaryEmail" class="mb-1 block text-sm font-medium">
                  {$LL.admin.users.merge.typeSecondaryEmail()}
                </label>
                <p class="mb-2 font-mono text-sm text-destructive">{secondaryUser.email}</p>
                <Input id="confirmSecondaryEmail" type="email" bind:value={confirmSecondaryEmail} />
              </div>
            </div>

            <div class="flex gap-2">
              <Button variant="outline" onclick={previousStep} disabled={mergeInProgress}>
                {$LL.admin.users.merge.previous()}
              </Button>
              <Button
                variant="destructive"
                onclick={handleMerge}
                disabled={mergeInProgress ||
                  confirmPrimaryEmail.toLowerCase() !== primaryUser.email.toLowerCase() ||
                  confirmSecondaryEmail.toLowerCase() !== secondaryUser.email.toLowerCase()}
                data-testid="merge-submit-button"
              >
                {mergeInProgress ? $LL.admin.users.merge.merging() : $LL.admin.users.merge.mergeUsers()}
              </Button>
            </div>
          </div>
        {/if}
      </Card.Content>
    </Card.Root>
  {/if}

  <div class="mb-4">
    <Input placeholder={$LL.admin.users.table.search()} type="search" class="max-w-sm" bind:value={searchQuery} />
  </div>

  <!-- Suggestions load after the user list and never hold it up -->
  {#if suggestionsQuery?.error}
    <p class="mb-8 text-sm text-destructive">{$LL.admin.users.suggestions.loadFailed()}</p>
  {:else if suggestionsQuery && !suggestionsQuery.current}
    <section class="mb-8" aria-busy="true" data-testid="merge-suggestions-loading">
      <h2 class="mb-1 text-xl font-semibold">{$LL.admin.users.suggestions.title()}</h2>
      <p class="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
        {$LL.admin.users.suggestions.loading()}
      </p>
    </section>
  {:else if suggestionsQuery?.current && visibleSuggestions.length > 0}
    <MergeSuggestions
      suggestions={visibleSuggestions}
      history={suggestionsQuery.current.history}
      users={usersById}
      onreview={openSuggestedMerge}
    />
  {/if}

  <!-- Admins Section -->
  {#if filteredAdmins.length > 0}
    <div class="mb-8" data-testid="admins-section">
      <h2 class="mb-4 text-xl font-semibold">{$LL.admin.users.adminsSection()}</h2>
      <div class="rounded-md border">
        <Table.Root>
          <Table.Header>
            <Table.Row>
              <Table.Head class="w-[150px]">{$LL.admin.users.table.id()}</Table.Head>
              <Table.Head class="w-[200px]">{$LL.admin.users.table.email()}</Table.Head>
              <Table.Head class="w-[150px]">{$LL.admin.users.table.name()}</Table.Head>
              <Table.Head class="w-[120px]">{$LL.admin.users.table.role()}</Table.Head>
              <Table.Head class="w-[200px]">{$LL.admin.users.table.lastActive()}</Table.Head>
              {#if data.canWrite}
                <Table.Head class="w-[220px] text-right" data-testid="actions-column">
                  {$LL.admin.users.table.actions()}
                </Table.Head>
              {/if}
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {#each paginatedAdmins as user (user.id)}
              <Table.Row data-testid="user-row">
                <Table.Cell class="w-[200px] font-mono text-xs">{user.id}</Table.Cell>
                <Table.Cell class="w-[250px]">{user.email}</Table.Cell>
                <Table.Cell class="w-[200px]">
                  {#if user.firstNames || user.lastName}<LegalName {user} />{:else}{formatFullName(user) || "-"}{/if}
                </Table.Cell>
                <Table.Cell class="w-[120px]">
                  <Badge variant={getRoleBadgeVariant(user.adminRole)}>
                    {getRoleLabel(user.adminRole)}
                  </Badge>
                </Table.Cell>
                <Table.Cell class="w-[250px]">
                  <span class="text-sm text-muted-foreground">
                    {formatLastActive(user.lastActiveAt)}
                  </span>
                </Table.Cell>
                {#if data.canWrite}
                  <Table.Cell class="w-[220px] text-right">
                    <div class="flex items-center justify-end gap-2">
                      {@render mergeButton(user)}
                      <Select.Root
                        type="single"
                        value={user.adminRole}
                        disabled={user.id === data.currentUserId}
                        onValueChange={(newRole) => handleRoleChange(user.id, user.adminRole, newRole)}
                      >
                        <Select.Trigger
                          class="w-[140px]"
                          data-testid="role-selector"
                          title={user.id === data.currentUserId ? $LL.admin.users.cannotChangeOwnRole() : undefined}
                        >
                          {getRoleLabel(user.adminRole)}
                        </Select.Trigger>
                        <Select.Content>
                          <Select.Item value="admin">{$LL.admin.users.table.roleAdmin()}</Select.Item>
                          <Select.Item value="readonly">{$LL.admin.users.table.roleReadonly()}</Select.Item>
                          <Select.Item value="none">{$LL.admin.users.table.roleNone()}</Select.Item>
                        </Select.Content>
                      </Select.Root>
                    </div>
                  </Table.Cell>
                {/if}
              </Table.Row>
            {/each}
          </Table.Body>
        </Table.Root>
      </div>

      <!-- Admin Pagination -->
      {#if totalAdminPages > 1}
        <div class="mt-4 flex items-center justify-between">
          <div class="text-sm text-muted-foreground">
            {$LL.admin.users.table.showing({
              start: adminPage * pageSize + 1,
              end: Math.min((adminPage + 1) * pageSize, filteredAdmins.length),
              total: filteredAdmins.length,
            })}
          </div>
          <div class="flex gap-2">
            <Button variant="outline" size="sm" onclick={() => adminPage--} disabled={adminPage === 0}>
              {$LL.admin.members.table.previous()}
            </Button>
            <Button variant="outline" size="sm" onclick={() => adminPage++} disabled={adminPage >= totalAdminPages - 1}>
              {$LL.admin.members.table.next()}
            </Button>
          </div>
        </div>
      {/if}
    </div>
  {/if}

  <!-- Regular Users Section -->
  <div>
    <h2 class="mb-4 text-xl font-semibold">{$LL.admin.users.usersSection()}</h2>
    <div class="rounded-md border">
      <Table.Root>
        <Table.Header>
          <Table.Row>
            <Table.Head class="w-[150px]">{$LL.admin.users.table.id()}</Table.Head>
            <Table.Head class="w-[200px]">{$LL.admin.users.table.email()}</Table.Head>
            <Table.Head class="w-[150px]">{$LL.admin.users.table.name()}</Table.Head>
            <Table.Head class="w-[120px]">{$LL.admin.users.table.role()}</Table.Head>
            <Table.Head class="w-[200px]">{$LL.admin.users.table.lastActive()}</Table.Head>
            {#if data.canWrite}
              <Table.Head class="w-[220px] text-right">{$LL.admin.users.table.actions()}</Table.Head>
            {/if}
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#if filteredRegularUsers.length === 0}
            <Table.Row>
              <Table.Cell colspan={data.canWrite ? 6 : 5} class="text-center text-muted-foreground">
                {searchQuery ? $LL.admin.users.table.noResults() : $LL.admin.users.table.noUsers()}
              </Table.Cell>
            </Table.Row>
          {:else}
            {#each paginatedRegularUsers as user (user.id)}
              <Table.Row data-testid="user-row">
                <Table.Cell class="w-[200px] font-mono text-xs">{user.id}</Table.Cell>
                <Table.Cell class="w-[250px]">{user.email}</Table.Cell>
                <Table.Cell class="w-[200px]">
                  {#if user.firstNames || user.lastName}<LegalName {user} />{:else}{formatFullName(user) || "-"}{/if}
                </Table.Cell>
                <Table.Cell class="w-[120px]">-</Table.Cell>
                <Table.Cell class="w-[250px]">
                  <span class="text-sm text-muted-foreground">
                    {formatLastActive(user.lastActiveAt)}
                  </span>
                </Table.Cell>
                {#if data.canWrite}
                  <Table.Cell class="w-[220px] text-right">
                    <div class="flex items-center justify-end gap-2">
                      {@render mergeButton(user)}
                      <Select.Root
                        type="single"
                        value={user.adminRole}
                        onValueChange={(newRole) => handleRoleChange(user.id, user.adminRole, newRole)}
                      >
                        <Select.Trigger class="w-[140px]" data-testid="role-selector">
                          {getRoleLabel(user.adminRole)}
                        </Select.Trigger>
                        <Select.Content>
                          <Select.Item value="admin">{$LL.admin.users.table.roleAdmin()}</Select.Item>
                          <Select.Item value="readonly">{$LL.admin.users.table.roleReadonly()}</Select.Item>
                          <Select.Item value="none">{$LL.admin.users.table.roleNone()}</Select.Item>
                        </Select.Content>
                      </Select.Root>
                    </div>
                  </Table.Cell>
                {/if}
              </Table.Row>
            {/each}
          {/if}
        </Table.Body>
      </Table.Root>
    </div>

    <!-- User Pagination -->
    {#if totalUserPages > 1}
      <div class="mt-4 flex items-center justify-between">
        <div class="text-sm text-muted-foreground">
          {$LL.admin.users.table.showing({
            start: userPage * pageSize + 1,
            end: Math.min((userPage + 1) * pageSize, filteredRegularUsers.length),
            total: filteredRegularUsers.length,
          })}
        </div>
        <div class="flex gap-2">
          <Button variant="outline" size="sm" onclick={() => userPage--} disabled={userPage === 0}>
            {$LL.admin.members.table.previous()}
          </Button>
          <Button variant="outline" size="sm" onclick={() => userPage++} disabled={userPage >= totalUserPages - 1}>
            {$LL.admin.members.table.next()}
          </Button>
        </div>
      </div>
    {/if}
  </div>
</main>
