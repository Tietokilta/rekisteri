import type { EmailTemplate, MemberDeemedResignedMetadata } from "../types";

/**
 * Notice sent when the board deems a member resigned for an unpaid membership fee (§8).
 */
export const memberDeemedResignedTemplate: EmailTemplate<MemberDeemedResignedMetadata> = {
  type: "member_deemed_resigned",

  render(locale, metadata, LL, organizationName, customizations) {
    // Format the decision date in Finland time so late-evening UTC timestamps match the board's calendar date
    const dateFormatter = new Intl.DateTimeFormat(`${locale}-FI`, {
      dateStyle: "long",
      timeZone: "Europe/Helsinki",
    });
    // Membership period boundaries are stored as UTC calendar dates
    const periodFormatter = new Intl.DateTimeFormat(`${locale}-FI`, {
      dateStyle: "long",
      timeZone: "UTC",
    });

    const contactEmail = customizations?.overseerContact.trim() ?? "";
    const effectiveReason = metadata.reason?.trim() || LL.admin.members.table.deemResignedDefaultReason();

    const formattedMemberships = metadata.memberships
      .map((m) => `${m.name} (${periodFormatter.format(m.startDate)} – ${periodFormatter.format(m.endDate)})`)
      .join(", ");

    const detailLines = [
      ...(formattedMemberships
        ? [LL.emails.memberDeemedResigned.membership({ memberships: formattedMemberships })]
        : []),
      LL.emails.memberDeemedResigned.decisionDate({ decisionDate: dateFormatter.format(metadata.decisionDate) }),
      LL.emails.memberDeemedResigned.reason({ reason: effectiveReason }),
    ].join("\n");

    const contactLine = contactEmail
      ? LL.emails.memberDeemedResigned.contactWithEmail({ contactEmail })
      : LL.emails.memberDeemedResigned.contactFallback();

    return {
      subject: LL.emails.memberDeemedResigned.subject({ organizationName }),
      text: [
        LL.emails.memberDeemedResigned.greeting({ firstName: metadata.firstName }),
        LL.emails.memberDeemedResigned.intro({ organizationName }),
        detailLines,
        contactLine,
        LL.emails.memberDeemedResigned.signOff({ organizationName }),
      ].join("\n\n"),
    };
  },
};
