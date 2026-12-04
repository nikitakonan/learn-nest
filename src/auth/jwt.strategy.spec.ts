import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { User } from '../generated/prisma/client';
import { UserService } from '../user/user.service';
import { JwtPayload } from './entities/jwt-payload';
import { JwtStrategy } from './jwt.strategy';

const makeUser = (overrides: Partial<User> = {}): User => ({
  id: 'user-1',
  email: 'jane@example.com',
  name: 'Jane',
  password: 'hash',
  resetPasswordToken: null,
  resetPasswordExpires: null,
  tokenVersion: 0,
  ...overrides,
});

const payload = (overrides: Partial<JwtPayload> = {}): JwtPayload => ({
  sub: 'user-1',
  username: 'jane@example.com',
  name: 'Jane',
  ver: 0,
  ...overrides,
});

describe('JwtStrategy', () => {
  let strategy: JwtStrategy;
  let findById: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    findById = vi.fn().mockResolvedValue(makeUser());
    strategy = new JwtStrategy(
      { get: () => 'test-secret' } as unknown as ConfigService,
      { findById } as unknown as UserService,
    );
  });

  it('returns the user for a token with the current version', async () => {
    findById.mockResolvedValue(makeUser({ tokenVersion: 2 }));

    await expect(strategy.validate(payload({ ver: 2 }))).resolves.toMatchObject(
      { id: 'user-1' },
    );
  });

  it('rejects a token issued before the last password reset', async () => {
    findById.mockResolvedValue(makeUser({ tokenVersion: 2 }));

    await expect(strategy.validate(payload({ ver: 1 }))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('accepts a token without a version until the first reset', async () => {
    await expect(
      strategy.validate(payload({ ver: undefined })),
    ).resolves.toMatchObject({ id: 'user-1' });

    findById.mockResolvedValue(makeUser({ tokenVersion: 1 }));
    await expect(
      strategy.validate(payload({ ver: undefined })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a token whose user no longer exists', async () => {
    findById.mockResolvedValue(null);

    await expect(strategy.validate(payload())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
