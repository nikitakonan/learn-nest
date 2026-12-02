import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';

// The same files, in the same order, as ConfigModule in src/app.module.ts.
// Variables already in the environment take precedence.
config({ path: ['.env.development.local', '.env'], quiet: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Not env('DATABASE_URL'), which throws when it's unset: `prisma generate`
  // doesn't need a database and must work without one (in CI and Docker builds).
  datasource: { url: process.env.DATABASE_URL },
});
