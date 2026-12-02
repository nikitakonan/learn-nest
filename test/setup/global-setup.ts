import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { execFileSync } from 'node:child_process';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    /** Connection URL of the e2e database. */
    databaseUrl: string;
  }
}

const DEFAULT_IMAGE = 'postgis/postgis:17-3.5';

/**
 * Starts one throwaway PostGIS database for the whole e2e run and applies the
 * migrations to it, as a production deploy does.
 */
export default async function setup(project: TestProject) {
  const image = process.env.E2E_POSTGIS_IMAGE;
  const container = await new PostgreSqlContainer(image ?? DEFAULT_IMAGE)
    // postgis/postgis is published for amd64 only, so on Apple Silicon Docker
    // runs it under emulation, which still starts in a few seconds. An image
    // set through E2E_POSTGIS_IMAGE runs on the host's own platform.
    .withPlatform(image ? undefined : 'linux/amd64')
    .withDatabase('learn_nest_e2e')
    .start();
  const databaseUrl = container.getConnectionUri();

  // Fails the run if a migration fails, or if the schema needs one that
  // hasn't been written: the tests then hit missing tables or columns.
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'inherit',
  });

  project.provide('databaseUrl', databaseUrl);

  return async () => {
    await container.stop();
  };
}
