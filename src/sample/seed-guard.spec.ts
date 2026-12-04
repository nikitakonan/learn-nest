import { assertSeedAllowed } from './seed-guard';

const DATABASE_URL = 'postgresql://postgres:secret@localhost:5432/learn_nest';

describe('assertSeedAllowed', () => {
  it.each(['development', 'test', undefined])(
    'allows seeding with NODE_ENV=%s',
    (NODE_ENV) => {
      expect(() => assertSeedAllowed({ NODE_ENV, DATABASE_URL })).not.toThrow();
    },
  );

  it('refuses in production', () => {
    expect(() =>
      assertSeedAllowed({ NODE_ENV: 'production', DATABASE_URL }),
    ).toThrow('NODE_ENV is production');
  });

  it('refuses without a database URL', () => {
    expect(() => assertSeedAllowed({ NODE_ENV: 'development' })).toThrow(
      'DATABASE_URL is not set',
    );
  });
});
