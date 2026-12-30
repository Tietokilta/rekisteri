<!-- fallow-ignore-file complexity -->
<script lang="ts">
  import {
    FlexRender,
    columnFilteringFeature,
    columnVisibilityFeature,
    createFilteredRowModel,
    createPaginatedRowModel,
    createSortedRowModel,
    createTable,
    globalFilteringFeature,
    rowPaginationFeature,
    rowSelectionFeature,
    rowSortingFeature,
    sortFn_alphanumeric,
    sortFn_datetime,
    sortFn_text,
    tableFeatures,
    type ColumnDef,
    type ColumnFiltersState,
    type Row as TanStackRow,
    type RowSelectionState,
    type SortingState,
  } from "@tanstack/svelte-table";
  import * as Table from "#lib/components/ui/table/index.js";
  import * as AlertDialog from "#lib/components/ui/alert-dialog/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import * as Select from "#lib/components/ui/select/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import * as NativeSelect from "#lib/components/ui/native-select/index.js";
  import { toast } from "svelte-sonner";
  import { countSelectedMembersByStatus } from "#lib/shared/member-bulk-actions.js";
  import ChevronDown from "@lucide/svelte/icons/chevron-down";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import ArrowUpDown from "@lucide/svelte/icons/arrow-up-down";
  import Copy from "@lucide/svelte/icons/copy";
  import Check from "@lucide/svelte/icons/check";
  import Upload from "@lucide/svelte/icons/upload";
  import SlidersHorizontal from "@lucide/svelte/icons/sliders-horizontal";
  import ExportDialog from "./export-dialog.svelte";
  import DeemedResignedFailuresDialog, {
    type DeemedResignedFailuresState,
  } from "./deemed-resigned-failures-dialog.svelte";
  import {
    generateGoogleGroupsCSV,
    selectGoogleGroupMembers,
    generateMembersCSV,
    downloadFile,
    createExportContext,
    DEFAULT_EXPORT_COLUMNS,
  } from "#lib/utils/export.js";
  import { MAILING_LISTS, type MailingList } from "#lib/shared/mailing-lists.js";
  import { untrack } from "svelte";
  import { goto, refreshAll } from "$app/navigation";
  import { page } from "$app/state";
  import { SvelteURLSearchParams } from "svelte/reactivity";
  import { LL, locale } from "#lib/i18n/i18n-svelte.js";
  import { isNonEmpty, formatDate, formatDateTime, matchesSearchTokens } from "#lib/utils.js";
  import LegalName from "#lib/components/legal-name.svelte";
  import { getStripePriceMetadata } from "#lib/api/stripe.remote.js";
  import {
    approveMember,
    rejectMember,
    markMemberResigned,
    resignMember,
    reactivateMember,
    bulkApproveMembers,
    bulkMarkMembersResigned,
    changeMemberType,
    logMemberExport,
  } from "./data.remote";

  import { academicYearOf } from "#lib/shared/membership-years.js";
  import { isNotRenewed, NOT_RENEWED, type RenewalEntry } from "#lib/shared/renewal.js";

  import type { LocalizedString, MembershipType } from "#lib/server/db/schema.js";

  type MembershipData = {
    id: string;
    membershipId: string;
    status: "awaiting_payment" | "awaiting_approval" | "active" | "resigned" | "rejected";
    stripeSessionId: string | null;
    description: string | null;
    createdAt: Date;
    updatedAt: Date;
    membershipTypeId: string | null;
    membershipTypeName: LocalizedString | null;
    membershipStripePriceId: string | null;
    membershipStartTime: Date | null;
    membershipEndTime: Date | null;
  };

  type BaseMemberRow = MembershipData & {
    secondaryEmails: string[];
    allMemberships: MembershipData[];
    membershipCount: number;
  };

  type PersonMemberRow = BaseMemberRow & {
    userId: string;
    organizationName: null;
    email: string | null;
    firstNames: string | null;
    lastName: string | null;
    preferredName: string | null;
    homeMunicipality: string | null;
    preferredLanguage: "unspecified" | "finnish" | "english" | null;
    isAllowedEmails: boolean | null;
  };

  type AssociationMemberRow = BaseMemberRow & {
    userId: null;
    organizationName: string;
    email: null;
    firstNames: null;
    lastName: null;
    preferredName: null;
    homeMunicipality: null;
    preferredLanguage: null;
    isAllowedEmails: null;
  };

  type MemberRow = PersonMemberRow | AssociationMemberRow;

  const features = tableFeatures({
    columnFilteringFeature,
    globalFilteringFeature,
    columnVisibilityFeature,
    rowPaginationFeature,
    rowSelectionFeature,
    rowSortingFeature,
    filteredRowModel: createFilteredRowModel(),
    paginatedRowModel: createPaginatedRowModel(),
    sortedRowModel: createSortedRowModel(),
    sortFns: {
      alphanumeric: sortFn_alphanumeric,
      datetime: sortFn_datetime,
      text: sortFn_text,
    },
  });

  // Raw type from the server — userId and organizationName are both `| null`
  // The DB CHECK constraint guarantees exactly one is non-null,
  // but TypeScript can't express that from the query result.
  type RawMemberRow = BaseMemberRow & {
    userId: string | null;
    organizationName: string | null;
    email: string | null;
    firstNames: string | null;
    lastName: string | null;
    preferredName: string | null;
    homeMunicipality: string | null;
    preferredLanguage: "unspecified" | "finnish" | "english" | null;
    isAllowedEmails: boolean | null;
  };

  function isPersonMember(row: MemberRow): row is PersonMemberRow {
    return row.userId !== null;
  }

  /** Narrow raw server data (both fields nullable) to the discriminated union.
   *  The DB CHECK constraint guarantees exactly one of userId/organizationName is non-null. */
  function narrowMemberRow(raw: RawMemberRow): MemberRow {
    if (raw.userId !== null) {
      return raw as PersonMemberRow;
    }
    if (raw.organizationName === null) {
      throw new Error(`Member ${raw.id} has neither userId nor organizationName`);
    }
    return raw as AssociationMemberRow;
  }

  type Props = {
    data: RawMemberRow[];
    /** Accounts with an open merge suggestion that blocks renewal: check them before resigning */
    renewalCheckUserIds: string[];
    membershipTypes: MembershipType[];
    availableMemberships: Array<{
      id: string;
      membershipTypeId: string;
      membershipTypeName: LocalizedString;
      stripePriceId: string | null;
      startTime: Date;
      endTime: Date;
    }>;
    years: number[];
    canWrite: boolean;
  };

  let { data: rawData, renewalCheckUserIds, membershipTypes, availableMemberships, years, canWrite }: Props = $props();

  const data = $derived(rawData.map(narrowMemberRow));

  const purchasableByType = $derived(new Map(membershipTypes.map((type) => [type.id, type.purchasable])));
  function toRenewalEntry(membership: MembershipData): RenewalEntry {
    return {
      id: membership.id,
      status: membership.status,
      endTime: membership.membershipEndTime,
      purchasable: purchasableByType.get(membership.membershipTypeId ?? "") ?? true,
    };
  }
  // Each table row's member ids that are up for the round. A row shows the holder's primary membership,
  // which can be a newer one such as an unpaid checkout, so every membership of the holder is checked
  const notRenewedByRow = $derived(
    new Map(
      data.flatMap((row) => {
        const entries = row.allMemberships.map(toRenewalEntry);
        const ids = entries.filter((entry) => isNotRenewed(entry, entries)).map((entry) => entry.id);
        return ids.length > 0 ? [[row.id, ids] as const] : [];
      }),
    ),
  );
  const renewalCheckUsers = $derived(new Set(renewalCheckUserIds));

  // Helper to get localized membership type name
  function getLocalizedTypeName(name: LocalizedString | null): string {
    if (!name) return "-";
    return $locale === "fi" ? name.fi : name.en;
  }

  // Reactive URL search params
  const urlParams = new SvelteURLSearchParams(page.url.search);

  // Table state - synced with URL
  let sorting = $state<SortingState>(
    urlParams.get("sort") && urlParams.get("order")
      ? [{ id: urlParams.get("sort") ?? "", desc: urlParams.get("order") === "desc" }]
      : [],
  );
  let columnFilters = $state<ColumnFiltersState>([]);
  let globalFilter = $state(urlParams.get("search") ?? "");
  let expandedRows = $state<Set<string>>(new Set());
  let columnVisibility = $state<Record<string, boolean>>({
    membershipStartTime: false, // Hide the filter column
  });
  let pagination = $state({
    pageIndex: Number.parseInt(urlParams.get("page") ?? "0"),
    pageSize: Number.parseInt(urlParams.get("pageSize") ?? "100"),
  });
  let rowSelection = $state<RowSelectionState>({});

  // Bulk action state
  let bulkActionLoading = $state(false);

  // Confirmation dialog state — bulk actions
  let showApproveDialog = $state(false);
  let showDeemResignedDialog = $state(false);
  let deemResignedReason = $state($LL.admin.members.table.deemResignedDefaultReason());
  let deemedResignedFailures = $state<DeemedResignedFailuresState | null>(null);

  // Confirmation dialog state — individual actions
  type IndividualAction = "approve" | "deemResigned" | "resign" | "reject" | "reactivate";
  let individualAction = $state<{ type: IndividualAction; memberId: string; memberName: string } | null>(null);
  let individualReason = $state("");
  let individualActionLoading = $state(false);

  // Membership type correction state
  let typeChangeAction = $state<{
    memberId: string;
    memberName: string;
    membership: MembershipData;
  } | null>(null);
  let targetMembershipId = $state("");
  let typeChangeLoading = $state(false);
  let typeChangeTargets = $state<typeof availableMemberships>([]);
  let typeChangeTargetsLoading = $state(false);
  let typeChangeTargetsError = $state(false);
  let typeChangeRequestId = 0;

  function getTypeChangeCandidates(membership: MembershipData) {
    if (!membership.membershipStartTime || !membership.membershipEndTime) return [];

    return availableMemberships.filter((candidate) => {
      return (
        candidate.id !== membership.membershipId &&
        candidate.membershipTypeId !== membership.membershipTypeId &&
        candidate.startTime.getTime() === membership.membershipStartTime?.getTime() &&
        candidate.endTime.getTime() === membership.membershipEndTime?.getTime() &&
        candidate.stripePriceId !== null
      );
    });
  }

  function canChangeMemberType(membership: MembershipData) {
    const currentMembership = availableMemberships.find((candidate) => candidate.id === membership.membershipId);
    return Boolean(currentMembership?.stripePriceId && getTypeChangeCandidates(membership).length > 0);
  }

  async function openTypeChange(memberId: string, memberName: string, membership: MembershipData) {
    const requestId = ++typeChangeRequestId;
    typeChangeAction = { memberId, memberName, membership };
    targetMembershipId = "";
    typeChangeTargets = [];
    typeChangeTargetsLoading = false;
    typeChangeTargetsError = false;

    const currentMembership = availableMemberships.find((candidate) => candidate.id === membership.membershipId);
    if (!currentMembership?.stripePriceId) return;

    const candidates = getTypeChangeCandidates(membership);
    const exactPriceTargets = candidates.filter(
      (candidate) => candidate.stripePriceId === currentMembership.stripePriceId,
    );
    const differingPriceTargets = candidates.filter(
      (candidate) => candidate.stripePriceId !== currentMembership.stripePriceId,
    );

    if (differingPriceTargets.length === 0) {
      typeChangeTargets = exactPriceTargets;
      targetMembershipId = exactPriceTargets[0]?.id ?? "";
      return;
    }

    typeChangeTargetsLoading = true;
    const priceIds = [
      currentMembership.stripePriceId,
      ...new Set(
        differingPriceTargets.flatMap((candidate) => (candidate.stripePriceId ? [candidate.stripePriceId] : [])),
      ),
    ];
    const priceResults = await Promise.allSettled(priceIds.map((priceId) => getStripePriceMetadata(priceId)));

    if (requestId !== typeChangeRequestId) return;

    const prices = new Map(
      priceResults.flatMap((result, index) =>
        result.status === "fulfilled" ? ([[priceIds[index], result.value]] as const) : [],
      ),
    );
    const currentPrice = prices.get(currentMembership.stripePriceId);
    const equalPriceTargets = differingPriceTargets.filter((candidate) => {
      if (!candidate.stripePriceId || currentPrice?.unitAmount === null || currentPrice?.unitAmount === undefined) {
        return false;
      }
      const candidatePrice = prices.get(candidate.stripePriceId);
      return (
        candidatePrice?.unitAmount !== null &&
        candidatePrice?.unitAmount === currentPrice.unitAmount &&
        candidatePrice.currency === currentPrice.currency
      );
    });

    typeChangeTargets = [...exactPriceTargets, ...equalPriceTargets];
    targetMembershipId = typeChangeTargets[0]?.id ?? "";
    typeChangeTargetsError = priceResults.some((result) => result.status === "rejected");
    typeChangeTargetsLoading = false;
  }

  async function confirmTypeChange() {
    if (!typeChangeAction || !targetMembershipId) return;

    typeChangeLoading = true;
    try {
      await changeMemberType({ memberId: typeChangeAction.memberId, targetMembershipId });
      typeChangeAction = null;
      targetMembershipId = "";
      toast.success($LL.admin.members.table.membershipTypeChanged());
      await refreshAll();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : error && typeof error === "object" && "message" in error
            ? String(error.message)
            : $LL.error.updateFailed();
      toast.error(message);
    } finally {
      typeChangeLoading = false;
    }
  }

  // Filter state - synced with URL
  let selectedType = $state<string>(urlParams.get("type") ?? "all");
  let selectedStatus = $state<string>(urlParams.get("status") ?? "all");
  // These tabs are about what needs doing now, so they have no year filter
  const TABS_WITHOUT_YEAR = new Set(["awaiting_approval", NOT_RENEWED]);
  const hasYearFilter = $derived(!TABS_WITHOUT_YEAR.has(selectedStatus));
  let selectedYear = $state<string>(
    TABS_WITHOUT_YEAR.has(urlParams.get("status") ?? "all") ? "all" : (urlParams.get("year") ?? "all"),
  );
  function openTab(status: string) {
    selectedStatus = status;
    // A hidden year would still narrow the other tabs' counts
    if (!hasYearFilter) selectedYear = "all";
  }

  const selectedTypeLabel = $derived.by(() => {
    if (selectedType === "all") return $LL.admin.members.table.allTypes();
    const match = membershipTypes.find((type) => type.id === selectedType);
    return match ? getLocalizedTypeName(match.name) : selectedType;
  });

  // The three latest years that have started stay one click away; upcoming and older years go in a menu
  const RECENT_YEARS = 3;
  const yearOptions = $derived(years.map(String));
  const currentYear = academicYearOf(new Date());
  const recentYears = $derived(yearOptions.filter((year) => Number(year) <= currentYear).slice(0, RECENT_YEARS));
  const otherYears = $derived(yearOptions.filter((year) => !recentYears.includes(year)));
  const otherYearSelected = $derived(otherYears.includes(selectedYear));

  // One tab per job an admin comes here to do; the remaining statuses share a menu
  const taskTabs = $derived([
    { value: "all", label: $LL.admin.members.table.all() },
    { value: "active", label: $LL.admin.members.table.active() },
    { value: "awaiting_approval", label: $LL.admin.members.table.awaitingApproval(), todo: true },
    { value: NOT_RENEWED, label: $LL.admin.members.table.notRenewed(), todo: true },
  ]);
  const otherTabs = $derived([
    { value: "awaiting_payment", label: $LL.admin.members.table.awaitingPayment() },
    { value: "resigned", label: $LL.admin.members.table.resigned() },
    { value: "rejected", label: $LL.admin.members.table.rejected() },
  ]);
  const otherTabSelected = $derived(otherTabs.some((tab) => tab.value === selectedStatus));

  // Rows each tab would show when opened, with the current search and type
  const tabCounts = $derived.by(() => {
    const counts: Record<string, number> = {};
    const add = (key: string) => (counts[key] = (counts[key] ?? 0) + 1);
    const inType = (memberships: MembershipData[]) =>
      selectedType === "all" || memberships.some((m) => m.membershipTypeId === selectedType);
    for (const row of data) {
      if (globalFilter && !matchesMemberSearch(row, globalFilter)) continue;
      if (inType([row])) {
        const inYear = selectedYear === "all" || row.membershipStartTime?.getFullYear().toString() === selectedYear;
        if (inYear) add("all");
        if (inYear || TABS_WITHOUT_YEAR.has(row.status)) add(row.status);
      }
      if (notRenewedByRow.has(row.id) && inType(notRenewedMemberships(row))) add(NOT_RENEWED);
    }
    return counts;
  });

  const hasFilters = $derived(
    globalFilter !== "" || selectedYear !== "all" || selectedType !== "all" || selectedStatus !== "all",
  );
  function clearFilters() {
    globalFilter = "";
    selectedYear = "all";
    selectedType = "all";
    selectedStatus = "all";
  }

  function matchesMemberSearch(row: MemberRow, search: string) {
    const { organizationName, firstNames, preferredName, lastName, email, homeMunicipality, secondaryEmails } = row;
    return matchesSearchTokens(search, [
      organizationName,
      firstNames,
      preferredName,
      lastName,
      email,
      homeMunicipality,
      ...secondaryEmails,
    ]);
  }

  // Sync state to URL with debouncing
  $effect(() => {
    // Track all reactive values
    void globalFilter;
    void selectedYear;
    void selectedType;
    void selectedStatus;
    void sorting;
    void pagination;

    // Debounce URL updates to prevent flooding
    const updateTimer = setTimeout(() => {
      // Clear all params first
      for (const key of Array.from(urlParams.keys())) {
        urlParams.delete(key);
      }

      // Add search if present
      if (globalFilter) urlParams.set("search", globalFilter);

      // Add filters if not "all"
      if (selectedYear !== "all") urlParams.set("year", selectedYear);
      if (selectedType !== "all") urlParams.set("type", selectedType);
      if (selectedStatus !== "all") urlParams.set("status", selectedStatus);

      // Add sorting if present
      if (isNonEmpty(sorting)) {
        urlParams.set("sort", sorting[0].id);
        urlParams.set("order", sorting[0].desc ? "desc" : "asc");
      }

      // Add pagination if not defaults
      if (pagination.pageIndex !== 0) urlParams.set("page", pagination.pageIndex.toString());
      if (pagination.pageSize !== 100) urlParams.set("pageSize", pagination.pageSize.toString());

      // Update URL without reloading
      const newUrl = `${page.url.pathname}${urlParams.toString() ? `?${urlParams.toString()}` : ""}`;
      // Navigating to the same URL would cancel a navigation away that is still loading
      if (newUrl === `${page.url.pathname}${page.url.search}`) return;
      goto(newUrl, { replace: true, reset: false });
    }, 300); // 300ms debounce

    // Cancel on re-run and when leaving the page, or a pending update navigates back here
    return () => clearTimeout(updateTimer);
  });

  // Copy to clipboard state
  let copySuccess = $state(false);
  let exportSuccess = $state(false);
  let showExportDialog = $state(false);

  // Canonical export context derived from i18n and current locale
  const exportContext = $derived(createExportContext($LL, $locale));

  // Helper to copy filtered members as text
  async function copyMembersAsText() {
    const filteredRows = table.getFilteredRowModel().rows;

    // Group members by membership type
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const grouped = new Map<string, MemberRow[]>();
    for (const row of filteredRows) {
      const type = getLocalizedTypeName(row.original.membershipTypeName);
      if (!grouped.has(type)) {
        grouped.set(type, []);
      }
      const typeGroup = grouped.get(type);
      if (typeGroup) {
        typeGroup.push(row.original);
      }
    }

    // Build text output
    let text = "";
    for (const [type, members] of grouped) {
      text += `${type}:\n`;
      for (const member of members) {
        text += `  ${formatMemberName(member)}\n`;
      }
      text += "\n";
    }

    // Copy to clipboard
    try {
      await navigator.clipboard.writeText(text.trim());
      copySuccess = true;
      setTimeout(() => {
        copySuccess = false;
      }, 2000);
    } catch (err) {
      console.error("Failed to copy:", err);
    }
  }

  function triggerExportSuccess() {
    exportSuccess = true;
    toast.success($LL.admin.members.table.exported());
    setTimeout(() => {
      exportSuccess = false;
    }, 2000);
  }

  // Export all matching rows in table sort order, across all pages
  function exportCurrentViewAsCSV() {
    const rows = table.getPrePaginatedRowModel().rows.map((r) => r.original);
    if (rows.length === 0) return;

    const csvContent = generateMembersCSV(rows, DEFAULT_EXPORT_COLUMNS, exportContext);

    const timestamp = new Date().toISOString().split("T", 1)[0];
    downloadFile(csvContent, `rekisteri-jasenet-suodatetut-${timestamp}.csv`);

    void logMemberExport({
      count: rows.length,
      filterSummary: `current_view: year=${selectedYear}, type=${selectedType}, status=${selectedStatus}`,
    });

    triggerExportSuccess();
  }

  // Quick export for checked rows
  function exportSelectedRowsAsCSV() {
    const rows = table.getSelectedRowModel().rows.map((r) => r.original);
    if (rows.length === 0) return;

    const csvContent = generateMembersCSV(rows, DEFAULT_EXPORT_COLUMNS, exportContext);

    const timestamp = new Date().toISOString().split("T", 1)[0];
    downloadFile(csvContent, `rekisteri-jasenet-valitut-${timestamp}.csv`);

    void logMemberExport({
      count: rows.length,
      filterSummary: `selected_rows: count=${rows.length}`,
    });

    triggerExportSuccess();
  }

  // Export filtered members as CSV (Google Groups format)
  function exportGoogleGroups(id: string, list: MailingList) {
    const filteredRows = table.getFilteredRowModel().rows.map((r) => r.original);
    const { csv: csvContent, count } = generateGoogleGroupsCSV(filteredRows, list);

    const timestamp = new Date().toISOString().split("T", 1)[0];
    downloadFile(csvContent, `${id}-export-${timestamp}.csv`);

    void logMemberExport({
      count,
      filterSummary: `google_groups: ${list.address}`,
    });

    triggerExportSuccess();
  }

  // Helper to filter memberships based on current filters
  function getFilteredMemberships(allMemberships: MemberRow["allMemberships"]) {
    return allMemberships.filter((membership) => {
      // Year filter
      if (selectedYear !== "all") {
        const membershipYear = membership.membershipStartTime?.getFullYear().toString();
        if (membershipYear !== selectedYear) return false;
      }

      // Type filter
      if (selectedType !== "all" && membership.membershipTypeId !== selectedType) return false;

      // Status filter; "not renewed" keeps every membership in view to show the holder's history
      if (selectedStatus !== "all" && selectedStatus !== NOT_RENEWED && membership.status !== selectedStatus) {
        return false;
      }

      return true;
    });
  }

  // Status color mapping
  function getStatusColor(status: MemberRow["status"]) {
    switch (status) {
      case "active":
        return "default";
      case "awaiting_payment":
        return "secondary";
      case "awaiting_approval":
        return "secondary";
      case "resigned":
        return "destructive";
      case "rejected":
        return "outline";
      default:
        return "outline";
    }
  }

  // Format status for display using i18n
  function formatStatus(status: MemberRow["status"]) {
    const statusLabels = {
      active: $LL.admin.members.table.active(),
      resigned: $LL.admin.members.table.resigned(),
      rejected: $LL.admin.members.table.rejected(),
      awaiting_approval: $LL.admin.members.table.awaitingApproval(),
      awaiting_payment: $LL.admin.members.table.awaitingPayment(),
    } as const;
    return statusLabels[status];
  }

  // With "not renewed", year and type match the lapsed memberships rather than the holder's newest one
  function filteredMemberships(row: TanStackRow<typeof features, MemberRow>): MembershipData[] {
    return selectedStatus === NOT_RENEWED ? notRenewedMemberships(row.original) : [row.original];
  }
  function notRenewedMemberships(row: MemberRow): MembershipData[] {
    const ids = notRenewedByRow.get(row.id) ?? [];
    return row.allMemberships.filter((m) => ids.includes(m.id));
  }

  const yearFilterFn = (row: TanStackRow<typeof features, MemberRow>, _columnId: string, filterValue: string) =>
    filteredMemberships(row).some((m) => m.membershipStartTime?.getFullYear().toString() === filterValue);

  const typeFilterFn = (row: TanStackRow<typeof features, MemberRow>, _columnId: string, filterValue: string) =>
    filteredMemberships(row).some((m) => m.membershipTypeId === filterValue);

  const statusFilterFn = (row: TanStackRow<typeof features, MemberRow>, columnId: string, filterValue: string) =>
    filterValue === NOT_RENEWED ? notRenewedByRow.has(row.id) : row.getValue(columnId) === filterValue;

  // Column definitions
  const columns = $derived<ColumnDef<typeof features, MemberRow>[]>([
    // Only include select column if user has write access
    ...(canWrite
      ? [
          {
            id: "select",
            header: "",
            cell: ({ row }: { row: TanStackRow<typeof features, MemberRow> }) => row.original.id,
            enableSorting: false,
          } satisfies ColumnDef<typeof features, MemberRow>,
        ]
      : []),
    {
      id: "expand",
      header: "",
      cell: ({ row }) => row.original.id,
      enableSorting: false,
    },
    {
      id: "name",
      accessorFn: (row) => formatMemberName(row),
      header: $LL.admin.members.table.name(),
      enableSorting: true,
    },
    {
      accessorKey: "email",
      header: $LL.admin.members.table.email(),
      cell: ({ row }) => row.original.email ?? "-",
      enableSorting: true,
    },
    {
      accessorKey: "membershipTypeId",
      header: $LL.admin.members.table.membershipType(),
      cell: ({ row }) => getLocalizedTypeName(row.original.membershipTypeName),
      enableSorting: true,
      filterFn: typeFilterFn,
    },
    {
      accessorKey: "status",
      header: $LL.admin.members.table.status(),
      cell: ({ row }) => row.original.status,
      enableSorting: true,
      filterFn: statusFilterFn,
    },
    // Hidden column for filtering by year
    {
      accessorKey: "membershipStartTime",
      header: "",
      enableHiding: true,
      enableSorting: false,
      filterFn: yearFilterFn,
    },
  ]);

  // Apply filters
  $effect(() => {
    const filters: ColumnFiltersState = [];

    // Year filter
    if (selectedYear !== "all") {
      filters.push({
        id: "membershipStartTime",
        value: selectedYear,
      });
    }

    // Type filter
    if (selectedType !== "all") {
      filters.push({
        id: "membershipTypeId",
        value: selectedType,
      });
    }

    // Status filter
    if (selectedStatus !== "all") {
      filters.push({
        id: "status",
        value: selectedStatus,
      });
    }

    columnFilters = filters;
  });

  // Reset page to 0 when filters or search change (skip initial mount to respect URL params)
  let initialFiltersApplied = false;
  $effect(() => {
    void globalFilter;
    void selectedYear;
    void selectedType;
    void selectedStatus;

    if (!initialFiltersApplied) {
      initialFiltersApplied = true;
      return;
    }

    untrack(() => {
      if (pagination.pageIndex !== 0) {
        pagination = {
          ...pagination,
          pageIndex: 0,
        };
      }
    });
  });

  // Create table
  const table = createTable({
    features,
    autoResetPageIndex: false,
    get data() {
      return data;
    },
    get columns() {
      return columns;
    },
    state: {
      get sorting() {
        return sorting;
      },
      get columnFilters() {
        return columnFilters;
      },
      get globalFilter() {
        return globalFilter;
      },
      get columnVisibility() {
        return columnVisibility;
      },
      get pagination() {
        return pagination;
      },
      get rowSelection() {
        return rowSelection;
      },
    },
    onSortingChange: (updater) => {
      sorting = typeof updater === "function" ? updater(sorting) : updater;
    },
    onColumnFiltersChange: (updater) => {
      columnFilters = typeof updater === "function" ? updater(columnFilters) : updater;
    },
    onGlobalFilterChange: (updater) => {
      globalFilter = typeof updater === "function" ? updater(globalFilter) : updater;
    },
    onColumnVisibilityChange: (updater) => {
      columnVisibility = typeof updater === "function" ? updater(columnVisibility) : updater;
    },
    onPaginationChange: (updater) => {
      pagination = typeof updater === "function" ? updater(pagination) : updater;
    },
    onRowSelectionChange: (updater) => {
      rowSelection = typeof updater === "function" ? updater(rowSelection) : updater;
    },
    enableRowSelection: true,
    getRowId: (row) => row.id,
    globalFilterFn: (row, _columnId, filterValue) => matchesMemberSearch(row.original, filterValue),
  });

  // Helper to get selected member IDs
  function getSelectedMemberIds(): string[] {
    return Object.keys(rowSelection).filter((id) => rowSelection[id]);
  }

  // Helper to get the count of selected members by status
  function getSelectedMembersByStatus() {
    const selectedIds = getSelectedMemberIds();
    const selectedRows = table.getFilteredRowModel().rows.filter((row) => selectedIds.includes(row.id));
    const now = new Date();
    return countSelectedMembersByStatus(
      selectedRows.map((row) => ({
        status: row.original.status,
        endedActive: row.original.allMemberships.some(
          (m) => m.status === "active" && m.membershipEndTime !== null && m.membershipEndTime < now,
        ),
        notRenewed: notRenewedByRow.has(row.id),
      })),
    );
  }

  // Helper to format a member row as a display name
  function formatMemberName(row: MemberRow): string {
    if (!isPersonMember(row)) {
      return row.organizationName;
    }
    const firstName = row.firstNames ?? "";
    const lastName = row.lastName ?? "";
    return `${firstName} ${lastName}`.trim() || (row.email ?? row.id);
  }

  // Helper to get selected members eligible for approval
  // Only awaiting_approval or awaiting_payment members
  function getSelectedApprovableMembers(): { ids: string[]; names: string[] } {
    const selectedIds = getSelectedMemberIds();
    const eligible = table
      .getFilteredRowModel()
      .rows.filter(
        (row) =>
          selectedIds.includes(row.id) &&
          (row.original.status === "awaiting_approval" || row.original.status === "awaiting_payment"),
      );
    return {
      ids: eligible.map((row) => row.id),
      names: eligible.map((row) => formatMemberName(row.original)),
    };
  }

  // Helper to get selected members eligible for bulk deem resigned.
  // Only active members whose membership period has ended and who haven't renewed
  // or owe no fee — this is stricter than individual deem resigned (which works on
  // any active member) because the bulk action is specifically for the year-end cleanup per §8 p2.
  function getSelectedDeemResignedMembers(): { ids: string[]; names: string[]; checkFirst: boolean[] } {
    const selectedIds = getSelectedMemberIds();
    const eligible = table
      .getFilteredRowModel()
      .rows.filter((row) => selectedIds.includes(row.id) && notRenewedByRow.has(row.id));
    return {
      ids: eligible.flatMap((row) => notRenewedByRow.get(row.id) ?? []),
      names: eligible.map((row) => formatMemberName(row.original)),
      checkFirst: eligible.map((row) => row.original.userId !== null && renewalCheckUsers.has(row.original.userId)),
    };
  }

  // Bulk action handlers
  async function confirmBulkApprove() {
    const { ids: memberIds } = getSelectedApprovableMembers();
    if (memberIds.length === 0) return;

    bulkActionLoading = true;
    try {
      await bulkApproveMembers({ memberIds });
      rowSelection = {};
      showApproveDialog = false;
      await refreshAll();
    } finally {
      bulkActionLoading = false;
    }
  }

  function handleDeemResignedResult(result: {
    notices: {
      sentCount: number;
      failed: DeemedResignedFailuresState["failed"];
    };
  }) {
    const recipientCount = result.notices.sentCount + result.notices.failed.length;
    if (result.notices.failed.length > 0) {
      deemedResignedFailures = {
        processedCount: recipientCount,
        sentCount: result.notices.sentCount,
        failed: result.notices.failed,
      };
      return;
    }

    toast.success(
      $LL.admin.members.table.deemResignedNoticeSentToast({
        processedCount: recipientCount,
        sentCount: result.notices.sentCount,
      }),
    );
  }

  function resolveDeemResignedReason(input: string): string | undefined {
    const trimmed = input.trim();
    if (!trimmed || trimmed === $LL.admin.members.table.deemResignedDefaultReason()) {
      return undefined;
    }
    return trimmed;
  }

  async function confirmBulkDeemResigned() {
    const { ids } = getSelectedDeemResignedMembers();
    if (ids.length === 0) return;

    bulkActionLoading = true;
    try {
      const result = await bulkMarkMembersResigned({
        memberIds: ids,
        reason: resolveDeemResignedReason(deemResignedReason),
      });
      rowSelection = {};
      showDeemResignedDialog = false;
      handleDeemResignedResult(result);
      await refreshAll();
    } finally {
      bulkActionLoading = false;
    }
  }

  // Individual action helpers
  function openIndividualAction(type: IndividualAction, memberId: string, memberName: string) {
    individualAction = { type, memberId, memberName };
    individualReason = type === "deemResigned" ? $LL.admin.members.table.deemResignedDefaultReason() : "";
  }

  async function confirmIndividualAction() {
    if (!individualAction) return;

    const { type, memberId } = individualAction;
    const reason = individualReason || undefined;

    individualActionLoading = true;
    try {
      switch (type) {
        case "approve":
          await approveMember({ memberId });
          break;
        case "deemResigned": {
          const result = await markMemberResigned({
            memberId,
            reason: resolveDeemResignedReason(individualReason),
          });
          handleDeemResignedResult(result);
          break;
        }
        case "resign":
          await resignMember({ memberId, reason });
          break;
        case "reject":
          await rejectMember({ memberId, reason });
          break;
        case "reactivate":
          await reactivateMember({ memberId, reason });
          break;
      }
      individualAction = null;
      await refreshAll();
    } finally {
      individualActionLoading = false;
    }
  }

  function clearSelection() {
    rowSelection = {};
  }

  // Derived values for bulk action visibility
  const selectedCount = $derived(getSelectedMemberIds().length);
  const statusCounts = $derived(getSelectedMembersByStatus());
  const deemResignedSelection = $derived(getSelectedDeemResignedMembers());
  const canApprove = $derived(statusCounts.awaitingApproval + statusCounts.awaitingPayment > 0);
  const canDeemResigned = $derived(statusCounts.eligibleForDeemResigned > 0);
</script>

<div class="space-y-4">
  <!-- Task tabs -->
  <div
    class="flex items-center gap-1 overflow-x-auto border-b"
    role="group"
    aria-label={$LL.admin.members.table.filterStatus()}
  >
    {#each taskTabs as tab (tab.value)}
      {const count = $derived(tabCounts[tab.value] ?? 0)}
      <button
        type="button"
        aria-pressed={selectedStatus === tab.value}
        title={tab.value === NOT_RENEWED ? $LL.admin.members.table.notRenewedHint() : undefined}
        data-testid={`member-tab-${tab.value}`}
        onclick={() => openTab(tab.value)}
        class={[
          "-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors",
          selectedStatus === tab.value
            ? "border-primary text-foreground"
            : "border-transparent text-muted-foreground hover:text-foreground",
        ]}
      >
        {tab.label}
        <span
          class={[
            "rounded-full px-1.5 py-0.5 text-xs tabular-nums",
            tab.todo && count > 0
              ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
              : "bg-muted text-muted-foreground",
          ]}
        >
          {count}
        </span>
      </button>
    {/each}
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        data-testid="member-tab-other"
        class={[
          "-mb-px flex shrink-0 items-center gap-1 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap",
          otherTabSelected
            ? "border-primary text-foreground"
            : "border-transparent text-muted-foreground hover:text-foreground",
        ]}
      >
        {otherTabs.find((tab) => tab.value === selectedStatus)?.label ?? $LL.admin.members.table.otherStatuses()}
        <ChevronDown class="size-4 opacity-70" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="start">
        {#each otherTabs as tab (tab.value)}
          <DropdownMenu.Item onclick={() => openTab(tab.value)}>
            {tab.label}
            <DropdownMenu.Shortcut class="tracking-normal tabular-nums">
              {tabCounts[tab.value] ?? 0}
            </DropdownMenu.Shortcut>
          </DropdownMenu.Item>
        {/each}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
    {#if hasFilters}
      <Button
        variant="ghost"
        size="sm"
        class="ml-auto shrink-0 text-muted-foreground"
        onclick={clearFilters}
        data-testid="clear-filters"
      >
        {$LL.admin.members.table.clearFilters({ count: table.getFilteredRowModel().rows.length })}
      </Button>
    {/if}
  </div>

  <!-- Filters and Search -->
  <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
    <div class="flex flex-wrap items-center gap-3">
      <Input
        placeholder={$LL.admin.members.table.search()}
        type="search"
        class="w-full sm:w-64"
        bind:value={globalFilter}
      />
      <!-- Year Filter -->
      {#if hasYearFilter}
        <div class="flex items-center gap-2">
          <div
            class="flex items-center rounded-md border p-0.5"
            role="group"
            aria-label={$LL.admin.members.table.filterYear()}
            data-testid="year-filter"
          >
            {#each ["all", ...recentYears] as year (year)}
              <Button
                variant={selectedYear === year ? "default" : "ghost"}
                size="sm"
                class="h-7 px-2.5 tabular-nums"
                aria-pressed={selectedYear === year}
                onclick={() => (selectedYear = year)}
              >
                {year === "all" ? $LL.admin.members.table.allYears() : year}
              </Button>
            {/each}
            {#if otherYears.length > 0}
              <DropdownMenu.Root>
                <DropdownMenu.Trigger>
                  {#snippet child({ props })}
                    <Button
                      {...props}
                      variant={otherYearSelected ? "default" : "ghost"}
                      size="sm"
                      class="h-7 px-2.5 tabular-nums"
                    >
                      {otherYearSelected ? selectedYear : $LL.admin.members.table.otherYears()}
                      <ChevronDown class="size-3.5 opacity-70" />
                    </Button>
                  {/snippet}
                </DropdownMenu.Trigger>
                <DropdownMenu.Content align="end">
                  {#each otherYears as year (year)}
                    <DropdownMenu.Item class="tabular-nums" onclick={() => (selectedYear = year)}>
                      {year}
                    </DropdownMenu.Item>
                  {/each}
                </DropdownMenu.Content>
              </DropdownMenu.Root>
            {/if}
          </div>
        </div>
      {/if}

      <!-- Type Filter -->
      <div class="flex items-center gap-2">
        <Select.Root type="single" bind:value={selectedType}>
          <Select.Trigger data-testid="type-filter" aria-label={$LL.admin.members.table.filterType()}>
            {selectedTypeLabel}
          </Select.Trigger>
          <Select.Content>
            <Select.Item value="all">{$LL.admin.members.table.all()}</Select.Item>
            {#each membershipTypes as type (type.id)}
              <Select.Item value={type.id}>{$locale === "fi" ? type.name.fi : type.name.en}</Select.Item>
            {/each}
          </Select.Content>
        </Select.Root>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="default" onclick={copyMembersAsText}>
        {#if copySuccess}
          <Check class="mr-2 size-4" />
          {$LL.admin.members.table.copied()}
        {:else}
          <Copy class="mr-2 size-4" />
          {$LL.admin.members.table.copyAsText()}
        {/if}
      </Button>
      <!-- Export Dropdown -->
      <DropdownMenu.Root>
        <DropdownMenu.Trigger>
          {#snippet child({ props })}
            <Button {...props} variant="outline" size="default" data-testid="export-dropdown-trigger">
              {#if exportSuccess}
                <Check class="mr-2 size-4 text-green-600" />
                {$LL.admin.members.table.exported()}
              {:else}
                <Upload class="mr-2 size-4" />
                {$LL.admin.members.table.export()}
              {/if}
              <ChevronDown class="ml-2 size-4 opacity-70" />
            </Button>
          {/snippet}
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="end" class="w-64">
          <DropdownMenu.Item onclick={exportCurrentViewAsCSV} data-testid="export-current-view">
            <Upload class="mr-2 size-4" />
            <span>{$LL.admin.members.table.exportCurrentView()}</span>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            disabled={table.getSelectedRowModel().rows.length === 0}
            onclick={exportSelectedRowsAsCSV}
            data-testid="export-selected-rows"
          >
            <Upload class="mr-2 size-4" />
            <span>
              {$LL.admin.members.table.exportSelectedRows({ count: table.getSelectedRowModel().rows.length })}
            </span>
          </DropdownMenu.Item>

          <DropdownMenu.Separator />
          <DropdownMenu.Label class="text-xs font-semibold text-muted-foreground">
            {$LL.admin.members.table.googleGroupsSection()}
          </DropdownMenu.Label>
          <p class="px-2 pb-1 text-xs text-muted-foreground">
            {$LL.admin.members.table.googleGroupsLanguageHint()}
          </p>
          {#each Object.entries(MAILING_LISTS) as [id, list] (id)}
            <DropdownMenu.Item onclick={() => exportGoogleGroups(id, list)} data-testid={`export-${id}`}>
              <span>
                {$LL.admin.members.table.exportGoogleGroup({
                  list: `${list.address.split("@", 1)[0]}@`,
                  language: $LL.admin.members.table.googleGroupLanguage[list.language](),
                })}
              </span>
              <DropdownMenu.Shortcut class="tracking-normal tabular-nums">
                {selectGoogleGroupMembers(
                  table.getFilteredRowModel().rows.map((r) => r.original),
                  list,
                ).length}
              </DropdownMenu.Shortcut>
            </DropdownMenu.Item>
          {/each}

          <DropdownMenu.Separator />
          <DropdownMenu.Item onclick={() => (showExportDialog = true)} data-testid="export-custom">
            <SlidersHorizontal class="mr-2 size-4" />
            <span>{$LL.admin.members.table.customExport()}</span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    </div>
  </div>

  <!-- Table and Pagination -->
  <div class="relative">
    <div class="rounded-md border">
      <Table.Root stickyHeader>
        <Table.Header>
          {#each table.getHeaderGroups() as headerGroup (headerGroup.id)}
            <Table.Row>
              {#each headerGroup.headers as header (header.id)}
                <Table.Head>
                  {#if header.column.id === "select"}
                    <Checkbox
                      checked={table.getIsAllPageRowsSelected()}
                      indeterminate={table.getIsSomePageRowsSelected() && !table.getIsAllPageRowsSelected()}
                      onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
                      aria-label={$LL.admin.members.table.selectAll()}
                      data-testid="select-all-checkbox"
                    />
                  {:else if !header.isPlaceholder}
                    {#if header.column.getCanSort()}
                      <Button
                        variant="ghost"
                        size="sm"
                        class="-ml-3 h-8 data-[state=open]:bg-accent"
                        onclick={() => header.column.toggleSorting()}
                      >
                        <FlexRender {header} />
                        <ArrowUpDown class="ml-2 size-4" />
                      </Button>
                    {:else}
                      <FlexRender {header} />
                    {/if}
                  {/if}
                </Table.Head>
              {/each}
            </Table.Row>
          {/each}
        </Table.Header>
        <Table.Body>
          {#each table.getRowModel().rows as row (row.id)}
            <Table.Row data-state={row.getIsSelected() ? "selected" : undefined}>
              {#each row.getVisibleCells() as cell (cell.id)}
                <Table.Cell>
                  {#if cell.column.id === "select"}
                    <Checkbox
                      checked={row.getIsSelected()}
                      onCheckedChange={(value) => row.toggleSelected(!!value)}
                      aria-label={$LL.admin.members.table.selectRow()}
                      data-testid="row-select-checkbox"
                    />
                  {:else if cell.column.id === "expand"}
                    {const expandKey = $derived(row.original.userId ?? row.original.id)}
                    <Button
                      variant="ghost"
                      size="sm"
                      onclick={() => {
                        if (expandedRows.has(expandKey)) {
                          expandedRows = new Set([...expandedRows].filter((key) => key !== expandKey));
                        } else {
                          expandedRows = new Set([...expandedRows, expandKey]);
                        }
                      }}
                    >
                      {#if expandedRows.has(expandKey)}
                        <ChevronDown class="size-4" />
                      {:else}
                        <ChevronRight class="size-4" />
                      {/if}
                    </Button>
                  {:else if cell.column.id === "name" && isPersonMember(row.original) && (row.original.firstNames || row.original.lastName)}
                    <LegalName user={row.original} />
                  {:else if cell.column.id === "status"}
                    <div class="flex flex-wrap items-center gap-1">
                      <Badge variant={getStatusColor(row.original.status)}>
                        {formatStatus(row.original.status)}
                      </Badge>
                      {#if row.original.userId && renewalCheckUsers.has(row.original.userId)}
                        <Badge
                          variant="outline"
                          class="border-amber-500 text-amber-700 dark:text-amber-400"
                          title={$LL.admin.members.table.checkFirstHint()}
                          data-testid="renewal-check-badge"
                        >
                          {$LL.admin.members.table.checkFirst()}
                        </Badge>
                      {/if}
                    </div>
                  {:else if cell.column.id === "membershipTypeId"}
                    {const filteredMemberships = $derived(getFilteredMemberships(row.original.allMemberships))}
                    <div class="flex items-center gap-2">
                      <span>{getLocalizedTypeName(row.original.membershipTypeName)}</span>
                      {#if filteredMemberships.length > 1}
                        <Badge variant="secondary" class="text-xs">
                          {$LL.admin.members.table.membershipsCount({ count: filteredMemberships.length })}
                        </Badge>
                      {/if}
                    </div>
                  {:else}
                    <FlexRender {cell} />
                  {/if}
                </Table.Cell>
              {/each}
            </Table.Row>
            {#if expandedRows.has(row.original.userId ?? row.original.id)}
              {const filteredMemberships = $derived(getFilteredMemberships(row.original.allMemberships))}
              <Table.Row class="bg-muted/50">
                <Table.Cell colspan={columns.length}>
                  <div class="p-4">
                    <!-- Details section: User Details for persons, Organization Details for associations -->
                    {#if isPersonMember(row.original)}
                      <div class="mb-4 space-y-2">
                        <h4 class="font-semibold">{$LL.admin.members.table.userDetails()}</h4>
                        <dl class="grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
                          <div>
                            <dt class="text-muted-foreground">{$LL.admin.members.table.userIdLabel()}</dt>
                            <dd class="font-mono">{row.original.userId}</dd>
                          </div>
                          <div>
                            <dt class="text-muted-foreground">{$LL.admin.members.table.emailLabel()}</dt>
                            <dd>{row.original.email ?? "-"}</dd>
                          </div>
                          <div>
                            <dt class="text-muted-foreground">{$LL.admin.members.table.municipalityLabel()}</dt>
                            <dd>{row.original.homeMunicipality ?? "-"}</dd>
                          </div>
                          <div>
                            <dt class="text-muted-foreground">{$LL.admin.members.table.preferredLanguageLabel()}</dt>
                            <dd>
                              {#if row.original.preferredLanguage === "finnish"}
                                {$LL.user.preferredLanguageOptions.finnish()}
                              {:else if row.original.preferredLanguage === "english"}
                                {$LL.user.preferredLanguageOptions.english()}
                              {:else}
                                {$LL.user.preferredLanguageOptions.unspecified()}
                              {/if}
                            </dd>
                          </div>
                          <div>
                            <dt class="text-muted-foreground">{$LL.admin.members.table.emailAllowedLabel()}</dt>
                            <dd>
                              {row.original.isAllowedEmails
                                ? $LL.admin.members.table.yes()
                                : $LL.admin.members.table.no()}
                            </dd>
                          </div>
                          {#if row.original.secondaryEmails.length > 0}
                            <div class="col-span-2">
                              <dt class="text-muted-foreground">{$LL.admin.members.table.secondaryEmailsLabel()}</dt>
                              <dd class="break-all">{row.original.secondaryEmails.join(", ")}</dd>
                            </div>
                          {/if}
                        </dl>
                      </div>
                    {:else}
                      <div class="mb-4 space-y-2">
                        <h4 class="font-semibold">{$LL.admin.members.organizationDetails()}</h4>
                        <dl class="grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
                          <div>
                            <dt class="text-muted-foreground">{$LL.admin.members.organizationName()}</dt>
                            <dd>{row.original.organizationName}</dd>
                          </div>
                        </dl>
                      </div>
                    {/if}

                    <!-- Filtered Memberships -->
                    <div class="space-y-3">
                      <h4 class="font-semibold">
                        {#if filteredMemberships.length !== row.original.membershipCount}
                          {$LL.admin.members.table.memberships()} ({$LL.admin.members.table.membershipsOf({
                            filtered: filteredMemberships.length,
                            total: row.original.membershipCount,
                          })})
                        {:else}
                          {$LL.admin.members.table.memberships()} ({filteredMemberships.length})
                        {/if}
                      </h4>
                      <div class="space-y-3">
                        {#each filteredMemberships as membership (membership.id)}
                          {const memberName = $derived(formatMemberName(row.original))}
                          <div class="rounded-md border p-4">
                            <div class="mb-3 grid gap-2 text-sm md:grid-cols-3">
                              <div>
                                <dt class="text-muted-foreground">{$LL.admin.members.table.typeLabel()}</dt>
                                <dd class="font-medium">{getLocalizedTypeName(membership.membershipTypeName)}</dd>
                              </div>
                              <div>
                                <dt class="text-muted-foreground">{$LL.admin.members.table.periodLabel()}</dt>
                                <dd>
                                  {membership.membershipStartTime
                                    ? formatDate(membership.membershipStartTime, $locale)
                                    : "-"} - {membership.membershipEndTime
                                    ? formatDate(membership.membershipEndTime, $locale)
                                    : "-"}
                                </dd>
                              </div>
                              <div>
                                <dt class="text-muted-foreground">{$LL.admin.members.table.priceLabel()}</dt>
                                <dd class="font-mono text-xs">
                                  {membership.membershipStripePriceId ?? "-"}
                                </dd>
                              </div>
                              <div>
                                <dt class="text-muted-foreground">{$LL.admin.members.table.statusLabel()}</dt>
                                <dd>
                                  <Badge variant={getStatusColor(membership.status)}>
                                    {formatStatus(membership.status)}
                                  </Badge>
                                </dd>
                              </div>
                              <div>
                                <dt class="text-muted-foreground">{$LL.admin.members.table.createdLabel()}</dt>
                                <dd>{formatDateTime(membership.createdAt, $locale)}</dd>
                              </div>
                              {#if membership.stripeSessionId}
                                <div>
                                  <dt class="text-muted-foreground">{$LL.admin.members.table.stripeSessionLabel()}</dt>
                                  <dd class="font-mono text-xs">{membership.stripeSessionId}</dd>
                                </div>
                              {/if}
                              <div class="md:col-span-3">
                                <dt class="text-muted-foreground">{$LL.admin.members.table.descriptionLabel()}</dt>
                                <dd class="whitespace-pre-wrap">
                                  {membership.description || $LL.admin.members.table.descriptionFallback()}
                                </dd>
                              </div>
                            </div>

                            <!-- Admin Actions per membership (only for admins with write access) -->
                            {#if canWrite}
                              {#if membership.status === "awaiting_approval"}
                                <div class="flex gap-2 border-t pt-3">
                                  {#if canChangeMemberType(membership)}
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      data-testid={`change-membership-type-${membership.id}`}
                                      onclick={() => openTypeChange(membership.id, memberName, membership)}
                                    >
                                      {$LL.admin.members.table.changeMembershipType()}
                                    </Button>
                                  {/if}
                                  <Button
                                    size="sm"
                                    variant="default"
                                    onclick={() => openIndividualAction("approve", membership.id, memberName)}
                                  >
                                    {$LL.admin.members.table.approve()}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="destructive"
                                    onclick={() => openIndividualAction("reject", membership.id, memberName)}
                                  >
                                    {$LL.admin.members.table.reject()}
                                  </Button>
                                </div>
                              {:else if membership.status === "resigned" || membership.status === "rejected"}
                                <div class="flex gap-2 border-t pt-3">
                                  <Button
                                    size="sm"
                                    variant="default"
                                    onclick={() => openIndividualAction("reactivate", membership.id, memberName)}
                                  >
                                    {$LL.admin.members.table.reactivate()}
                                  </Button>
                                </div>
                              {:else if membership.status === "awaiting_payment"}
                                <div class="flex gap-2 border-t pt-3">
                                  <Button
                                    size="sm"
                                    variant="default"
                                    onclick={() => openIndividualAction("approve", membership.id, memberName)}
                                  >
                                    {$LL.admin.members.table.approve()}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="destructive"
                                    onclick={() => openIndividualAction("reject", membership.id, memberName)}
                                  >
                                    {$LL.admin.members.table.reject()}
                                  </Button>
                                </div>
                              {:else if membership.status === "active"}
                                <div class="flex gap-2 border-t pt-3">
                                  {#if canChangeMemberType(membership)}
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      data-testid={`change-membership-type-${membership.id}`}
                                      onclick={() => openTypeChange(membership.id, memberName, membership)}
                                    >
                                      {$LL.admin.members.table.changeMembershipType()}
                                    </Button>
                                  {/if}
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onclick={() => openIndividualAction("deemResigned", membership.id, memberName)}
                                  >
                                    {$LL.admin.members.table.deemResigned() +
                                      " (" +
                                      page.data.customizations.memberResignRule +
                                      ")"}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="destructive"
                                    onclick={() => openIndividualAction("resign", membership.id, memberName)}
                                  >
                                    {$LL.admin.members.table.resignMembership() +
                                      " (" +
                                      page.data.customizations.memberResignRule +
                                      ")"}
                                  </Button>
                                </div>
                              {/if}
                            {/if}
                          </div>
                        {/each}
                      </div>
                    </div>
                  </div>
                </Table.Cell>
              </Table.Row>
            {/if}
          {/each}
        </Table.Body>
      </Table.Root>
    </div>

    <!-- Pagination -->
    <div class="mt-4 flex min-h-12 flex-wrap items-center justify-between gap-2">
      <div class="text-sm text-muted-foreground">
        {$LL.admin.members.table.showing({
          start: table.getFilteredRowModel().rows.length === 0 ? 0 : pagination.pageIndex * pagination.pageSize + 1,
          end: Math.min((pagination.pageIndex + 1) * pagination.pageSize, table.getFilteredRowModel().rows.length),
          total: table.getFilteredRowModel().rows.length,
        })}
      </div>
      <div class="flex gap-2">
        <Button variant="outline" size="sm" onclick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>
          {$LL.admin.members.table.previous()}
        </Button>
        <Button variant="outline" size="sm" onclick={() => table.nextPage()} disabled={!table.getCanNextPage()}>
          {$LL.admin.members.table.next()}
        </Button>
      </div>
    </div>

    <!-- Floating Bulk Action Toolbar (only for admins with write access) -->
    {#if canWrite && selectedCount > 0}
      <div class="pointer-events-none sticky bottom-4 z-40 mt-3 flex min-h-12 items-center justify-center lg:-mt-12">
        <div
          class="pointer-events-auto flex max-h-12 max-w-full items-center gap-3 overflow-x-auto rounded-lg border bg-popover/95 px-4 py-1.5 text-popover-foreground shadow-lg ring-1 ring-border/50 backdrop-blur-sm"
          data-testid="bulk-action-toolbar"
        >
          <span class="text-sm font-medium whitespace-nowrap">
            {$LL.admin.members.table.selectedCount({ count: selectedCount })}
          </span>
          <div class="flex items-center gap-2">
            {#if canApprove}
              <Button
                size="sm"
                variant="default"
                onclick={() => (showApproveDialog = true)}
                disabled={bulkActionLoading}
                data-testid="bulk-approve-button"
              >
                {$LL.admin.members.table.bulkApprove({
                  count: statusCounts.awaitingApproval + statusCounts.awaitingPayment,
                })}
              </Button>
            {/if}
            {#if canDeemResigned}
              <Button
                size="sm"
                variant="outline"
                onclick={() => {
                  deemResignedReason = $LL.admin.members.table.deemResignedDefaultReason();
                  showDeemResignedDialog = true;
                }}
                disabled={bulkActionLoading}
                data-testid="bulk-deem-resigned-button"
              >
                {$LL.admin.members.table.bulkDeemResigned({ count: statusCounts.eligibleForDeemResigned })}
              </Button>
            {/if}
          </div>
          <Button size="sm" variant="ghost" onclick={clearSelection} disabled={bulkActionLoading}>
            {$LL.admin.members.table.clearSelection()}
          </Button>
        </div>
      </div>
    {/if}
  </div>
</div>

<!-- Bulk Approve Confirmation Dialog -->
<AlertDialog.Root bind:open={showApproveDialog}>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>
        {$LL.admin.members.table.confirmApproveTitle({
          count: statusCounts.awaitingApproval + statusCounts.awaitingPayment,
        })}
      </AlertDialog.Title>
      <AlertDialog.Description>
        {$LL.admin.members.table.confirmApproveDescription()}
      </AlertDialog.Description>
    </AlertDialog.Header>
    <ul class="max-h-48 list-disc overflow-y-auto pl-5 text-sm">
      {#each getSelectedApprovableMembers().names as name, i (i)}
        <li>{name}</li>
      {/each}
    </ul>
    <AlertDialog.Footer>
      <AlertDialog.Cancel disabled={bulkActionLoading}>
        {$LL.admin.members.table.cancel()}
      </AlertDialog.Cancel>
      <AlertDialog.Action onclick={confirmBulkApprove} disabled={bulkActionLoading}>
        {$LL.admin.members.table.confirm()}
      </AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>

<!-- Membership Type Correction Dialog -->
<AlertDialog.Root
  open={typeChangeAction !== null}
  onOpenChange={(open) => {
    if (open) return;
    typeChangeRequestId++;
    typeChangeAction = null;
    targetMembershipId = "";
    typeChangeTargets = [];
    typeChangeTargetsLoading = false;
    typeChangeTargetsError = false;
  }}
>
  <AlertDialog.Content>
    {#if typeChangeAction}
      <AlertDialog.Header>
        <AlertDialog.Title>{$LL.admin.members.table.changeMembershipTypeTitle()}</AlertDialog.Title>
        <AlertDialog.Description>
          {$LL.admin.members.table.changeMembershipTypeDescription({ name: typeChangeAction.memberName })}
        </AlertDialog.Description>
      </AlertDialog.Header>

      {#if typeChangeTargetsLoading}
        <p class="text-sm text-muted-foreground">{$LL.common.loading()}</p>
      {:else if typeChangeTargets.length > 0}
        <div class="space-y-2">
          <label for="target-membership-type" class="text-sm font-medium">
            {$LL.admin.members.table.newMembershipType()}
          </label>
          <NativeSelect.Root id="target-membership-type" bind:value={targetMembershipId}>
            {#each typeChangeTargets as target (target.id)}
              <NativeSelect.Option value={target.id}>
                {getLocalizedTypeName(target.membershipTypeName)}
              </NativeSelect.Option>
            {/each}
          </NativeSelect.Root>
        </div>
      {:else if !typeChangeTargetsError}
        <p class="text-sm text-muted-foreground" data-testid="no-compatible-membership-type">
          {$LL.admin.members.table.noCompatibleMembershipType()}
        </p>
      {/if}

      {#if typeChangeTargetsError}
        <p class="text-sm text-destructive">{$LL.admin.memberships.failedToLoadPrice()}</p>
      {/if}

      <p class="text-sm text-muted-foreground">
        {$LL.admin.members.table.changeMembershipTypeNote()}
      </p>

      <AlertDialog.Footer>
        <AlertDialog.Cancel disabled={typeChangeLoading}>
          {$LL.admin.members.table.cancel()}
        </AlertDialog.Cancel>
        <AlertDialog.Action
          data-testid="confirm-membership-type-change"
          onclick={confirmTypeChange}
          disabled={typeChangeLoading || typeChangeTargetsLoading || !targetMembershipId}
        >
          {$LL.admin.members.table.confirm()}
        </AlertDialog.Action>
      </AlertDialog.Footer>
    {/if}
  </AlertDialog.Content>
</AlertDialog.Root>

<!-- Bulk Deem Resigned Confirmation Dialog -->
<AlertDialog.Root
  bind:open={
    () => showDeemResignedDialog,
    (open) => {
      if (!open && bulkActionLoading) return;
      showDeemResignedDialog = open;
    }
  }
>
  <AlertDialog.Content escapeKeydownBehavior={bulkActionLoading ? "ignore" : "close"}>
    <AlertDialog.Header>
      <AlertDialog.Title>
        {$LL.admin.members.table.confirmDeemResignedTitle({
          count: statusCounts.eligibleForDeemResigned,
        })}
      </AlertDialog.Title>
      <AlertDialog.Description>
        {$LL.admin.members.table.confirmDeemResignedDescription()}
      </AlertDialog.Description>
    </AlertDialog.Header>
    {#if statusCounts.renewed > 0}
      <p class="text-sm text-muted-foreground" data-testid="deem-resigned-renewed-skipped">
        {$LL.admin.members.table.deemResignedSkipsRenewed({ count: statusCounts.renewed })}
      </p>
    {/if}
    <ul class="max-h-48 list-disc overflow-y-auto pl-5 text-sm">
      {#each deemResignedSelection.names as name, i (i)}
        <li>
          {name}
          {#if deemResignedSelection.checkFirst[i]}
            <span class="text-amber-700 dark:text-amber-400">({$LL.admin.members.table.checkFirst()})</span>
          {/if}
        </li>
      {/each}
    </ul>
    <div class="space-y-2">
      <label for="deem-resigned-reason" class="text-sm font-medium">
        {$LL.admin.members.table.deemResignedReasonLabel()}
      </label>
      <Input id="deem-resigned-reason" bind:value={deemResignedReason} class="text-sm" />
    </div>
    <AlertDialog.Footer>
      <AlertDialog.Cancel disabled={bulkActionLoading}>
        {$LL.admin.members.table.cancel()}
      </AlertDialog.Cancel>
      <AlertDialog.Action onclick={confirmBulkDeemResigned} disabled={bulkActionLoading || !deemResignedReason.trim()}>
        {$LL.admin.members.table.confirm()}
      </AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>

<!-- Individual Action Confirmation Dialog -->
<AlertDialog.Root
  bind:open={
    () => individualAction !== null,
    (open) => {
      if (!open && !individualActionLoading) individualAction = null;
    }
  }
>
  <AlertDialog.Content escapeKeydownBehavior={individualActionLoading ? "ignore" : "close"}>
    {#if individualAction}
      <AlertDialog.Header>
        <AlertDialog.Title>
          {#if individualAction.type === "approve"}
            {$LL.admin.members.table.confirmApproveSingleTitle()}
          {:else if individualAction.type === "deemResigned"}
            {$LL.admin.members.table.confirmDeemResignedSingleTitle()}
          {:else if individualAction.type === "resign"}
            {$LL.admin.members.table.confirmResignSingleTitle()}
          {:else if individualAction.type === "reject"}
            {$LL.admin.members.table.confirmRejectSingleTitle()}
          {:else}
            {$LL.admin.members.table.confirmReactivateSingleTitle()}
          {/if}
        </AlertDialog.Title>
        <AlertDialog.Description>
          {#if individualAction.type === "approve"}
            {$LL.admin.members.table.confirmApproveSingleDescription({ name: individualAction.memberName })}
          {:else if individualAction.type === "deemResigned"}
            {$LL.admin.members.table.confirmDeemResignedSingleDescription({ name: individualAction.memberName })}
          {:else if individualAction.type === "resign"}
            {$LL.admin.members.table.confirmResignSingleDescription({ name: individualAction.memberName })}
          {:else if individualAction.type === "reject"}
            {$LL.admin.members.table.confirmRejectSingleDescription({ name: individualAction.memberName })}
          {:else}
            {$LL.admin.members.table.confirmReactivateSingleDescription({ name: individualAction.memberName })}
          {/if}
        </AlertDialog.Description>
      </AlertDialog.Header>
      {#if individualAction.type !== "approve"}
        <div class="space-y-2">
          <label for="individual-reason" class="text-sm font-medium">
            {individualAction.type === "deemResigned"
              ? $LL.admin.members.table.deemResignedReasonLabel()
              : $LL.admin.members.table.reasonLabel()}
          </label>
          <Input id="individual-reason" bind:value={individualReason} class="text-sm" />
        </div>
      {/if}
      <AlertDialog.Footer>
        <AlertDialog.Cancel disabled={individualActionLoading}>
          {$LL.admin.members.table.cancel()}
        </AlertDialog.Cancel>
        <AlertDialog.Action
          onclick={confirmIndividualAction}
          disabled={individualActionLoading || (individualAction.type === "deemResigned" && !individualReason.trim())}
        >
          {$LL.admin.members.table.confirm()}
        </AlertDialog.Action>
      </AlertDialog.Footer>
    {/if}
  </AlertDialog.Content>
</AlertDialog.Root>

<!-- Deemed-Resigned Notice Failures Dialog -->
<DeemedResignedFailuresDialog bind:result={deemedResignedFailures} />

<!-- Advanced Export Dialog -->
<ExportDialog
  bind:open={showExportDialog}
  allMembers={data}
  selectedMembers={table.getSelectedRowModel().rows.map((r) => r.original)}
  {notRenewedMemberships}
  {membershipTypes}
  {years}
  currentYearFilter={selectedYear}
  currentTypeFilter={selectedType}
  currentStatusFilter={selectedStatus}
/>
