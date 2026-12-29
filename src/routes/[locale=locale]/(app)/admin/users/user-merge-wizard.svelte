<script lang="ts">
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { matchesSearchTokens } from "#lib/utils.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import * as Card from "#lib/components/ui/card/index.js";
  import * as Alert from "#lib/components/ui/alert/index.js";
  import MembershipYearStrip from "#lib/components/membership-year-strip.svelte";
  import LegalName from "#lib/components/legal-name.svelte";
  import {
    academicYearsCovered,
    findBlockingMergeConflicts,
    formatAcademicYear,
  } from "#lib/shared/membership-years.js";
  import { ADMIN_ROLE_VALUES, type AdminRole } from "#lib/shared/enums.js";
  import type { MergeSuggestion } from "#lib/server/merge-suggestions.js";
  import X from "@lucide/svelte/icons/x";
  import AlertCircle from "@lucide/svelte/icons/alert-circle";
  import CheckCircle from "@lucide/svelte/icons/check-circle-2";
  import { toast } from "svelte-sonner";
  import { mergeUsers, mergeMeetingConflicts, mergeMembershipHistory, mergeAppUsage } from "./data.remote";
  import LikelyMatches from "./likely-matches.svelte";

  type User = {
    id: string;
    email: string;
    firstNames: string | null;
    lastName: string | null;
    preferredName: string | null;
    adminRole: AdminRole;
    lastActiveAt: Date | null;
  };

  type Match = {
    user: User;
    suggestion: MergeSuggestion;
  };

  const {
    primaryUser,
    secondaryUser,
    users,
    matches,
    getRoleLabel,
    getRoleBadgeVariant,
    onselectsource,
    onclearsource,
    onswap,
    onclose,
    onmerged,
  }: {
    primaryUser: User;
    secondaryUser: User | null;
    users: User[];
    matches: Match[];
    getRoleLabel: (role: AdminRole) => string;
    getRoleBadgeVariant: (role: AdminRole) => "default" | "secondary" | "outline";
    onselectsource: (userId: string) => void;
    onclearsource: () => void;
    onswap: () => void;
    onclose: () => void;
    onmerged: () => Promise<void>;
  } = $props();

  let secondarySearchQuery = $state("");
  let confirmPrimaryEmail = $state("");
  let confirmSecondaryEmail = $state("");
  let mergeInProgress = $state(false);

  const likelyMatches = $derived(secondarySearchQuery ? [] : matches);
  const activeSuggestion = $derived(
    secondaryUser ? matches.find((match) => match.user.id === secondaryUser.id)?.suggestion : undefined,
  );
  const hasHighlights = $derived(secondaryUser ? !!activeSuggestion : likelyMatches.length > 0);

  const availableSecondaryUsers = $derived(
    users.filter(
      (u) =>
        u.id !== primaryUser.id &&
        matchesSearchTokens(secondarySearchQuery, [u.email, u.firstNames, u.preferredName, u.lastName]),
    ),
  );

  const mergeHistory = $derived(
    secondaryUser
      ? mergeMembershipHistory({ primaryUserId: primaryUser.id, secondaryUserId: secondaryUser.id })
      : undefined,
  );
  const mergeApps = $derived(
    secondaryUser ? mergeAppUsage({ primaryUserId: primaryUser.id, secondaryUserId: secondaryUser.id }) : undefined,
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

  const primaryAccount = $derived({
    firstNames: primaryUser.firstNames,
    lastName: primaryUser.lastName,
    preferredName: primaryUser.preferredName,
    lastActiveAt: primaryUser.lastActiveAt,
    role: {
      label: getRoleLabel(primaryUser.adminRole),
      variant: getRoleBadgeVariant(primaryUser.adminRole),
    },
  });

  const secondaryAccount = $derived(
    secondaryUser
      ? {
          firstNames: secondaryUser.firstNames,
          lastName: secondaryUser.lastName,
          preferredName: secondaryUser.preferredName,
          lastActiveAt: secondaryUser.lastActiveAt,
          role: {
            label: getRoleLabel(secondaryUser.adminRole),
            variant: getRoleBadgeVariant(secondaryUser.adminRole),
          },
        }
      : undefined,
  );

  // The merged account gets the target's role, even if the source has more access
  const losesRole = $derived(
    !!secondaryUser &&
      ADMIN_ROLE_VALUES.indexOf(secondaryUser.adminRole) > ADMIN_ROLE_VALUES.indexOf(primaryUser.adminRole),
  );

  const history = $derived(mergeHistory?.current);
  const conflicts = $derived(history ? findBlockingMergeConflicts(history.primary, history.secondary) : []);

  function handleClearSource() {
    secondarySearchQuery = "";
    confirmPrimaryEmail = "";
    confirmSecondaryEmail = "";
    onclearsource();
  }

  function handleSelectSource(userId: string) {
    secondarySearchQuery = "";
    confirmPrimaryEmail = "";
    confirmSecondaryEmail = "";
    onselectsource(userId);
  }

  function handleSwap() {
    confirmPrimaryEmail = "";
    confirmSecondaryEmail = "";
    onswap();
  }

  async function handleMerge() {
    if (!secondaryUser) return;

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
        await onmerged();
      }
    } catch (err) {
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
</script>

<Card.Root class="mb-4 gap-4 border-2 border-primary" data-testid="merge-wizard">
  <Card.Header>
    <div class="flex items-start justify-between">
      <div>
        <Card.Title>{$LL.admin.users.merge.title()}</Card.Title>
        <Card.Description>
          {$LL.admin.users.merge.description()}
          {#if hasHighlights}
            <span class="font-medium text-amber-600 dark:text-amber-400">
              {$LL.admin.users.suggestions.highlightLabel()}
            </span>
            {$LL.admin.users.suggestions.highlightExplainer()}
          {/if}
        </Card.Description>
      </div>
      <Button
        variant="ghost"
        size="icon"
        onclick={onclose}
        disabled={mergeInProgress}
        aria-label={$LL.admin.users.merge.cancel()}
        data-testid="merge-wizard-close"
      >
        <X class="size-4" />
      </Button>
    </div>
  </Card.Header>
  <Card.Content>
    <div class="space-y-4">
      <MembershipYearStrip
        loading={!!secondaryUser && (!mergeHistory || mergeHistory.loading)}
        highlight={activeSuggestion}
        primary={{ label: primaryUser.email, members: history?.primary ?? [], user: primaryAccount }}
        secondary={secondaryUser && secondaryAccount
          ? { label: secondaryUser.email, members: history?.secondary ?? [], user: secondaryAccount }
          : undefined}
        onclearsource={mergeInProgress ? undefined : handleClearSource}
        onswap={mergeInProgress ? undefined : handleSwap}
      />

      {#if !secondaryUser}
        <div>
          <p class="mb-2 text-sm font-medium">{$LL.admin.users.merge.selectSecondary()}</p>
          <Input
            placeholder={$LL.admin.users.merge.selectSecondaryPlaceholder()}
            type="search"
            bind:value={secondarySearchQuery}
          />
        </div>

        {#if likelyMatches.length > 0}
          <LikelyMatches matches={likelyMatches} onselect={handleSelectSource} />
        {/if}

        {#if secondarySearchQuery}
          <div class="max-h-64 space-y-2 overflow-y-auto rounded-md border p-2">
            {#each availableSecondaryUsers.slice(0, 10) as user (user.id)}
              <button
                type="button"
                onclick={() => handleSelectSource(user.id)}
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
      {:else}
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

        {#if losesRole}
          <Alert.Root variant="destructive" data-testid="merge-loses-role">
            <AlertCircle class="size-4" />
            <Alert.Title>{$LL.admin.users.merge.losesRoleTitle()}</Alert.Title>
            <Alert.Description>
              {$LL.admin.users.merge.losesRoleDescription({
                source: getRoleLabel(secondaryUser.adminRole),
                target: getRoleLabel(primaryUser.adminRole),
              })}
            </Alert.Description>
          </Alert.Root>
        {/if}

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
          {const blocked = $derived(apps.primary.length > 0 && apps.secondary.length > 0)}
          {#if apps.primary.length > 0 || apps.secondary.length > 0}
            <Alert.Root variant={blocked ? "destructive" : "default"} data-testid="merge-apps">
              <AlertCircle class="size-4" />
              <Alert.Title>{$LL.admin.users.merge.appsTitle()}</Alert.Title>
              <Alert.Description>
                <ul class="mt-2 list-inside list-disc space-y-1 text-sm">
                  <li>{secondaryUser.email}: {apps.secondary.join(", ") || $LL.admin.users.merge.appsNone()}</li>
                  <li>{primaryUser.email}: {apps.primary.join(", ") || $LL.admin.users.merge.appsNone()}</li>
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

        <Alert.Root variant="destructive">
          <AlertCircle class="size-4" />
          <Alert.Title>{$LL.admin.users.merge.confirmByTyping()}</Alert.Title>
          <Alert.Description>
            {$LL.admin.users.merge.irreversibleWarning()}
          </Alert.Description>
        </Alert.Root>

        <div class="grid items-end gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <div>
            <label for="confirmSecondaryEmail" class="mb-1.5 block text-sm font-medium">
              {$LL.admin.users.merge.typeSecondaryEmail()}
            </label>
            <Input
              id="confirmSecondaryEmail"
              type="email"
              placeholder={secondaryUser.email}
              bind:value={confirmSecondaryEmail}
              data-testid="merge-source-email-input"
            />
          </div>

          <div>
            <label for="confirmPrimaryEmail" class="mb-1.5 block text-sm font-medium">
              {$LL.admin.users.merge.typePrimaryEmail()}
            </label>
            <Input
              id="confirmPrimaryEmail"
              type="email"
              placeholder={primaryUser.email}
              bind:value={confirmPrimaryEmail}
              data-testid="merge-target-email-input"
            />
          </div>

          <Button
            variant="destructive"
            onclick={handleMerge}
            disabled={mergeBlocked ||
              mergeInProgress ||
              confirmPrimaryEmail.toLowerCase() !== primaryUser.email.toLowerCase() ||
              confirmSecondaryEmail.toLowerCase() !== secondaryUser.email.toLowerCase()}
            data-testid="merge-submit-button"
          >
            {mergeInProgress ? $LL.admin.users.merge.merging() : $LL.admin.users.merge.mergeUsers()}
          </Button>
        </div>
      {/if}
    </div>
  </Card.Content>
</Card.Root>
