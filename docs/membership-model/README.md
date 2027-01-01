# Membership model redesign

The current model inherited from kide.app stores each yearly payment as a separate, time-limited `member` row tied to one fee period (`membership`), which mixes up legal membership with annual fees. Under Finnish association rules, membership continues until the member resigns or the board ends it, while yearly fees are separate obligations.

Full schema, invariants, workflows, import and migration rules, and test scenarios are in [reference.md](./reference.md).

## Five concepts

| Concept              | What it represents                                                                                                          |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **Member**           | One stable record per person or organization holding the current legal and application snapshot.                            |
| **Membership event** | Durable history of applications, approvals, type changes, resignations, expulsions, non-payment decisions, and corrections. |
| **Fee period**       | One dated yearly fee for a membership type, with its due date, earliest non-payment action date, and Stripe price.          |
| **Obligation**       | A fee actually issued to a specific member for a fee period (renewal, application, or type change).                         |
| **Payment**          | One Stripe, manual, or imported payment attempt, including failures, retries, and refund tracking.                          |

This is not full event sourcing: `member` remains the simple current snapshot for queries, while `membershipEvent` preserves durable history.

## Member lifecycle

```mermaid
stateDiagram-v2
  [*] --> awaiting_payment : paid application
  [*] --> awaiting_approval : free application
  awaiting_payment --> awaiting_approval : payment succeeded
  awaiting_payment --> awaiting_payment : failed or expired, retryable
  awaiting_approval --> active : board approved
  awaiting_approval --> rejected : board rejected, new
  active --> active : renewal paid, or type change approved/rejected
  active --> ended : resigned, non-payment decision, or expelled
  ended --> awaiting_payment : rejoin paid
  ended --> awaiting_approval : rejoin free
  awaiting_approval --> ended : board rejected, rejoin
```

Passing a fee due date never changes `active` status. Overdue members remain legally active with full rights until a confirmed board decision moves them to `ended`.

## Key rules

Summary of the 15 formal invariants in [reference.md](./reference.md#invariants):

- One stable `member` per person or organization, with at most one approved membership type at a time.
- Membership never expires with a fee period; only a confirmed board or admin action sets `ended`, and overdue members keep full rights until then.
- Paying a renewal never creates a new membership or requires approval; a failed or abandoned checkout never rejects an application.
- A fee is owed only when a `required` obligation exists. Ending membership cancels all unsettled obligations, so rejoining never revives old debt.
- Confirmed events and published fee-period dates are immutable. Mistakes are fixed by appending a correction event; inferred legacy history can be rebuilt without touching confirmed state.
- Each membership type has at most one published application target; if none is valid, applications pause rather than falling back to an expired period.

## What changes

| Area                        | For the board                                                                                                                         | For members                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Yearly renewals**         | Publish a fee period once to issue obligations to active members; no renewal re-approval.                                             | Pay the renewal obligation without reapplying or waiting for board approval.                               |
| **Overdue fees**            | Use a preset list of active unpaid members to send manual reminders and record bulk non-payment decisions after `nonPaymentActionAt`. | Stay `active` with full membership rights until a board decision ends membership.                          |
| **Type changes**            | Review and approve or reject paid type-change requests submitted during a new fee period.                                             | Switch to another eligible type during renewal; the old type stays active until approved.                  |
| **History and corrections** | View one stable member with a unified event and payment timeline; fix entry mistakes with correction events.                          | See one continuous membership and history; imported records show a short warning until a confirmed action. |
| **Checkouts and refunds**   | Process rejected paid applications and duplicate charges in a manual refund queue verified against Stripe.                            | Retry failed or expired checkouts without being marked rejected.                                           |

## Rollout plan

```mermaid
flowchart LR
  R["7.12.2026: Resignation round on current model"] --> RFC["Dec 2026: RFC sign-off"]
  RFC --> P1["Q1 2027: Phase 1 read-only preview"]
  P1 --> P2["Spring 2027: Phase 2 cutover per installation"]
  P2 --> Aug["Aug 2027: Yearly renewals"]
```

- **7.12.2026 resignation round stays on the current model.** This is the first resignation round since go-live. Members whose 2025-26 fee period ended still have status `active` and remain members until the board decides (`src/lib/server/membership/status.ts` ignores period end dates; UI text showing "ended" is presentation only). Duplicate accounts are merged first (issues #313, #314, #316). The board's decision is recorded as `resigned` rows with audit entries naming the meeting date, so migration treats them as confirmed decisions rather than inferred ones.
- **Phase 1: read-only preview (Q1 2027).** Deployed on the current model without changing any existing behavior. It derives the new model continuously from live tables and shows admins derived members, reconstructed history, ambiguous cases, invariant failures, and active members who have not paid. This replaces PR #231's one-off rehearsal script.
- **Phase 2: cutover per installation (spring 2027).** Commits the same derivation in one transaction, well before the August 2027 renewals. If any invariant fails or any ambiguity is unresolved, cutover fails clearly with a report and changes nothing. The old tables stay read-only as a legacy archive, there is no dual-write period, and all consumers switch at once; the preview's continuous comparison is the validation.
- **Other installations.** Another guild runs this software on its own deployment, database, and image. It stays on the last pre-cutover version until its own Phase 1 preview is clean.

## Open questions for the board

1. **Legacy inference rule:** Does inferring that a missing historical fee ended membership on December 1 of that period's starting year still hold, given that production data was hand-corrected and further CSV imports were blocked after PR #231 was written?
2. **Overdue member rights:** Confirm that overdue members keep full membership rights until a board decision ends their membership.
3. **What a year means:** When an admin picks a past year in the member list, should it show who was a member that year or who paid that year's fee? Today it shows neither: it only matches each person's newest active or pending membership, so anyone who has renewed since is missing.
