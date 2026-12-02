import { Prisma } from '../../generated/prisma/client';
import { isUniqueViolation } from './is-unique-violation';

const prismaError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError('query failed', {
    code,
    clientVersion: 'test',
  });

describe('isUniqueViolation', () => {
  it('is true for a unique constraint violation (P2002)', () => {
    expect(isUniqueViolation(prismaError('P2002'))).toBe(true);
  });

  it('is false for other Prisma errors', () => {
    // P2003 is a foreign key violation.
    expect(isUniqueViolation(prismaError('P2003'))).toBe(false);
  });

  it.each([new Error('P2002'), { code: 'P2002' }, null])(
    'is false for %j, which is not a Prisma error',
    (error) => {
      expect(isUniqueViolation(error)).toBe(false);
    },
  );
});
