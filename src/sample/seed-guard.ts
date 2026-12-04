/**
 * Throws unless it's safe to run the seed script, which deletes every row.
 *
 * The script loads .env.development.local, but dotenv never overrides
 * variables already set, so in the production container it would use the
 * production DATABASE_URL. NODE_ENV=production (set in the image) stops it.
 */
export function assertSeedAllowed(env: NodeJS.ProcessEnv): void {
  if (env.NODE_ENV === 'production') {
    throw new Error(
      'Refusing to seed: NODE_ENV is production, and seeding deletes all data',
    );
  }
  if (!env.DATABASE_URL) {
    throw new Error(
      'Refusing to seed: DATABASE_URL is not set (put it in .env.development.local)',
    );
  }
}
