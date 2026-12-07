<script lang="ts">
  import MembersTable from "./members-table.svelte";
  import type { MembershipType } from "#lib/server/db/schema.js";

  type Props = {
    membersPromise: Promise<Parameters<typeof MembersTable>[1]["data"]>;
    renewalCheckUserIdsPromise: Promise<string[]>;
    membershipTypes: MembershipType[];
    availableMemberships: Parameters<typeof MembersTable>[1]["availableMemberships"];
    years: number[];
    canWrite: boolean;
  };

  let { membersPromise, renewalCheckUserIdsPromise, membershipTypes, availableMemberships, years, canWrite }: Props =
    $props();

  const members = $derived(await membersPromise);
  const renewalCheckUserIds = $derived(await renewalCheckUserIdsPromise);
</script>

<MembersTable data={members} {renewalCheckUserIds} {membershipTypes} {availableMemberships} {years} {canWrite} />
