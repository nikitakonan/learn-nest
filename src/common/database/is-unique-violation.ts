import { Prisma } from '../../generated/prisma/client';

/** Whether a Prisma query failed because it broke a unique constraint (P2002). */
export const isUniqueViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002';
