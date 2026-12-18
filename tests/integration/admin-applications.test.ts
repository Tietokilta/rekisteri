import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { getAdminNavSections } from "#lib/navigation.js";
import { getLL } from "#lib/server/i18n.js";
import { env } from "#lib/server/env.js";
import { createTestDatabase, stopTestDatabase, type TestDatabase } from "../utils/db";

let testDb: TestDatabase;

beforeAll(async () => {
  testDb = await createTestDatabase();
  Object.assign(env, { DATABASE_URL: testDb.connectionUri });
});

afterAll(async () => {
  await stopTestDatabase(testDb);
});

async function setup(enabled: boolean) {
  Object.assign(env, { OIDC_ENABLED: enabled });
  const { load: loadLayout } = await import("../../src/routes/[locale=locale]/(app)/+layout.server");
  const { load: loadApplications } =
    await import("../../src/routes/[locale=locale]/(app)/admin/applications/+page.server");
  const event = {
    locals: { user: { id: crypto.randomUUID(), adminRole: "admin" }, session: {} },
    cookies: { get: vi.fn() },
  } as unknown as Parameters<typeof loadApplications>[0];

  const layout = await loadLayout(event);
  const links = getAdminNavSections("en", getLL("en"), Boolean(layout?.oidcEnabled)).flatMap((section) =>
    section.items.map((item) => item.href),
  );
  return { layout, links, openApplications: () => loadApplications(event) };
}

it("allows registering the first client without showing personal connected apps", async () => {
  const { layout, links, openApplications } = await setup(true);
  expect(layout).toMatchObject({ oidcEnabled: true, hasOidcClients: false });
  expect(links).toContain("/en/admin/applications");
  await expect(openApplications()).resolves.toEqual({ oidcClients: [], groups: [] });
});

it("hides and blocks applications but keeps users and groups when OIDC is disabled", async () => {
  const { links, openApplications } = await setup(false);
  expect(links).toContain("/en/admin/users");
  expect(links).toContain("/en/admin/groups");
  expect(links).not.toContain("/en/admin/applications");
  await expect(openApplications()).rejects.toMatchObject({ status: 404 });
});
