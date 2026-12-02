import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inject } from 'vitest';

// Runs before each test file is imported, so before ConfigModule reads the
// environment. Variables set here take precedence over .env.development.local,
// which keeps the tests off the development database.
const database = inject('database');
const uploadsFolder = mkdtempSync(join(tmpdir(), 'learn-nest-e2e-uploads-'));

Object.assign(process.env, {
  DATABASE_HOST: database.host,
  DATABASE_PORT: String(database.port),
  DATABASE_USER: database.user,
  DATABASE_NAME: database.name,
  // Turns on TypeORM synchronize, which creates the schema from the entities.
  NODE_ENV: 'development',
  JWT_SECRET: 'e2e-secret',
  JWT_EXPIRES_IN: '1h',
  PASSWORD_RESET_URL: 'http://e2e.test/reset',
  UPLOADS_FOLDER: uploadsFolder,
});
delete process.env.MAIL_HOST;

// Registered before the test file's own hooks, so it runs after them.
afterAll(() => {
  rmSync(uploadsFolder, { recursive: true, force: true });
});
