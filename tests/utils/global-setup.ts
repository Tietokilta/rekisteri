import { PostgreSqlContainer } from "@testcontainers/postgresql";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import path from "node:path";
import type { TestProject } from "vitest/node";
import { TEMPLATE_DATABASE, withDatabase } from "./db";

async function waitForPostgres(url: string, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    const client = postgres(url, { max: 1, connect_timeout: 2 });
    try {
      await client`SELECT 1`;
      return;
    } catch (error) {
      lastError = error;
    } finally {
      await client.end({ timeout: 1 }).catch(() => {});
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Postgres at ${new URL(url).host} did not become ready within ${timeoutMs / 1000}s`, {
    cause: lastError,
  });
}

/**
 * Starts one Postgres container for the whole integration run (or reuses TEST_POSTGRES_URL
 * when CI pre-starts one in the background) and migrates a template database once.
 * Each test file clones the template (see createTestDatabase).
 */
export default async function setup(project: TestProject) {
  const externalUrl = process.env.TEST_POSTGRES_URL;
  let serverUrl: string;
  let stopContainer: (() => Promise<void>) | undefined;

  if (externalUrl) {
    await waitForPostgres(externalUrl);
    serverUrl = externalUrl;
  } else {
    const container = await new PostgreSqlContainer("postgres:17-alpine").start();
    serverUrl = container.getConnectionUri();
    stopContainer = async () => {
      await container.stop();
    };
  }

  const admin = postgres(serverUrl, { max: 1, onnotice: () => {} });
  try {
    await admin.unsafe(`DROP DATABASE IF EXISTS "${TEMPLATE_DATABASE}"`);
    await admin.unsafe(`CREATE DATABASE "${TEMPLATE_DATABASE}"`);
  } finally {
    await admin.end();
  }

  // Disconnect when done: Postgres only clones a template nobody is connected to
  const client = postgres(withDatabase(serverUrl, TEMPLATE_DATABASE), { max: 1 });
  try {
    await migrate(drizzle({ client }), { migrationsFolder: path.join(process.cwd(), "drizzle") });
  } finally {
    await client.end();
  }

  project.provide("postgresUrl", serverUrl);

  return async () => {
    await stopContainer?.();
  };
}
