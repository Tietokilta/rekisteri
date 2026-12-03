import crypto from "node:crypto";
import postgres from "postgres";
import { inject } from "vitest";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { relations } from "../../src/lib/server/db/relations";

type Schema = typeof relations;

declare module "vitest" {
  export interface ProvidedContext {
    /** Postgres server started by tests/utils/global-setup.ts */
    postgresUrl: string;
  }
}

/** Migrated once per run in global setup; every test database is a copy of it */
export const TEMPLATE_DATABASE = "template_test";

export function withDatabase(url: string, database: string) {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

export type TestDatabase = {
  connectionUri: string;
  client: ReturnType<typeof postgres>;
  db: PostgresJsDatabase<Schema>;
};

/**
 * Creates a fresh, migrated database on the run's shared Postgres container.
 * Use in beforeAll and close it with stopTestDatabase in afterAll.
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  const serverUrl = inject("postgresUrl");
  const name = `test_${crypto.randomUUID().replaceAll("-", "")}`;

  const admin = postgres(serverUrl, { max: 1 });
  try {
    await admin.unsafe(`CREATE DATABASE "${name}" TEMPLATE "${TEMPLATE_DATABASE}"`);
  } finally {
    await admin.end();
  }

  const connectionUri = withDatabase(serverUrl, name);
  const client = postgres(connectionUri);
  return { connectionUri, client, db: drizzle({ client, relations }) };
}

/**
 * Closes the connection. The database stays until the container stops at the end of
 * the run: dropping it would cut off app modules that connected to it themselves.
 */
export async function stopTestDatabase(testDb: TestDatabase): Promise<void> {
  await testDb.client.end();
}
