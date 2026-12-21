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
  import { updateUserRole } from "./data.remote";
  import { toast } from "svelte-sonner";
  import { refreshAll } from "$app/navigation";
  import { formatFullName, matchesSearchTokens } from "#lib/utils.js";
  import LegalName from "#lib/components/legal-name.svelte";
  import { ADMIN_ROLE_VALUES, type AdminRole } from "#lib/shared/enums.js";
  import { tick } from "svelte";
  import type { MergeSuggestion } from "#lib/server/merge-suggestions.js";
  import { mergeSuggestions } from "./suggestions.remote";
  import MergeSuggestions from "./merge-suggestions.svelte";
  import MergeButton from "./merge-button.svelte";
  import UserMergeWizard from "./user-merge-wizard.svelte";

  const { data }: PageProps = $props();

  let searchQuery = $state("");
  let adminPage = $state(0);
  let userPage = $state(0);
  const pageSize = 50;

  // Merge users state
  let mergeModalOpen = $state(false);
  let primaryUser = $state<(typeof data.users)[number] | null>(null);
  let secondaryUser = $state<(typeof data.users)[number] | null>(null);

  function openMergeModal(user: (typeof data.users)[number]) {
    primaryUser = user;
    secondaryUser = null;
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

  const suggestionsState = $derived(
    suggestionsQuery && (suggestionsQuery.error ? "error" : suggestionsQuery.current ? "ready" : "loading"),
  );
  const suggestionHistory = $derived(suggestionsQuery?.current?.history ?? {});

  async function openSuggestedMerge(suggestion: MergeSuggestion) {
    const primary = usersById.get(suggestion.primaryUserId);
    const secondary = usersById.get(suggestion.secondaryUserId);
    if (!primary || !secondary) return;
    openMergeModal(primary);
    secondaryUser = secondary;
    await tick();
    document.querySelector('[data-testid="merge-wizard"]')?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function closeMergeModal() {
    mergeModalOpen = false;
    primaryUser = null;
    secondaryUser = null;
  }

  function swapMergeUsers() {
    if (!primaryUser || !secondaryUser) return;
    [primaryUser, secondaryUser] = [secondaryUser, primaryUser];
  }

  async function handleMerged() {
    closeMergeModal();
    await refreshAll();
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

<main class="container mx-auto max-w-[1400px] px-4 py-6" data-testid="admin-users-page">
  <AdminPageHeader title={$LL.admin.users.title()} description={$LL.admin.users.description()}>
    {#snippet actions()}
      <Input
        placeholder={$LL.admin.users.table.search()}
        type="search"
        class="w-full sm:w-80"
        bind:value={searchQuery}
      />
    {/snippet}
  </AdminPageHeader>

  <!-- Merge Users Modal/Card (only for users with write access) -->
  {#if data.canWrite && mergeModalOpen && primaryUser}
    <UserMergeWizard
      {primaryUser}
      {secondaryUser}
      users={data.users}
      matches={matchesByUser.get(primaryUser.id) ?? []}
      {getRoleLabel}
      {getRoleBadgeVariant}
      onselectsource={(id) => (secondaryUser = usersById.get(id) ?? null)}
      onclearsource={() => (secondaryUser = null)}
      onswap={swapMergeUsers}
      onselectsuggestion={openSuggestedMerge}
      onclose={closeMergeModal}
      onmerged={handleMerged}
    />
  {/if}

  <!-- Suggestions load after the user list and never hold it up -->
  {#if suggestionsState}
    <MergeSuggestions
      status={suggestionsState}
      suggestions={visibleSuggestions}
      history={suggestionHistory}
      users={usersById}
      onreview={openSuggestedMerge}
    />
  {/if}

  <!-- Admins Section -->
  {#if filteredAdmins.length > 0}
    <div class="mb-8" data-testid="admins-section">
      <h2 class="mb-4 text-xl font-semibold">{$LL.admin.users.adminsSection()}</h2>
      <div class="rounded-md border">
        <Table.Root stickyHeader>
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
                      <MergeButton
                        matchCount={matchesByUser.get(user.id)?.length ?? 0}
                        onclick={() => openMergeModal(user)}
                      />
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
      <Table.Root stickyHeader>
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
                      <MergeButton
                        matchCount={matchesByUser.get(user.id)?.length ?? 0}
                        onclick={() => openMergeModal(user)}
                      />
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
