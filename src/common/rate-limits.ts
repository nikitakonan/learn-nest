const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * Rate limits, counted per client IP and per route. `blockDuration` is how
 * long a client stays blocked once it goes over; it defaults to `ttl`.
 *
 * Counters live in memory, so they reset on restart and assume one instance.
 */
export const RATE_LIMITS = {
  /** Every API route without a tighter limit below. */
  default: { limit: 100, ttl: MINUTE },
  /** Password guessing: a few tries, then a long block. */
  login: { limit: 5, ttl: MINUTE, blockDuration: 15 * MINUTE },
  register: { limit: 5, ttl: HOUR },
  /** Each request can send an email, so keep it tight to protect inboxes. */
  forgot: { limit: 3, ttl: 15 * MINUTE },
  /** Tokens can't be guessed, but each POST hashes a password with bcrypt. */
  reset: { limit: 10, ttl: 15 * MINUTE },
} as const;
