import { QueryFailedError } from 'typeorm';

/** Whether a query failed because it broke a unique constraint (Postgres code 23505). */
export const isUniqueViolation = (error: unknown): boolean =>
  error instanceof QueryFailedError && error.driverError?.code === '23505';
