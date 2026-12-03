import assert from "node:assert";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";
import { submitForm, type RemoteUser } from "../utils/call-remote";
import * as table from "#lib/server/db/schema.js";

/**
 * Saving the settings page. The e2e tests can't check the audit diff reliably: every save writes the
 * one app_customization row, so a parallel save could be the latest audit row.
 */

let testDb: TestDatabase;
let db: TestDatabase["db"];
let admin: RemoteUser;
let updateCustomization: typeof import("../../src/routes/[locale=locale]/(app)/admin/settings/data.remote").updateCustomization;

async function current() {
  const [row] = await db.select().from(table.appCustomization).where(eq(table.appCustomization.id, 1));
  assert(row);
  return row;
}

/** The form as the settings page submits it for the saved values, with the given changes */
async function formValues(changes: Record<string, unknown> = {}) {
  const row = await current();
  return {
    accentColor: row.accentColor ?? "",
    organizationNameFi: row.organizationName.fi,
    organizationNameEn: row.organizationName.en,
    organizationLegalNameFi: row.organizationLegalName.fi,
    organizationLegalNameEn: row.organizationLegalName.en,
    appNameFi: row.appName.fi,
    appNameEn: row.appName.en,
    businessId: row.businessId,
    overseerContact: row.overseerContact,
    overseerAddress: row.overseerAddress,
    privacyPolicyFi: row.privacyPolicy.fi,
    privacyPolicyEn: row.privacyPolicy.en,
    organizationRulesUrlFi: row.organizationRulesUrl.fi,
    organizationRulesUrlEn: row.organizationRulesUrl.en,
    memberResignRule: row.memberResignRule ?? "",
    memberResignDefaultReasonFi: row.memberResignDefaultReason.fi,
    memberResignDefaultReasonEn: row.memberResignDefaultReason.en,
    ...changes,
  };
}

async function auditRows() {
  return db.select().from(table.auditLog).where(eq(table.auditLog.action, "app_customization.update"));
}

beforeAll(async () => {
  testDb = await createTestDatabase();
  db = testDb.db;
  const id = crypto.randomUUID();
  const [row] = await db
    .insert(table.user)
    .values({ id, email: `${id}@example.com`, adminRole: "admin" })
    .returning();
  assert(row);
  admin = row;
  await db
    .update(table.appCustomization)
    .set({
      businessId: "1234567-8",
      organizationRulesUrl: { fi: "https://example.com/fi", en: "https://example.com/en" },
    })
    .where(eq(table.appCustomization.id, 1));

  // The remote function reads the app's own DB module, so point it at this file's database first
  const { env } = await import("../../src/lib/server/env");
  Object.assign(env, { DATABASE_URL: testDb.connectionUri });
  ({ updateCustomization } = await import("../../src/routes/[locale=locale]/(app)/admin/settings/data.remote"));
});

afterAll(async () => {
  await stopTestDatabase(testDb);
});

describe("updateCustomization", () => {
  it("saves the changes and audits exactly the fields that changed", async () => {
    const before = (await auditRows()).length;

    await submitForm(updateCustomization, await formValues({ appNameEn: "Renamed", accentColor: "#123456" }), admin);

    const row = await current();
    expect(row.appName.en).toBe("Renamed");
    expect(row.accentColor).toBe("#123456");
    const audits = await auditRows();
    expect(audits).toHaveLength(before + 1);
    expect(audits.at(-1)).toMatchObject({
      userId: admin.id,
      targetType: "app_customization",
      targetId: "1",
      metadata: { changedFields: ["accentColor", "appName"], uploadedImages: [], removedImages: [] },
    });
  });

  it("keeps the saved value of optional fields left empty", async () => {
    await submitForm(
      updateCustomization,
      await formValues({ businessId: "", organizationRulesUrlFi: "", organizationRulesUrlEn: "" }),
      admin,
    );

    const row = await current();
    expect(row.businessId).toBe("1234567-8");
    expect(row.organizationRulesUrl).toEqual({ fi: "https://example.com/fi", en: "https://example.com/en" });
  });

  it("writes no audit row when nothing changed", async () => {
    const before = (await auditRows()).length;

    await submitForm(updateCustomization, await formValues(), admin);

    expect(await auditRows()).toHaveLength(before);
  });

  it("rejects an SVG logo that isn't valid UTF-8 and saves nothing", async () => {
    const before = await current();
    const logo = new File([new Uint8Array([0xff, 0xfe, 0xfd])], "broken.svg", { type: "image/svg+xml" });

    const output = await submitForm(updateCustomization, await formValues({ appNameEn: "Not saved", logo }), admin);

    expect(output.issues).toEqual([
      expect.objectContaining({ name: "logo", message: "Must be a valid UTF-8 SVG image" }),
    ]);
    expect(await current()).toEqual(before);
  });
});
