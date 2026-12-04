import { ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '../generated/prisma/client';
import type { User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { UserService } from './user.service';

const uniqueViolation = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });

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

describe('UserService', () => {
  let service: UserService;
  let user: Record<
    'findUnique' | 'findFirst' | 'create' | 'update',
    ReturnType<typeof vi.fn>
  >;
  let store: Record<'findMany' | 'count', ReturnType<typeof vi.fn>>;

  beforeEach(async () => {
    user = {
      findUnique: vi.fn().mockResolvedValue(null),
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(async ({ data }) => makeUser(data)),
      update: vi.fn(async ({ data }) => makeUser(data)),
    };
    store = {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        UserService,
        { provide: PrismaService, useValue: { user, store } },
      ],
    }).compile();

    service = moduleRef.get(UserService);
  });

  describe('findByEmail', () => {
    it('looks the email up in lowercase', async () => {
      const jane = makeUser();
      user.findUnique.mockResolvedValue(jane);

      await expect(service.findByEmail('Jane@Example.COM')).resolves.toBe(jane);
      expect(user.findUnique).toHaveBeenCalledWith({
        where: { email: 'jane@example.com' },
      });
    });
  });

  describe('create', () => {
    const data = {
      email: 'jane@example.com',
      name: 'Jane',
      password: 'hash',
    };

    it('saves a user whose email is not registered', async () => {
      await expect(service.create(data)).resolves.toMatchObject(data);
      expect(user.findUnique).toHaveBeenCalledWith({
        where: { email: 'jane@example.com' },
      });
      expect(user.create).toHaveBeenCalledWith({ data });
    });

    it('saves the email in lowercase', async () => {
      const saved = await service.create({
        ...data,
        email: 'Jane@Example.COM',
      });

      expect(saved.email).toBe('jane@example.com');
    });

    it('rejects a registered email without saving', async () => {
      user.findUnique.mockResolvedValue(makeUser({ id: 'someone-else' }));

      await expect(service.create(data)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(user.create).not.toHaveBeenCalled();
    });

    it('turns a unique violation from a concurrent registration into a 409', async () => {
      user.create.mockRejectedValue(uniqueViolation());

      await expect(service.create(data)).rejects.toThrow(
        new ConflictException('That email is already registered'),
      );
    });

    it('rethrows other database errors unchanged', async () => {
      const error = new Error('connection lost');
      user.create.mockRejectedValue(error);

      await expect(service.create(data)).rejects.toBe(error);
    });
  });

  describe('findByResetToken', () => {
    it('only matches tokens that expire in the future', async () => {
      const before = Date.now();

      await service.findByResetToken('token-hash');

      const { where } = user.findFirst.mock.calls[0][0];
      expect(where.resetPasswordToken).toBe('token-hash');
      const cutoff = where.resetPasswordExpires.gt.getTime();
      expect(cutoff).toBeGreaterThanOrEqual(before);
      expect(cutoff).toBeLessThanOrEqual(Date.now());
    });
  });

  describe('setPasswordResetToken', () => {
    it('stores the token hash and its expiry', async () => {
      const expires = new Date('2030-01-01T00:00:00Z');

      await service.setPasswordResetToken('user-1', 'token-hash', expires);

      expect(user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: {
          resetPasswordToken: 'token-hash',
          resetPasswordExpires: expires,
        },
      });
    });
  });

  describe('setPassword', () => {
    it('saves the new hash, clears the reset token and revokes older access tokens', async () => {
      user.update.mockResolvedValue(makeUser({ tokenVersion: 1 }));

      const updated = await service.setPassword('user-1', 'new-hash');

      // Incremented in the database, so concurrent resets can't both read and
      // write the same version.
      expect(user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: {
          password: 'new-hash',
          resetPasswordToken: null,
          resetPasswordExpires: null,
          tokenVersion: { increment: 1 },
        },
      });
      expect(updated.tokenVersion).toBe(1);
    });
  });

  describe('updateAccount', () => {
    it('returns the account unchanged, without writing, for an empty update', async () => {
      await expect(service.updateAccount(makeUser(), {})).resolves.toEqual({
        id: 'user-1',
        name: 'Jane',
        email: 'jane@example.com',
      });
      expect(user.update).not.toHaveBeenCalled();
    });

    it('does not look up or write the email when it has not changed', async () => {
      await service.updateAccount(makeUser(), { email: 'jane@example.com' });

      expect(user.findUnique).not.toHaveBeenCalled();
      expect(user.update).not.toHaveBeenCalled();
    });

    it('treats the same email in another case as unchanged', async () => {
      await service.updateAccount(makeUser(), { email: 'Jane@Example.COM' });

      expect(user.findUnique).not.toHaveBeenCalled();
      expect(user.update).not.toHaveBeenCalled();
    });

    it('saves a new email in lowercase', async () => {
      const result = await service.updateAccount(makeUser(), {
        email: 'Janet@Example.COM',
      });

      expect(result.email).toBe('janet@example.com');
    });

    it('updates only the name when only the name is sent', async () => {
      const result = await service.updateAccount(makeUser(), {
        name: 'Janet',
      });

      expect(user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { name: 'Janet' },
      });
      expect(result).toEqual({
        id: 'user-1',
        name: 'Janet',
        email: 'jane@example.com',
      });
    });

    it('updates a new email that is free', async () => {
      const result = await service.updateAccount(makeUser(), {
        name: 'Janet',
        email: 'janet@example.com',
      });

      expect(user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { name: 'Janet', email: 'janet@example.com' },
      });
      expect(result.email).toBe('janet@example.com');
    });

    it('rejects an email that another user has, without writing', async () => {
      user.findUnique.mockResolvedValue(makeUser({ id: 'user-2' }));

      await expect(
        service.updateAccount(makeUser(), {
          name: 'Janet',
          email: 'taken@example.com',
        }),
      ).rejects.toThrow(new ConflictException('That email is already in use'));
      expect(user.update).not.toHaveBeenCalled();
    });

    it('turns a unique violation from a concurrent change into a 409', async () => {
      user.update.mockRejectedValue(uniqueViolation());

      await expect(
        service.updateAccount(makeUser(), { email: 'janet@example.com' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('rethrows other database errors unchanged', async () => {
      const error = new Error('connection lost');
      user.update.mockRejectedValue(error);

      await expect(
        service.updateAccount(makeUser(), { name: 'Janet' }),
      ).rejects.toBe(error);
    });

    it('never returns the password or reset token', async () => {
      user.update.mockResolvedValue(
        makeUser({ name: 'Janet', resetPasswordToken: 'token-hash' }),
      );

      const result = await service.updateAccount(makeUser(), {
        name: 'Janet',
      });

      expect(Object.keys(result).sort()).toEqual(['email', 'id', 'name']);
    });
  });

  describe('findHeartedStores', () => {
    it("returns the user's hearted stores, newest first", async () => {
      store.findMany.mockResolvedValue([
        {
          id: 'store-1',
          name: 'Coffee Corner',
          slug: 'coffee-corner',
          description: '',
          created: new Date(),
          photo: null,
          address: '1 Main St',
          lng: -79.87,
          lat: 43.25,
          authorId: 'user-2',
          tags: [],
          author: { id: 'user-2', name: 'Bob' },
        },
      ]);

      const stores = await service.findHeartedStores('user-1');

      expect(stores.map((s) => s.id)).toEqual(['store-1']);
      expect(store.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { heartedBy: { some: { id: 'user-1' } } },
          orderBy: { created: 'desc' },
        }),
      );
    });
  });

  describe('toggleHeart', () => {
    beforeEach(() => {
      store.findMany.mockResolvedValue([{ id: 'store-1' }]);
    });

    it('hearts a store the user has not hearted', async () => {
      store.count.mockResolvedValue(0);

      await expect(service.toggleHeart('user-1', 'store-1')).resolves.toEqual({
        hearted: true,
        hearts: ['store-1'],
      });
      expect(user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { hearts: { connect: { id: 'store-1' } } },
      });
    });

    it('unhearts a store the user has hearted', async () => {
      store.count.mockResolvedValue(1);

      await expect(
        service.toggleHeart('user-1', 'store-1'),
      ).resolves.toMatchObject({ hearted: false });
      expect(user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { hearts: { disconnect: { id: 'store-1' } } },
      });
    });
  });
});
