import { PostgreSqlContainer } from "@testcontainers/postgresql";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import path from "node:path";
import type { TestProject } from "vitest/node";
import { TEMPLATE_DATABASE, withDatabase } from "./db";

/**
 * Starts one Postgres container for the whole integration run and migrates a template
 * database once. Each test file clones the template (see createTestDatabase).
 */
export default async function setup(project: TestProject) {
  const container = await new PostgreSqlContainer("postgres:17-alpine").start();
  const serverUrl = container.getConnectionUri();

  const admin = postgres(serverUrl, { max: 1 });
  await admin.unsafe(`CREATE DATABASE "${TEMPLATE_DATABASE}"`);
  await admin.end();

  // Disconnect when done: Postgres only clones a template nobody is connected to
  const client = postgres(withDatabase(serverUrl, TEMPLATE_DATABASE), { max: 1 });
  await migrate(drizzle({ client }), { migrationsFolder: path.join(process.cwd(), "drizzle") });
  await client.end();

  project.provide("postgresUrl", serverUrl);

  return async () => {
    await container.stop();
  };
}
