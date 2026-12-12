# Member journeys

These are design goals for the registry. Let people start with the task they came for. If they need to sign in, return them to that task with their choices intact.

- **Join.** Show eligibility, prices and dates before asking for an email address. After sign-in, let existing members renew and applicants resume payment or check their status. For a new application, ask only for missing details and explain what happens next if board approval is required.
- **Renew.** Let members pay their annual fee without reapplying or signing in. Email a personal link that grants access only to that fee. Check that the fee is still due and show confirmation if it’s already paid. Handle membership type changes separately.
- **Attend a meeting.** Let attendees bookmark their QR card. If scanning fails, let the organiser check them in by name.
- **Sign in to another service.** Keep the service name visible during [OIDC sign-in](../OIDC.md), ask for consent when needed and return people to the service. If access requires membership, explain what to do while approval is pending.
- **Update details.** Let people edit their name, home municipality, email addresses and preferred language in settings at any time.

The [membership model RFC](https://github.com/Tietokilta/rekisteri/pull/322) separates membership status from annual fees. Automated payment links and reminders should use the individual fee obligations it proposes. The other journeys can improve independently.
