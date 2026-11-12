import { QueryFailedError } from 'typeorm';
import { isUniqueViolation } from './is-unique-violation';

const queryError = (code: string) =>
  new QueryFailedError('INSERT ...', [], Object.assign(new Error(), { code }));

describe('isUniqueViolation', () => {
  it('is true for a Postgres unique violation (23505)', () => {
    expect(isUniqueViolation(queryError('23505'))).toBe(true);
  });

  it('is false for other query errors', () => {
    // 23503 is a foreign key violation.
    expect(isUniqueViolation(queryError('23503'))).toBe(false);
  });

  it.each([new Error('23505'), { driverError: { code: '23505' } }, null])(
    'is false for %j, which is not a QueryFailedError',
    (error) => {
      expect(isUniqueViolation(error)).toBe(false);
    },
  );
});
