import { describe, expect, it } from "vitest";
import { memberDeemedResignedTemplate } from "#lib/server/emails/templates/member-deemed-resigned.js";
import { getLL } from "#lib/server/i18n.js";

const periodDates = { startDate: new Date("2025-08-01T00:00:00Z"), endDate: new Date("2026-07-31T23:59:59Z") };

function renderNotice(
  locale: "fi" | "en",
  overrides: {
    firstName?: string;
    decisionDate?: Date;
    reason?: string;
    memberships?: Array<{ name: string; startDate: Date; endDate: Date }>;
    overseerContact?: string;
  } = {},
) {
  return memberDeemedResignedTemplate.render(
    locale,
    {
      firstName: overrides.firstName ?? "Member",
      decisionDate: overrides.decisionDate ?? new Date("2026-12-07T12:00:00Z"),
      reason: overrides.reason,
      memberships: overrides.memberships ?? [
        { name: locale === "fi" ? "Varsinainen jäsen" : "Regular member", ...periodDates },
      ],
    },
    getLL(locale),
    "Tietokilta",
    { overseerContact: overrides.overseerContact ?? "hallitus@tietokilta.fi" },
  );
}

describe("memberDeemedResignedTemplate", () => {
  it("renders a Finnish §8 notice with Helsinki date, UTC periods, and board contact", () => {
    // 22:30 UTC on Dec 6 is 00:30 EET on Dec 7 in Europe/Helsinki
    const rendered = renderNotice("fi", {
      firstName: "Masa",
      decisionDate: new Date("2026-12-06T22:30:00Z"),
      reason: "Jäsenmaksu maksamatta kaudelta 2026–2027",
      memberships: [
        { name: "Varsinainen jäsen", ...periodDates },
        { name: "Ulkojäsen", ...periodDates },
      ],
    });

    expect(rendered.subject).toBe("Tietokilta: ilmoitus eronneeksi katsomisesta");
    expect(rendered.text).toContain("Hei Masa,");
    expect(rendered.text).toContain("sääntöjen 8 §:n mukaisesti");
    expect(rendered.text).not.toContain("§67");
    expect(rendered.text).toContain(
      "Jäsenyys: Varsinainen jäsen (1. elokuuta 2025 – 31. heinäkuuta 2026), Ulkojäsen (1. elokuuta 2025 – 31. heinäkuuta 2026)\n" +
        "Päätöspäivä: 7. joulukuuta 2026\n" +
        "Syy: Jäsenmaksu maksamatta kaudelta 2026–2027",
    );
    expect(rendered.text).toContain("hallitus@tietokilta.fi");
  });

  it("renders an English §8 notice with board contact", () => {
    const rendered = renderNotice("en", {
      firstName: "Alex",
      decisionDate: new Date("2026-12-06T22:30:00Z"),
      reason: "Membership fee unpaid",
    });

    expect(rendered.subject).toBe("Tietokilta: notice of deemed resignation");
    expect(rendered.text).toContain("Hi Alex,");
    expect(rendered.text).toContain("under §8 of the bylaws");
    expect(rendered.text).not.toContain("§67");
    expect(rendered.text).toContain(
      "Membership: Regular member (1 August 2025 – 31 July 2026)\nDecision date: 7 December 2026\nReason: Membership fee unpaid",
    );
  });

  it.for([
    {
      locale: "fi" as const,
      reason: undefined,
      expected: "Syy: Eronneeksi katsominen (sääntöjen 8 § 2 mom.) — jäsenmaksu maksamatta",
    },
    {
      locale: "fi" as const,
      reason: "   ",
      expected: "Syy: Eronneeksi katsominen (sääntöjen 8 § 2 mom.) — jäsenmaksu maksamatta",
    },
    {
      locale: "en" as const,
      reason: undefined,
      expected: "Reason: Deemed resigned (bylaws §8 p2) — membership fee unpaid",
    },
    {
      locale: "en" as const,
      reason: "   ",
      expected: "Reason: Deemed resigned (bylaws §8 p2) — membership fee unpaid",
    },
  ])("localizes omitted or blank reason in $locale", ({ locale, reason, expected }) => {
    expect(renderNotice(locale, { reason }).text).toContain(expected);
  });

  it("preserves an explicit reason verbatim and falls back when overseerContact is blank", () => {
    const explicitFiReason = "Eronneeksi katsominen (sääntöjen 8 § 2 mom.) — jäsenmaksu maksamatta";
    const rendered = renderNotice("en", { reason: explicitFiReason, overseerContact: "   " });

    expect(rendered.text).toContain(`Reason: ${explicitFiReason}`);
    expect(rendered.text).toContain("If you believe this is an error or have any questions, please contact the board.");
  });
});
