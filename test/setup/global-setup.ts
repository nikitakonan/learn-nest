import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';

export interface TestDatabase {
  host: string;
  port: number;
  user: string;
  name: string;
}

declare module 'vitest' {
  export interface ProvidedContext {
    database: TestDatabase;
  }
}

const DEFAULT_IMAGE = 'postgis/postgis:17-3.5';

/** Starts one throwaway PostGIS database for the whole e2e run. */
export default async function setup(project: TestProject) {
  const image = process.env.E2E_POSTGIS_IMAGE;
  const container = await new PostgreSqlContainer(image ?? DEFAULT_IMAGE)
    // postgis/postgis is published for amd64 only, so on Apple Silicon Docker
    // runs it under emulation, which still starts in a few seconds. An image
    // set through E2E_POSTGIS_IMAGE runs on the host's own platform.
    .withPlatform(image ? undefined : 'linux/amd64')
    .withDatabase('learn_nest_e2e')
    // The app's TypeORM config has no password setting.
    .withEnvironment({ POSTGRES_HOST_AUTH_METHOD: 'trust' })
    .start();

  project.provide('database', {
    host: container.getHost(),
    port: container.getPort(),
    user: container.getUsername(),
    name: container.getDatabase(),
  });

  return async () => {
    await container.stop();
  };
}
