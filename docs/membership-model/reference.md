# Membership model reference

This is the implementation reference for the membership model redesign summarized in [README.md](./README.md). It specifies the invariants, target schema, workflows, legacy CSV import rules, migration derivation rules, rollout plan, and required test scenarios.

## Current model on main

Before cutover, `src/lib/server/db/schema.ts` stores one `membership` row per fee period of a `membership_type`, and one `member` row per user (or organization) per `membership` with `status` in `awaiting_payment`, `awaiting_approval`, `active`, `resigned`, `rejected`.

Since #278, `src/lib/server/membership/status.ts` (`membershipTypesAt` / `membershipTypeAt`) is the single place deciding who is a member. It treats any user with an `active` `member` row as a member regardless of `membership.endTime` and returns the latest started type (or earliest upcoming type when no period has started yet). Meeting attendance, OIDC access/claims, and QR verification already read membership status from this module. Some UI views still label past fee periods as "ended", which is presentation only.

## Invariants

These 15 rules define the correctness boundary:

1. One person or organization has one stable `member` aggregate.
2. A member has at most one approved membership type at a time.
3. Paying a renewal never approves, renews, or ends legal membership.
4. No failed, expired, or abandoned checkout rejects an application.
5. Only a confirmed board or admin action changes an active membership to `ended`.
6. Overdue members retain all membership rights until that action, including QR verification, meeting attendance, and OIDC access.
7. Imported inference may be rebuilt. Confirmed events are immutable and may only be corrected by appending a new event.
8. A fee is due only when a `required` obligation exists. Lack of a payment row alone does not create debt.
9. A required obligation is settled only by a successful, non-refunded, non-invalidated payment for that obligation.
10. Live Stripe or manual activity and confirmed membership events always take precedence over imported inference.
11. A paid application or type change cannot be approved until its target obligation is settled. Direct admin activation is the separate exception and requires an explicit waiver with a reason.
12. Each membership type has at most one application target. A purchasable type without a valid target is unavailable until a valid period is selected; the system never falls back to an older or expired period.
13. A new applicant owes the selected application fee period, not an earlier period. Board approval activates membership immediately regardless of that fee period's display dates.
14. Ending membership cancels every unsettled obligation. Rejoining never revives old debt.
15. Published fee-period dates and deadlines are immutable.

### Concurrency and locking

- Membership decisions lock the stable `member` row and append the event plus snapshot update in one transaction.
- Payment state changes and non-payment actions lock the relevant `membershipObligation` before deciding whether it is settled.
- Transactions that lock both must lock `member` before `membershipObligation`. Consistent lock ordering prevents a race between a late payment and a bulk non-payment decision from ending a member who just paid.

## Legacy-to-target concept map

The redesign separates legal membership, annual fees, applications, and Stripe checkout state instead of renaming tables in place.

### Data concepts

| Legacy concept                                           | Target concept                                            | Semantic change                                                                                                                |
| -------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `membership_type`                                        | `membershipType`                                          | Remains the stable category. Payment and student-verification policies move here because they describe the type, not one year. |
| `membership`                                             | `membershipFeePeriod`                                     | Represents a dated fee and application target for one type, not the duration of legal membership.                              |
| One `member` row per user and `membership`               | One stable `member` per person or organization            | Annual rows collapse into one current snapshot; history moves to events, obligations, and payments.                            |
| `member.membership_id`                                   | No direct replacement                                     | Type moves to `membershipTypeId` or `pendingMembershipTypeId`; relevant fee periods live on obligations, payments, and events. |
| `member.status`                                          | `member.status` + `membershipEvent`                       | Status stays a query-friendly snapshot while events record how it was reached. Renewal payment never changes status.           |
| `resigned` status                                        | `ended` status + reason-specific event                    | Voluntary resignation, non-payment, and expulsion share one neutral status and stay distinct in history.                       |
| `membership.start_time` / `end_time` as membership dates | `currentMembershipStartedAt` / `currentMembershipEndedAt` | Legal membership spans fee periods; period dates remain fee and display metadata.                                              |
| `member.stripe_session_id`                               | `payment.stripeSessionId`                                 | A member can have multiple checkout attempts; Stripe state belongs to a payment attempt.                                       |
| Paid annual `member` row                                 | `membershipObligation` + `payment` attempts               | Obligations record why and when money is due; payments record attempts and settlement evidence.                                |
| `member.description`                                     | `member.applicationMotive` + event `data`                 | Stable row holds the latest application motive; decisions, reasons, and corrections belong in events.                          |
| `membership.requires_student_verification`               | `membershipType.requiresStudentVerification`              | Verification is a type-level policy so it cannot drift between annual periods.                                                 |
| `membership.stripe_price_id`                             | `membershipFeePeriod.stripePriceId`                       | Stripe Price remains the expected fee source; charged amount and currency belong on each payment.                              |
| Generic `audit_log` membership entries                   | `membershipEvent` + `audit_log`                           | Events are durable domain history; `audit_log` remains operational/security traceability and migration input.                  |

### Operation concepts

| Legacy operation                              | Target operation                                                                                                                                                                      |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Buy first annual membership                   | Create or reuse the stable `member`, issue an `application` obligation, record payment attempts, then append application and board-decision events.                                   |
| Buy next annual membership                    | Issue and settle a `renewal` obligation. Do not create another member, change status, or require approval when the type is unchanged.                                                 |
| Buy a different membership type               | Keep the approved type, set `pendingMembershipTypeId`, issue a `type_change` obligation, and append request/decision events. Approved type changes only on approval.                  |
| Correct a type by replacing `membership_id`   | Update the stable snapshot and relevant obligation/payment provenance, and append a `membership_decision_corrected` event.                                                            |
| Reject, resign, or remove an annual row       | Append the reason-specific event, update the snapshot, and cancel unsettled obligations where required.                                                                               |
| Create a fee period and make it available     | Save a draft, validate and publish it (creating renewal obligations), then separately mark it `acceptsApplications`.                                                                  |
| Merge user accounts by moving N `member` rows | If one account owns a stable `member`, transfer it and its full history. If both accounts own one, classify and reconcile histories explicitly rather than guessing from a row count. |

### UI vocabulary

Member-facing views keep one membership card and a familiar history, while separating legal membership state from fee/payment state underneath. Admin views show the stable legal membership once, a chronological activity history combining events and payments with provenance, and fee-period obligations separately. Admin screens should call dated products "fee periods" rather than "membership periods". User merges should describe transferring the stable membership and its history instead of reporting a "moved memberships" count that can only be 0 or 1.

## Data model

Column names below use application-level camelCase. Drizzle migrations continue to use PostgreSQL `snake_case`.

### `membershipType`

| Column                           | Type                             | Notes                                                               |
| -------------------------------- | -------------------------------- | ------------------------------------------------------------------- |
| `id`                             | `TEXT PK`                        | Stable identifier, e.g. `varsinainen-jasen`                         |
| `name`                           | `JSONB (LocalizedString)`        | Display name                                                        |
| `description`                    | `JSONB (LocalizedString)`        | Optional description                                                |
| `purchasable`                    | `BOOLEAN`                        | Users may choose this type in self-service flows                    |
| `requiresPayment`                | `BOOLEAN`                        | Members of this type normally receive annual fee obligations        |
| `requiresStudentVerification`    | `BOOLEAN`                        | Requires valid student verification for checkout                    |
| `legacyInferenceThroughPeriodId` | `TEXT FK -> membershipFeePeriod` | Last fully billed legacy period; nullable until import finalization |
| `createdAt`, `updatedAt`         | `TIMESTAMPTZ`                    | Standard timestamps                                                 |

`purchasable` and `requiresPayment` are independent (for example, an honorary type is neither). A payable zero-fee period uses a zero-value Stripe Price and still creates obligations; a type with `requiresPayment = false` creates no obligations and cannot configure a Stripe Price.

### `membershipFeePeriod`

Describes a dated fee and application target for one type, never the duration of legal membership.

| Column / Constraint      | Type                                           | Notes                                                                             |
| ------------------------ | ---------------------------------------------- | --------------------------------------------------------------------------------- |
| `id`                     | `TEXT PK`                                      |                                                                                   |
| `membershipTypeId`       | `TEXT FK -> membershipType`                    |                                                                                   |
| `startDate`              | `DATE`                                         | Coverage and display start                                                        |
| `endDate`                | `DATE`                                         | Coverage and display end (`endDate >= startDate`)                                 |
| `dueDate`                | `DATE`                                         | Payment deadline                                                                  |
| `nonPaymentActionAt`     | `DATE`                                         | Earliest allowed bulk non-payment action (`nonPaymentActionAt > dueDate`)         |
| `stripePriceId`          | `TEXT`                                         | Required before publication when `requiresPayment = true`; forbidden when `false` |
| `publishedAt`            | `TIMESTAMPTZ`                                  | Null while draft                                                                  |
| `acceptsApplications`    | `BOOLEAN`                                      | Active self-service target for new/returning applications                         |
| `createdAt`, `updatedAt` | `TIMESTAMPTZ`                                  | Standard timestamps                                                               |
| `UNIQUE`                 | `(membershipTypeId, startDate)`                | One period per type and start date                                                |
| `PARTIAL UNIQUE`         | `(membershipTypeId) WHERE acceptsApplications` | At most one application target per type                                           |

- New periods start as drafts and pre-fill by shifting the previous period's dates (no global calendar-settings UI).
- Publishing a period atomically creates `renewal` obligations for applicable active members, never creates Stripe sessions, and never sends messages.
- After publication, `membershipTypeId`, all four dates, and `stripePriceId` are immutable.
- `acceptsApplications` moves atomically between published periods with explicit confirmation. A target may be current or upcoming, becomes invalid after `endDate`, and never falls back to an older period.

### `member`

| Column / Constraint          | Type                          | Notes                                                                  |
| ---------------------------- | ----------------------------- | ---------------------------------------------------------------------- |
| `id`                         | `TEXT PK`                     | Stable across resignation, rejoining, and type changes                 |
| `userId`                     | `TEXT FK -> user`             | Null for an organization member                                        |
| `organizationName`           | `TEXT`                        | Null for an individual member                                          |
| `status`                     | `ENUM`                        | `awaiting_payment`, `awaiting_approval`, `active`, `ended`, `rejected` |
| `membershipTypeId`           | `TEXT FK -> membershipType`   | Most recently board-approved type; null if never approved              |
| `pendingMembershipTypeId`    | `TEXT FK -> membershipType`   | Type currently requested; null otherwise                               |
| `currentMembershipStartedAt` | `TIMESTAMPTZ`                 | Start of current or most recently ended continuous interval            |
| `currentMembershipEndedAt`   | `TIMESTAMPTZ`                 | End of most recently ended interval; null while active                 |
| `applicationMotive`          | `TEXT`                        | Latest application motive; never reused as an end reason               |
| `createdAt`, `updatedAt`     | `TIMESTAMPTZ`                 | Standard timestamps                                                    |
| `CHECK`                      | `userId XOR organizationName` | Exactly one identity form                                              |
| `UNIQUE`                     | `(userId)`                    | One stable member per user (PostgreSQL allows multiple nulls)          |

- An ended member retains `membershipTypeId` for display.
- A never-approved applicant keeps `membershipTypeId = null` and stores the requested type in `pendingMembershipTypeId`.
- During an active member's type change, `membershipTypeId` stays the current type and `pendingMembershipTypeId` holds the requested type.
- Rejoining replaces `currentMembershipStartedAt` and clears `currentMembershipEndedAt` on approval; earlier intervals remain in `membershipEvent`.

### `membershipEvent`

Durable domain history, separate from `audit_log` (whose write failure must not abort a domain operation). Operational command details such as bulk vs. individual invocation stay in `audit_log`.

| Column                  | Type                             | Notes                                                |
| ----------------------- | -------------------------------- | ---------------------------------------------------- |
| `id`                    | `TEXT PK`                        |                                                      |
| `memberId`              | `TEXT FK -> member`              |                                                      |
| `eventType`             | `ENUM`                           | See list below                                       |
| `effectiveAt`           | `TIMESTAMPTZ`                    | When the change legally or inferentially took effect |
| `recordedAt`            | `TIMESTAMPTZ`                    | When the system recorded it                          |
| `source`                | `ENUM`                           | `admin`, `system`, `imported`, `migration`           |
| `certainty`             | `ENUM`                           | `confirmed`, `inferred`                              |
| `actorUserId`           | `TEXT FK -> user`                | Nullable for migration/import                        |
| `relatedEventId`        | `TEXT FK -> membershipEvent`     | Corrected or superseded event when applicable        |
| `membershipFeePeriodId` | `TEXT FK -> membershipFeePeriod` | Optional relevant fee period                         |
| `data`                  | `JSONB`                          | Schema-validated reason and type details             |

Initial `eventType` values (14):

- Applications: `application_submitted`, `application_approved`, `application_rejected`
- Type changes: `type_change_requested`, `type_changed`, `type_change_rejected`
- Endings: `resigned_voluntarily`, `deemed_resigned_nonpayment`, `expelled`
- Legacy inference: `legacy_membership_started_inferred`, `legacy_resignation_inferred`, `legacy_rejoin_inferred`, `legacy_type_changed_inferred`
- Corrections: `membership_decision_corrected`

Confirmed events are append-only. Fixing an admin mistake appends `membership_decision_corrected` pointing to the wrong event and updates the `member` snapshot in the same transaction, without requiring the member to reapply or pay. Imported inferred events are derived data and may be deleted and rebuilt from imported evidence, never touching confirmed events.

### `membershipObligation`

Created only when a fee is actually issued to a member; never backfilled for historical imports.

| Column / Constraint      | Type                                    | Notes                                                                       |
| ------------------------ | --------------------------------------- | --------------------------------------------------------------------------- |
| `id`                     | `TEXT PK`                               |                                                                             |
| `memberId`               | `TEXT FK -> member`                     |                                                                             |
| `membershipFeePeriodId`  | `TEXT FK -> membershipFeePeriod`        |                                                                             |
| `kind`                   | `ENUM`                                  | `renewal`, `application`, `type_change`                                     |
| `disposition`            | `ENUM`                                  | `required`, `waived`, `cancelled`                                           |
| `dispositionReason`      | `TEXT`                                  | Required for `waived`; optional for `cancelled`                             |
| `createdAt`, `updatedAt` | `TIMESTAMPTZ`                           | Standard timestamps                                                         |
| `UNIQUE`                 | `(memberId, membershipFeePeriodId)`     | At most one issued fee per member and period (makes publication idempotent) |
| `UNIQUE`                 | `(id, memberId, membershipFeePeriodId)` | Composite FK target for `payment`                                           |

Settlement is derived from `payment`, not duplicated on the obligation. The three effective states are: `required` and settled, `required` and unsettled, or `waived`/`cancelled`.

- Every disposition change is audited. Cancelling keeps the row and payment history while making the fee non-collectible.
- An obligation cancelled with `pending_type_change` can be restored to `required` if the type change is rejected.
- Direct admin activation of a paid type requires either a full manual payment or an explicit waiver with a reason; the system never fabricates a payment.

### `payment`

Each row is one real or imported payment attempt. Retaining failed and expired attempts supports Stripe webhook idempotency and delayed outcomes.

| Column / Constraint      | Type                                                                      | Notes                                                                                               |
| ------------------------ | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `id`                     | `TEXT PK`                                                                 |                                                                                                     |
| `memberId`               | `TEXT FK -> member`                                                       |                                                                                                     |
| `membershipFeePeriodId`  | `TEXT FK -> membershipFeePeriod`                                          | Always present                                                                                      |
| `obligationId`           | `TEXT FK -> membershipObligation`                                         | Nullable only for historical imported/migrated evidence                                             |
| `source`                 | `ENUM`                                                                    | `stripe`, `manual`, `imported`                                                                      |
| `status`                 | `ENUM`                                                                    | `pending`, `succeeded`, `failed`, `expired`                                                         |
| `amount`                 | `INTEGER`                                                                 | Minor units; nullable if historical evidence lacks it or while Stripe attempt is pending            |
| `currency`               | `TEXT`                                                                    | Nullable if historical evidence lacks it or while Stripe attempt is pending                         |
| `paidAt`                 | `TIMESTAMPTZ`                                                             | Nullable when exact completion time is unknown                                                      |
| `stripeSessionId`        | `TEXT UNIQUE`                                                             | Nullable outside Stripe                                                                             |
| `stripePaymentIntentId`  | `TEXT UNIQUE`                                                             | Nullable outside Stripe                                                                             |
| `refundRequiredAt`       | `TIMESTAMPTZ`                                                             | Flags manual refund needed                                                                          |
| `refundReason`           | `ENUM`                                                                    | `application_rejected`, `type_change_rejected`, `duplicate_payment`, `obsolete_obligation`, `other` |
| `refundConfirmedAt`      | `TIMESTAMPTZ`                                                             | Refund verified from Stripe or confirmed manually                                                   |
| `stripeRefundId`         | `TEXT UNIQUE`                                                             | Nullable for non-Stripe refunds                                                                     |
| `manualRefundReference`  | `TEXT`                                                                    | Required when confirming a non-Stripe refund                                                        |
| `invalidatedAt`          | `TIMESTAMPTZ`                                                             | Explicit correction of bad imported evidence                                                        |
| `invalidationReason`     | `TEXT`                                                                    | Required when `invalidatedAt` is set                                                                |
| `createdAt`, `updatedAt` | `TIMESTAMPTZ`                                                             | Standard timestamps                                                                                 |
| `COMPOSITE FK`           | `(obligationId, memberId, membershipFeePeriodId) -> membershipObligation` | PostgreSQL `MATCH SIMPLE`: exempts null `obligationId`, prevents cross-member/period attachment     |
| `PARTIAL UNIQUE`         | `(obligationId) WHERE status = 'pending'`                                 | At most one pending Stripe attempt per obligation                                                   |

- Each retry creates a new `payment` row after confirming the prior Stripe session is unusable and marking it `failed` or `expired`.
- Multiple `succeeded` rows are allowed because duplicate real charges can happen. At least one successful, non-refunded, non-invalidated payment settles the obligation. Any extra success is recorded and flagged with `refundReason = duplicate_payment` without displacing the settling payment.
- A delayed success arriving for an already `cancelled` or `waived` obligation is recorded and flagged with `refundReason = obsolete_obligation`.
- Only full settlement is supported. Stripe fulfillment records Stripe's `amount_total` and `currency`. Manual payments record actual amount and currency and must match the period's configured Stripe Price when `requiresPayment = true`.

### Installation state and legacy archive

- Each installation stores a nullable `membershipDataLiveAt` timestamp (e.g. on `app_customization` or an installation settings row) separating onboarding import mode (`null`) from live mode.
- After Phase 2 cutover, the pre-cutover `member` and `membership` tables are retained as a read-only legacy archive (no writes permitted after cutover).

## Workflows

### New application

1. The applicant chooses a purchasable membership type (not a year).
2. The system selects that type's single published `acceptsApplications` fee period and shows its exact dates and price.
3. The stable `member` is created or reused with `pendingMembershipTypeId` set to the chosen type.
4. If the period requires payment, the system creates an `application` obligation and a pending Stripe payment attempt. Free applications skip checkout.
5. On successful payment (or free submission), a never-approved applicant moves to `awaiting_approval` and `application_submitted` is appended.
6. Board approval moves `pendingMembershipTypeId` to `membershipTypeId`, sets `currentMembershipStartedAt`, sets `status = active`, clears `currentMembershipEndedAt`, and appends `application_approved`. Approval takes effect immediately even if the paid fee period starts later.

Additional rules:

- Approval never creates obligations for earlier periods, but it does create any missing `renewal` obligation for already-published later periods of the approved type (the `(memberId, membershipFeePeriodId)` unique key avoids duplicates when the application itself covers that upcoming period).
- Failed or abandoned checkout leaves the applicant in `awaiting_payment` with no rejection or membership event. Retrying re-evaluates the type's current `acceptsApplications` target: if an admin moved the target to a newer period, the old obligation and session are cancelled/expired and the user confirms the new dates and price first. A succeeded payment is never moved between periods.
- Board rejection appends `application_rejected`, cancels the application obligation, and sets `refundRequiredAt` if paid. Never-approved applicants become `rejected`; previously ended members return to `ended`, keeping their prior approved type and history. Reapplying for the same period reopens the cancelled obligation instead of inserting a duplicate.

### Application availability

A `purchasable` type is offered in self-service signup only when it has a published, unexpired `acceptsApplications` period (and a valid `stripePriceId` if `requiresPayment = true`). If none exists, `purchasable` stays unchanged and the public UI distinguishes "no fee period currently open" from "user already holds every available fee".

The admin UI shows a persistent warning starting 30 days before a target's `endDate`. A daily check sends one deduplicated board email for that 30-day warning and one if availability is lost, keyed by a persisted incident key so restarts or concurrent instances cannot send duplicates. Selecting a valid successor clears the incident. These alerts cover configuration outages only and never automate member reminders or membership decisions.

### Renewal and student verification

Publishing a payable fee period creates one `renewal` obligation per active member of that approved type. Paying it settles the obligation without changing legal status, start date, or requiring approval.

When `membershipType.requiresStudentVerification = true`:

- Same-type renewal checkout requires verification valid at payment time.
- Missing or expired verification hard-blocks same-type checkout and offers two explicit choices: re-verify, or request and pay for an eligible type change.
- Expiry alone never changes legal status or alters the obligation. If the member does nothing, the obligation enters the normal overdue workflow with the missing-verification reason visible to admins.
- Expiry after a successful payment has no retroactive effect.

The admin overdue preset matches obligations where:

1. `member.status = 'active'`;
2. `obligation.disposition = 'required'`;
3. no successful, non-refunded, non-invalidated payment settles it;
4. the obligation belongs to the selected published fee period; and
5. the fee period's `dueDate` has passed.

The preset never compares `paidAt` against `dueDate`, so a new member joining after the general due date is not treated as an overdue non-payer.

### Type change during renewal

Self-service type changes are offered only instead of paying a new fee period's renewal obligation; mid-period exceptions remain admin-managed.

1. An active member picks another eligible `purchasable` type and confirms that board approval is required.
2. The target type's application period gets a `type_change` obligation and goes through checkout (free targets skip checkout).
3. After payment (or free submission), `pendingMembershipTypeId` is set and `type_change_requested` is appended. The old approved type and `active` status remain unchanged.
4. Once the target payment succeeds (or free request is submitted), the old type's obligation for the same new period is set to `cancelled` with reason `pending_type_change`, excluding the member from overdue lists, reminders, and bulk ending without per-consumer exceptions.
5. Approval sets `membershipTypeId` to the target type, clears `pendingMembershipTypeId`, appends `type_changed`, keeps `currentMembershipStartedAt` unchanged, and updates the old obligation's cancellation reason to `replaced_by_type_change`.
6. Rejection keeps the old `membershipTypeId`, clears `pendingMembershipTypeId`, appends `type_change_rejected`, restores the old obligation to `required`, cancels the target obligation, and flags any succeeded target payment for manual refund.

Once the member settles the new period under their current type, self-service type change is no longer offered.

### Ending and rejoining

`ended` is neutral; the event specifies the legal reason: `resigned_voluntarily` (individual), `expelled` (individual), or `deemed_resigned_nonpayment` (board-triggered bulk action).

The bulk non-payment action is strictly disabled before `nonPaymentActionAt` (no override with warning). In one transaction (locking `member` then `membershipObligation`):

1. Revalidate that every selected member is still `active` and still has an unsettled `required` obligation.
2. Set `status = ended` and `currentMembershipEndedAt`.
3. Append one confirmed `deemed_resigned_nonpayment` event per member.
4. Cancel every unsettled obligation for each ended member with reason `membership_ended`.

Voluntary resignation and expulsion apply the same obligation cancellation. Notices are sent after commit; delivery results are recorded per action, failed notices can be retried, and delivery failure never rolls back the decision.

Rejoining uses the existing stable `member` and the full application flow. For the same fee period, it reopens the existing cancelled obligation so the member pays immediately; otherwise it creates a new `application` obligation. Approval sets a new `currentMembershipStartedAt` and clears `currentMembershipEndedAt`.

### Overdue rights and QR verification

There is no `payment_overdue` membership status. An overdue active member passes membership checks (`status.ts`, QR verification, meeting attendance, OIDC) identically to a paid member. Admin views and QR scans may display a separate fee state (`Paid`, `Overdue`, `Not due`, `No fee`, `No obligation`) without altering access authorization.

### Manual refunds

The application never initiates Stripe refunds. When a paid application or type change is rejected, or a duplicate/obsolete charge arrives, `refundRequiredAt` and `refundReason` are set.

- For Stripe payments, an admin refunds in the Stripe Dashboard and clicks "Verify refund" on that payment. The server fetches the PaymentIntent and stores `refundConfirmedAt` and `stripeRefundId`. Only a full refund clears the requirement.
- If the admin refunded a different Stripe charge on the same obligation, verification keeps the flagged payment pending, synchronizes the actual refund onto the sibling payment, and reports the mismatch. Any remaining successful, non-refunded payment continues to settle the obligation.
- Non-Stripe refunds are confirmed manually with a required `manualRefundReference`.
- Confirming a refund stops that payment from settling its obligation, and never automatically changes legal membership.

### Reminders

Admins send reminders manually from the overdue/due preset: open list, review recipients, trigger bulk reminder, and record delivery results plus the last message sent.

### Imported uncertainty and corrections

Member-facing views display a short "imported information may be inaccurate" notice with association contact details only while the member's current snapshot depends on inferred legacy events. A later confirmed event removes the current warning while keeping historical inferred events visibly labelled. Member activity views combine events and payments; corrected events may be collapsed for members and stay expandable for admins.

### Out of scope

Custom member fields, organization CSV import, automatic or scheduled member reminders, Stripe Invoicing, automatic Stripe refunds, partial refunds, post-publication deadline changes, partial payments, installments, and global calendar-settings UI.

## Legacy CSV import

### Import lifecycle

Each installation has a nullable `membershipDataLiveAt` timestamp:

- **Import mode (`membershipDataLiveAt` is null):** Admins can repeatedly upload historical CSVs and preview inferred history. Imports store payment evidence and do not commit inferred membership transitions yet. Stripe checkout is unavailable.
- **Finalize and go live:** After all historical imports finish, the admin selects each type's last fully billed period (`legacyInferenceThroughPeriodId`), reviews the inferred preview, and confirms go-live. Finalization atomically stores those cutoffs, commits the previewed inferred events, sets `membershipDataLiveAt`, and replays snapshots. Publishing or opening the first live fee period prompts finalization; a Stripe action never silently switches modes.
- **Live mode (`membershipDataLiveAt` is set):** Later CSV imports may only add history for fee periods starting before `membershipDataLiveAt`; rows on or after the boundary are rejected.

### Input format and period calendar

Canonical CSV preserves exact start dates:

```csv
firstNames,lastName,homeMunicipality,email,membershipTypeId,membershipStartDate
Testi,Henkilö,Helsinki,testi@aalto.fi,varsinainen-jasen,2023-08-01
Testi,Henkilö,Helsinki,testi@aalto.fi,varsinainen-jasen,2024-08-01
Testi,Henkilö,Helsinki,testi@aalto.fi,ulkojasen,2025-08-01
```

- `membershipStartDate` identifies the fee period; it is never treated as `paidAt` or a board approval date.
- A year-only legacy variant is accepted only when the import supplies the month/day calendar used to expand it; exact dates are never truncated to years.
- Onboarding imports supply fallback period rules for dates missing from the database, shown in preview and saved in the import audit along with the inference `asOf` date. Tietokilta's fallback calendar is: start August 1, end July 31 of the following year, due September 30, earliest non-payment action December 1.
- Missing historical `membershipFeePeriod` rows are created only in the expected sequence between the earliest imported period and the selected last fully billed cutoff, never extended to today's date automatically. They remain unpublished and create no obligations. If no expected sequence can be determined, payments are preserved and lifecycle inference is reported as unavailable.
- Historical periods keep any existing `stripePriceId`; Stripe Price validation runs only when publishing a payable draft, never during import or migration.

### Parse and identity rules

The entire file is parsed and validated before commit; any row-level error aborts the import.

1. Normalize and match individual users by email.
2. Reject organization-member CSV rows (existing organization members are preserved by migration and managed manually).
3. Create or reuse one stable `member` per user.
4. For an untouched imported placeholder account, profile fields come from the row with the greatest `membershipStartDate`.
5. An older import never overwrites profile fields from a newer imported date.
6. Verified, activated, or user-edited profiles are never overwritten.
7. Conflicting profile values for the same email and exact date fail validation.
8. Different emails remain separate users; suspected duplicates are reported (user merging is handled separately).

### Additive payment evidence

Each unique `(member, membership type, fee period)` row adds one `succeeded` payment with `source = imported` and `obligationId = null`. `paidAt`, `amount`, and `currency` stay null unless supplied by the source.

- Re-importing the same row is a no-op; file order and import order do not affect the result.
- Absence from a later CSV never deletes earlier evidence.
- If a valid Stripe or manual payment already exists for the same member and period, the imported row is skipped and reported as already covered.
- Invalidated imported payments (`invalidatedAt` set) are retained; re-importing them stays a no-op until an admin explicitly restores them.
- Duplicate rows for the same person, type, and period collapse into one imported payment and appear in preview warnings.
- No historical obligations are fabricated.

### Inference algorithm

In live mode, an additive historical import recomputes only replaceable inferred events for affected members before the live boundary and through each type's `legacyInferenceThroughPeriodId`. In import mode, the same algorithm runs inside a rollback-only preview transaction. It never deletes a member, confirmed event, payment, obligation, or live field.

For each affected member:

1. Load all non-invalidated imported payments, relevant successful live payments, historical fee periods, and confirmed membership events.
2. Remove prior imported/migration events with `certainty = inferred` before the live boundary and within the relevant type's stored cutoff (preview transaction only while in import mode).
3. Sort payment evidence by exact period dates, independent of CSV or import order.
4. From the first legacy payment, infer `legacy_membership_started_inferred` at the period start unless a confirmed event already establishes a different state.
5. Consecutive paid periods add payments only, not renewal events.
6. For any missing expected period no later than `legacyInferenceThroughPeriodId`, infer `legacy_resignation_inferred` at that period's `nonPaymentActionAt` only if `asOf` has reached that date. (Whether this December 1 rule still applies to Tietokilta's cleaned production history is an open question for the board.)
7. A later paid period after an inferred end adds `legacy_rejoin_inferred` at the later period's start.
8. A sequential change to another type adds `legacy_type_changed_inferred` while keeping the continuous membership. Payment evidence for mutually exclusive types in the same or overlapping period is ambiguous: preserve both payments, report the conflict, and infer no transition.
9. Replay the combined chronological timeline into the `member` snapshot, ignoring inferred transitions wherever they conflict with confirmed state.

No absence after the selected cutoff proves resignation, and once `membershipDataLiveAt` is set, passing a deadline never creates an inferred event. Filling a historical gap in a later import removes the inferred end and rejoin on rebuild while admin history and the import audit retain the change.

### Conflicts, preview, and convergence

Confirmed admin decisions always take precedence over conflicting imported inference; conflicting inferences are skipped and listed in the preview rather than blocking the import. Manual review is required only when data violates a core invariant:

- overlapping mutually exclusive types with no authoritative current type;
- conflicting profile values for the same email and exact date; or
- a row whose type or period cannot be mapped.

Dry run runs the full import in a transaction and rolls it back, reporting created users, periods, payments, and inferred events; collapsed duplicates; protected live data; ambiguities; and resulting state counts.

| Import sequence                            | Final evidence and inferred history                                      |
| ------------------------------------------ | ------------------------------------------------------------------------ |
| 2023, 2024, 2025 in any order              | One stable member, three payments, one continuous membership             |
| 2020, 2021, 2024, 2025                     | Four payments, inferred end at 2022 `nonPaymentActionAt`, rejoin in 2024 |
| Previous set, then 2022 and 2023           | Six payments; inferred end and rejoin disappear                          |
| 2025 Stripe payment, then 2020-2025 import | One stable member; Stripe payment kept, duplicate 2025 skipped           |
| Confirmed resignation, then older import   | Payment history added; confirmed current state unchanged                 |

## Migration derivation and evidence rules

One shared derivation engine powers both **Phase 1** (read-only preview on live tables) and **Phase 2** (transactional cutover). Both run the exact same classification, audit remapping, inference, and invariant checks.

### Application target selection

For each legacy `membership_type`, derivation inspects only its newest legacy `membership` period ordered by `startDate` then `id`. That period becomes the published `acceptsApplications` target when the type is `purchasable`, the period has not expired, and (if `requiresPayment = true`) it has a `stripePriceId`. This is a local metadata check with no Stripe API calls. If the newest period fails validation, the type has no target: migration never falls back to an older period and never changes `purchasable`.

### Evidence classification hierarchy

Migration must not fabricate payment evidence. In particular, `stripeSessionId` proves checkout started, not that it succeeded, and `member.createdAt` is never copied into `payment.paidAt` (unknown remains `null`).

Evidence is classified in descending authority:

1. **Mapped audit action:** creates a confirmed board/admin event. Missing audit rows prove nothing because legacy audit logging is best-effort.
2. **`awaiting_approval`:** proves application payment completed (for payable types).
3. **`active` or previously active (`resigned`) on a payable type:** evidence of a completed purchase. Presence of `stripeSessionId` makes `source = stripe`; otherwise legacy period-shaped data becomes `source = imported`. Free types establish membership evidence without creating a payment.
4. **Imported active or ended legacy rows:** create `succeeded` `imported` payments with `paidAt`, `amount`, and `currency` left null; lifecycle events remain `inferred` unless an audit action confirms them.
5. **`awaiting_payment`:** proves only an attempted checkout. Becomes a `pending` or `expired` payment attempt, never `succeeded`.
6. **`rejected`:** ambiguous. Audit history may prove a paid board rejection; otherwise preserve the rejection without fabricating a succeeded payment and surface it as a preview/cutover warning.

### Legacy audit mapping

Because `audit_log.targetId` is plain text and bulk actions store comma-separated legacy `member` IDs alongside `metadata.memberIds`, derivation first builds a complete old-member-ID to stable-member-ID map, rewrites both fields (in memory for Phase 1, persisted in Phase 2), and then classifies actions:

| Legacy audit action                                 | Migration meaning                                                                                                                                                           |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `member.approve`, `member.bulk_approve`             | `application_approved` when inactive; `type_changed` for a clear active-member type change; same-type renewal adds no transition                                            |
| `member.auto_approve`                               | Renewal/payment evidence only; never board approval                                                                                                                         |
| `member.reject`, `member.bulk_reject`               | `application_rejected` for a pending join, or `type_change_rejected` for a pending change; ambiguous rows are surfaced as warnings                                          |
| `member.deem_resigned`, `member.bulk_deem_resigned` | Confirmed `deemed_resigned_nonpayment` (including the 7.12.2026 resignation round, using the recorded meeting date as `effectiveAt`)                                        |
| `member.resign`, `member.bulk_resign`               | Confirmed `resigned_voluntarily`                                                                                                                                            |
| `member.type_change`                                | Admin purchase/type correction: classified as `type_changed` or `membership_decision_corrected` based on prior state and `metadata`                                         |
| `member.create`                                     | Classified from initial status and payment/waiver evidence                                                                                                                  |
| `member.bulk_import`                                | Import provenance only; never a confirmed decision                                                                                                                          |
| `member.reactivate`, `member.bulk_reactivate`       | Preserved as audit-only corrections; never generates an approval, rejoin, or correction event. Counted in the preview report so unexpected usage is visible before cutover. |

### Derivation and cutover steps

Both the Phase 1 preview and the Phase 2 cutover execute the same deterministic pipeline (Phase 1 read-only; Phase 2 inside one database transaction):

1. Convert legacy `membership` timestamps to `DATE` in the association timezone (`AT TIME ZONE 'Europe/Helsinki'` for Tietokilta) so local midnight does not shift to the previous UTC day.
2. Backfill historical `dueDate` and `nonPaymentActionAt` for Tietokilta using September 30 and December 1, labelled as migration assumptions.
3. Collapse per-period `member` rows into one stable `member` per user or organization, keeping a deterministic existing ID and building the complete old-to-stable ID map.
4. Map foreign keys and rewrite `audit_log.targetId` and `metadata.memberIds` using the ID map.
5. Classify legacy rows and mapped audit actions into `payment` rows and confirmed/inferred `membershipEvent` rows using the evidence rules above. Do not create historical obligations.
6. Select and publish valid live `acceptsApplications` targets, issue `renewal` obligations to active members of those periods, recreate obligations for in-flight legacy checkouts, and attach migrated payment attempts (retaining `stripeSessionId` so delayed webhooks stay idempotent).
7. Replay events chronologically to materialize `status`, `membershipTypeId`, `pendingMembershipTypeId`, `currentMembershipStartedAt`, and `currentMembershipEndedAt`.
8. Preserve existing organization members without CSV-style inference.
9. Run full invariant checks (orphans, uniqueness, cross-type overlaps, unresolved ambiguities) and compare before/after counts.
10. Store each legacy type's `legacyInferenceThroughPeriodId` cutoff and set `membershipDataLiveAt` when legacy member rows exist. (On a fresh/empty database, `membershipDataLiveAt` stays `null` so onboarding starts in import mode.)
11. On Phase 2 commit, freeze the legacy `member` and `membership` tables as a read-only archive instead of dropping them.

If any invariant fails or any ambiguity is unresolved, Phase 2 aborts the transaction with a clear report and changes nothing.

## Rollout plan

### 7.12.2026 resignation round (current model)

The December 7, 2026 resignation round stays on the current model. It is the first resignation round since the registry went live.

- Members whose 2025-26 fee period ended still have `status = active` and remain members until the board decides (`src/lib/server/membership/status.ts` ignores period end dates; any UI showing the period as "ended" is presentation only).
- Before the round, duplicate user accounts are merged (issues #313, #314, #316).
- The board's decision is recorded directly in the registry: resigned rows are set to `resigned` with audit entries naming the 7.12.2026 meeting date. That gives the derivation engine confirmed board decisions instead of inferred ones.

### Phase 1: read-only preview (Q1 2027)

Deploy the derivation engine and an admin preview view on top of the current model without changing any existing behavior or schema writes.

The preview continuously runs read-only against live production data and shows admins:

- derived stable members and before/after counts by old and new status;
- reconstructed member histories (confirmed vs. inferred events, imported vs. Stripe vs. pending payments);
- the preset list of active members who have not paid;
- every ambiguous case (ambiguous `rejected` rows, overlapping types, unresolved audit mappings, legacy reactivations, current snapshots still depending on inference);
- timezone/date conversions and selected per-type `legacyInferenceThroughPeriodId` cutoffs;
- invariant check results (orphans, uniqueness, cross-type checks); and
- determinism verification (two consecutive runs on the same snapshot produce identical output).

Phase 1 replaces PR #231's one-off local rehearsal script. Admins and developers resolve data issues and ambiguities directly against live data until the preview reports zero invariant failures and zero unresolved ambiguities.

### Phase 2: cutover per installation (spring 2027)

Once an installation's Phase 1 preview is clean, run Phase 2 well before the August 2027 renewals:

- Commits the exact same derivation in one database transaction.
- Fail-closed: any invariant failure or unresolved ambiguity fails with a report and rolls back completely. No partial migration is permitted.
- Keeps the old `member` and `membership` tables read-only as a legacy archive.
- No dual-write period. All application consumers switch to the new tables at once; the Phase 1 preview's continuous comparison against live data is the validation.

#### Cutover runbook

1. Confirm the Phase 1 preview is clean (zero invariant failures, every ambiguity resolved or explicitly accepted).
2. Announce a short maintenance window and stop application, payment, and admin writes.
3. Take and verify a restorable production database snapshot.
4. Deploy the Phase 2 cutover release and run the transactional migration.
5. Verify post-commit counts and invariant queries match the final Phase 1 preview report.
6. Smoke-test admin lists, one member history, application target and outage warning, Stripe test checkout, renewal eligibility, OIDC sign-in, and QR verification.
7. Re-enable writes and monitor Stripe webhooks, payment attempts, and server logs.

If step 4 fails, the transaction rolls back and the pre-cutover application stays in place. If step 6 finds a blocking issue, stop writes, restore the snapshot, and redeploy the pre-cutover image.

### Other installations

Another guild runs this software on its own deployment, database, and container image. It remains on the last pre-cutover version until its own Phase 1 preview is clean, then runs Phase 2 independently.

### Timeline and reviewable slices

- **December 2026:** 7.12.2026 resignation round on the current model; finalize RFC and open board questions.
- **Q1 2027:** Ship Phase 1 read-only preview on live data and clean up every reported ambiguity.
- **Spring 2027:** Execute Phase 2 cutover per installation.
- **August 2027:** Run yearly renewals on the new model.

Keep PRs reviewable in focused slices:

1. Pure domain logic, target schema definitions, constraints, event replay, and derivation engine with data-driven tests.
2. Phase 1 read-only preview view and diagnostics deployed on the current model.
3. Legacy CSV import replacement (preview, additive evidence, inference, finalization).
4. Fee-period publication, application availability alerts, obligations, renewal checkout, and Stripe webhook idempotency.
5. Application, reapplication, student verification, renewal type-change, and manual refund workflows.
6. Overdue preset, manual reminders, unified history/provenance UI, QR fee display, and bulk non-payment decision with notice retry.
7. Phase 2 transactional cutover migration, read-only legacy archive freeze, and consumer switch.

Slices 1-2 deploy independently on the current model. Slice 7 merges together with the consumer switch so no half-migrated state is ever deployed.

### Known blast radius

Phase 2 updates every consumer of period-shaped `member` and `membership`:

- `src/lib/server/db/schema.ts`, relations, seeds, cleanup, and test fixtures;
- `src/lib/server/membership/status.ts` (and its callers: meeting attendance, OIDC access/claims, QR verification);
- Stripe checkout session creation, auto-approval, and webhook handlers;
- member and admin queries, member management actions, and history views;
- CSV import, mailing list exports, user account merging, and email reminders;
- Playwright e2e tests and developer docs.

### Open questions for the board

1. **Legacy inference rule:** Does the December 1 inferred-resignation rule for missing historical fees still hold, given that production data was hand-corrected and further CSV imports were blocked after PR #231 was written?
2. **Overdue member rights:** Confirm that overdue members keep full rights until a board decision ends their membership.

### Production readiness gate

Do not execute Phase 2 cutover or open August 2027 renewals until:

- Phase 1 preview passes cleanly on live data with zero invariant failures, zero orphans, and zero illegal type overlaps;
- every ambiguous classification is resolved or explicitly accepted and documented;
- consecutive preview runs on the same snapshot produce identical reports;
- Stripe webhook replay and delayed-webhook tests pass;
- fee-period publication retry creates no duplicate obligations;
- every intended application target is valid, unavailable types are clearly reported, and alert deduplication passes;
- the board can obtain the exact active-and-unpaid list; and
- backup restoration has been verified.

## Required scenario matrix

Implement these as data-driven domain tests where possible, reserving end-to-end tests for user, admin, Stripe webhook, and cutover boundaries. All date-dependent tests must use a fixed clock in `Europe/Helsinki`.

### Member identity and history

| Scenario                                  | Expected result                                                                   |
| ----------------------------------------- | --------------------------------------------------------------------------------- |
| First application is approved             | One stable member becomes `active`; approved type and start time are set          |
| Active member changes type                | Same member ID; continuous start remains; confirmed `type_changed` event appended |
| Ended member rejoins                      | Same member ID; applicable application fee paid; new interval starts              |
| Reapplication by ended member is rejected | Snapshot returns to `ended`; rejection remains in events                          |
| Never-approved application is rejected    | Status becomes `rejected`; `membershipTypeId` remains null                        |
| Voluntary resignation                     | Status becomes `ended` with confirmed `resigned_voluntarily` event                |
| Expulsion                                 | Status becomes `ended` with confirmed `expelled` event                            |
| Admin corrects a wrong ending action      | `membership_decision_corrected` references old event; snapshot is restored        |
| Member has imported and confirmed history | Confirmed state wins; inferred events stay visibly labelled                       |
| Same user inserted twice concurrently     | Stable-member unique constraint prevents duplicate                                |
| Two type approvals race on same member    | Member-row lock serializes them; later transaction revalidates state              |

### Applications and payment attempts

| Scenario                                          | Expected result                                                                        |
| ------------------------------------------------- | -------------------------------------------------------------------------------------- |
| New paid application starts checkout              | Applicant awaits payment; obligation and pending attempt exist                         |
| Stripe checkout succeeds                          | Payment succeeds; applicant awaits approval; `application_submitted` appended          |
| Success webhook is replayed                       | No duplicate payment, obligation, event, or status transition                          |
| Checkout fails or expires                         | Attempt retained as `failed`/`expired`; applicant stays `awaiting_payment`             |
| User retries after expired attempt                | New attempt created; old attempt retained                                              |
| Application target changes before retry           | Old obligation/session closes; new dates and price require confirmation                |
| Delayed valid webhook arrives for old attempt     | Attempt succeeds idempotently; no missing-row failure                                  |
| Delayed attempt succeeds after another payment    | Both charges recorded; duplicate flagged with `duplicate_payment` for manual refund    |
| Delayed payment succeeds for cancelled obligation | Charge recorded and flagged with `obsolete_obligation` for manual refund               |
| Second checkout starts while one is pending       | Existing usable session resumed, or new attempt rejected                               |
| User returns while session is still reusable      | Existing pending session resumed                                                       |
| Free purchasable type submitted                   | No payment or obligation; applicant proceeds to board approval                         |
| Board approves paid application                   | Member becomes `active`; payment unchanged                                             |
| Upcoming period is application target             | Checkout identifies it; no fee created for earlier period                              |
| Upcoming-period applicant approved early          | Membership starts immediately; fee-period dates do not gate membership                 |
| Spring applicant pays current application fee     | Approval also issues any already-published later renewal; both fees due                |
| Board tries to approve before required payment    | Approval rejected                                                                      |
| Board rejects paid application                    | Member `rejected` or returned to `ended`; obligation cancelled; `refundRequiredAt` set |
| Admin verifies Stripe refund                      | `refundConfirmedAt` and `stripeRefundId` stored; payment no longer settles obligation  |
| Admin refunded different Stripe charge            | Flagged refund stays pending; actual refund synced to sibling and mismatch warned      |
| Admin confirms non-Stripe refund                  | `manualRefundReference` required                                                       |
| Applicant pays after general due date             | Approval proceeds; applicant never appears as an existing overdue member               |
| Payment member/period mismatches obligation       | Composite foreign key rejects the write                                                |

### Application availability

| Scenario                                  | Expected result                                                                  |
| ----------------------------------------- | -------------------------------------------------------------------------------- |
| Purchasable type has no valid target      | Type stays configured but unavailable; admin and public empty states explain why |
| Admin moves application target            | Replacement selected atomically; at most one target exists for the type          |
| Target ends within 30 days                | Persistent admin warning and one deduplicated board email                        |
| Target expires without replacement        | No expired fallback; one outage email; public flow explains configuration state  |
| Upcoming target selected early            | Applications stay available and payments bind to upcoming period                 |
| Successor selected after incident         | Alert clears and applications recover immediately                                |
| Daily check or server instance runs twice | Persisted incident key prevents duplicate email                                  |

### Fee periods and obligations

| Scenario                                             | Expected result                                                  |
| ---------------------------------------------------- | ---------------------------------------------------------------- |
| Draft period saved                                   | No obligation created                                            |
| Non-zero payable period published                    | One `renewal` obligation per applicable active member            |
| Publication retried                                  | No duplicate obligations                                         |
| Free membership type period published                | No obligations                                                   |
| Free type has Stripe Price                           | Publication rejected                                             |
| Payable type has zero-value Stripe Price             | Obligation and actual zero-value payment retained                |
| New applicant joins after publication                | Application covers its target; published later periods caught up |
| Admin directly activates paid member without payment | Explicit waived obligation with reason required; no fake payment |
| Active member pays renewal                           | Obligation settles; status and start time unchanged              |
| Payment from previous period exists                  | New period's obligation remains unsettled                        |
| Member has no issued obligation                      | Excluded from due/overdue views                                  |
| Required obligation is refunded                      | Becomes unsettled; legal membership unchanged                    |
| Admin edits any published date or deadline           | Rejected                                                         |
| Admin edits published type or Stripe Price ID        | Rejected                                                         |
| Partial or wrong-amount manual payment entered       | Rejected                                                         |

### Student verification

| Scenario                                      | Expected result                                                                    |
| --------------------------------------------- | ---------------------------------------------------------------------------------- |
| Verification valid at renewal checkout        | Same-type payment proceeds normally                                                |
| Verification missing or expired               | Same-type checkout blocked; re-verification and eligible type-change choices shown |
| Member re-verifies                            | Existing obligation payable; no duplicate created                                  |
| Member requests eligible paid type change     | Target payment proceeds to approval; old obligation cancelled while pending        |
| Verification expires after successful payment | Payment and legal membership unchanged                                             |
| Member takes no action before due date        | Member stays `active`; admins see overdue plus missing-verification context        |
| Board confirms loss of eligibility            | Board approves appropriate type change; expiry alone never changes type            |

### Overdue, reminders, and ending membership

| Scenario                                          | Expected result                                                          |
| ------------------------------------------------- | ------------------------------------------------------------------------ |
| Required obligation unpaid before `dueDate`       | Fee state `Not due`; member `active`                                     |
| Required obligation unpaid after `dueDate`        | Fee state `Overdue`; member still `active`                               |
| Honorary/free member                              | Excluded from overdue preset                                             |
| Obligation waived or cancelled                    | Excluded from overdue preset                                             |
| Successful payment exists                         | Excluded from overdue preset                                             |
| Admin sends reminder                              | Only reviewed eligible members contacted; delivery recorded              |
| Clock passes due or action date                   | No automatic reminder or status change                                   |
| Bulk ending attempted before `nonPaymentActionAt` | Blocked                                                                  |
| Member pays between bulk preview and commit       | Member not ended; admin sees row changed                                 |
| Eligible bulk action committed                    | Member becomes `ended` with confirmed `deemed_resigned_nonpayment` event |
| Notice delivery fails after decision              | Ending stays committed; failed notice visible and retryable              |
| Membership ended                                  | Every unsettled obligation cancelled with `membership_ended`             |
| Ended member's old unpaid obligation viewed       | Remains cancelled and non-collectible                                    |
| Ended member rejoins                              | Old fee stays cancelled; application fee payable immediately             |
| Overdue active member presents QR                 | Access valid; admin scan may show `Overdue` fee state                    |

### Type changes during a new period

| Scenario                                           | Expected result                                                                        |
| -------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Member selects existing type                       | Normal renewal; no board approval                                                      |
| Member selects different eligible type             | Target obligation/payment starts; old type remains approved and `active`               |
| Type-change checkout abandoned                     | Old type and obligation unchanged; no pending board request                            |
| Paid type change awaits approval                   | Old obligation cancelled (`pending_type_change`); old legal type stays `active`        |
| Bulk ending runs while type change awaits approval | Cancelled old obligation excludes member from non-payment candidates                   |
| Board approves type change                         | Target type approved; old obligation reason `replaced_by_type_change`; start unchanged |
| Board tries to approve unpaid type change          | Rejected                                                                               |
| Board rejects paid type change                     | Old obligation restored to `required`; target cancelled; refund required               |
| Member already paid new period under old type      | Self-service type change unavailable; admin handles exception                          |
| Member tries mid-period self-service change        | Unavailable                                                                            |
| Target type is free and purchasable                | Skips checkout; still requires board approval                                          |

### Import identity and idempotency

| Scenario                                            | Expected result                                           |
| --------------------------------------------------- | --------------------------------------------------------- |
| Same CSV imported twice                             | Second import is a no-op                                  |
| Same rows in any file order                         | Identical users, periods, payments, events, and snapshots |
| Consecutive years in any import order               | One continuous inferred membership                        |
| Later CSV omits earlier row                         | Earlier payment evidence remains                          |
| Duplicate row in one or several files               | One imported payment; duplicate warning                   |
| Existing successful Stripe/manual payment overlaps  | Imported duplicate skipped; live payment remains          |
| Invalidated imported row re-imported                | Stays invalidated until explicitly restored               |
| Exact start dates present                           | Exact dates match periods without year truncation         |
| Year-only legacy row with supplied calendar         | Expanded deterministically; assumption audited            |
| Year-only row without calendar                      | Validation fails                                          |
| Older profile row arrives last                      | Does not overwrite fields from newer imported date        |
| Activated or user-edited account imported           | Profile fields untouched                                  |
| Same email and date with conflicting profile values | Import fails with precise conflict                        |
| Same person under different emails                  | Separate users; suspected duplicate reported              |
| Organization row in CSV                             | Rejected as unsupported                                   |
| Dry run requested                                   | Preview matches commit result; all writes rolled back     |

### Import inference and mixed sources

| Scenario                                                  | Expected result                                                          |
| --------------------------------------------------------- | ------------------------------------------------------------------------ |
| Gap action date still in the future                       | Member remains inferred `active`                                         |
| Missing period's December 1 action date passed            | `legacy_resignation_inferred` created with imported/migration provenance |
| Later paid period follows gap                             | `legacy_rejoin_inferred` created on later period start                   |
| Gap filled in later import                                | Inferred end and rejoin disappear; payments and stable member remain     |
| Sequential periods change membership type                 | `legacy_type_changed_inferred`; continuous start remains                 |
| Mutually exclusive types overlap                          | Payments kept; no transition inferred; review warning                    |
| Confirmed admin resignation differs from inferred history | Payment history added; confirmed current state wins                      |
| Confirmed correction exists                               | Rebuild does not restore corrected inference                             |
| Import mode receives another historical file              | Evidence added; preview updates; no transition committed                 |
| Go-live finalized                                         | Per-type cutoffs and `membershipDataLiveAt` stored; preview committed    |
| Onboarding in December with data only through last year   | Admin selects last billed period; no missing-current-year end inferred   |
| Missing period after selected cutoff                      | No resignation inferred                                                  |
| Post-live import adds pre-boundary period                 | Historical evidence/inference added; confirmed state protected           |
| Post-live import contains post-boundary period            | Row rejected                                                             |
| Fresh installation runs migrations                        | Remains in import mode (`membershipDataLiveAt` null)                     |

### Preview and cutover migration

| Legacy evidence or condition                                         | Expected result                                                                |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `awaiting_payment` with Stripe session                               | Non-successful retained attempt; no fabricated payment                         |
| `awaiting_approval`                                                  | Successful payment evidence; `paidAt` stays null when absent                   |
| Payable `active` row with Stripe session                             | Successful `stripe` payment evidence                                           |
| Payable imported active/previously-active row                        | Successful `imported` payment evidence; lifecycle certainty `inferred`         |
| Free active member                                                   | Membership preserved without a fake payment                                    |
| `rejected` with no proof of completed payment                        | Rejected state preserved; no success invented; preview warning                 |
| Audited board decision (including 7.12.2026 resignation round)       | Confirmed event with meeting/decision `effectiveAt` separate from `recordedAt` |
| Bulk audit target has comma-separated IDs                            | Every old ID and `metadata.memberIds` entry remapped to stable member          |
| `member.auto_approve` audit exists                                   | Renewal evidence only; no application approval event fabricated                |
| `member.type_change` audit exists                                    | Mapped to confirmed type change or correction from metadata                    |
| No legacy reactivation audit exists                                  | No reactivation mapping or event created                                       |
| Legacy reactivation audit exists                                     | Preserved and counted as audit-only correction; no lifecycle event made        |
| Legacy local-midnight period timestamp                               | Correct `Europe/Helsinki` `DATE`, no UTC off-by-one                            |
| Several period rows for one user                                     | One stable member; dependencies rewired                                        |
| Existing organization member                                         | Preserved for manual management                                                |
| Historical rows                                                      | No historical obligations created                                              |
| Unknown payment time, amount, or currency                            | Nulls remain null; `createdAt` not substituted                                 |
| Delayed Stripe webhook after cutover                                 | Retained `stripeSessionId` resolves to one attempt and updates idempotently    |
| Phase 1 preview encounters invariant failure or ambiguity            | Reported cleanly in admin preview; zero database writes                        |
| Phase 2 cutover encounters invariant failure or unresolved ambiguity | Fails with report and rolls back completely; no partial migration              |
| Two preview runs on identical snapshot                               | Identical reports and derived domain state                                     |
| Production database has legacy members                               | `membershipDataLiveAt` set during cutover; legacy tables kept read-only        |
| Write attempted on legacy archive tables after cutover               | Rejected                                                                       |
