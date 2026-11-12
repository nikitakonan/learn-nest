import { ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { QueryFailedError } from 'typeorm';
import { User } from './entities/user.entity';
import { UserService } from './user.service';

const uniqueViolation = () =>
  new QueryFailedError(
    'INSERT ...',
    [],
    Object.assign(new Error('duplicate key'), { code: '23505' }),
  );

const makeUser = (overrides: Partial<User> = {}): User =>
  Object.assign(new User(), {
    id: 'user-1',
    email: 'jane@example.com',
    name: 'Jane',
    password: 'hash',
    ...overrides,
  });

describe('UserService', () => {
  let service: UserService;
  let repo: {
    findOneBy: ReturnType<typeof vi.fn>;
    findOne: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    repo = {
      findOneBy: vi.fn().mockResolvedValue(null),
      findOne: vi.fn(),
      save: vi.fn(async (user) => user),
      update: vi.fn(),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        UserService,
        { provide: getRepositoryToken(User), useValue: repo },
      ],
    }).compile();

    service = moduleRef.get(UserService);
  });

  describe('create', () => {
    it('saves a user whose email is not registered', async () => {
      const user = makeUser();

      await expect(service.create(user)).resolves.toBe(user);
      expect(repo.findOneBy).toHaveBeenCalledWith({
        email: 'jane@example.com',
      });
      expect(repo.save).toHaveBeenCalledWith(user);
    });

    it('rejects a registered email without saving', async () => {
      repo.findOneBy.mockResolvedValue(makeUser({ id: 'someone-else' }));

      await expect(service.create(makeUser())).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('turns a unique violation from a concurrent registration into a 409', async () => {
      repo.save.mockRejectedValue(uniqueViolation());

      await expect(service.create(makeUser())).rejects.toThrow(
        new ConflictException('That email is already registered'),
      );
    });

    it('rethrows other database errors unchanged', async () => {
      const error = new Error('connection lost');
      repo.save.mockRejectedValue(error);

      await expect(service.create(makeUser())).rejects.toBe(error);
    });
  });

  describe('findByResetToken', () => {
    it('only matches tokens that expire in the future', async () => {
      const before = Date.now();

      await service.findByResetToken('token-hash');

      const where = repo.findOneBy.mock.calls[0][0];
      expect(where.resetPasswordToken).toBe('token-hash');
      expect(where.resetPasswordExpires.type).toBe('moreThan');
      const cutoff = where.resetPasswordExpires.value.getTime();
      expect(cutoff).toBeGreaterThanOrEqual(before);
      expect(cutoff).toBeLessThanOrEqual(Date.now());
    });
  });

  describe('setPasswordResetToken', () => {
    it('stores the token hash and its expiry', async () => {
      const expires = new Date('2030-01-01T00:00:00Z');

      await service.setPasswordResetToken('user-1', 'token-hash', expires);

      expect(repo.update).toHaveBeenCalledWith('user-1', {
        resetPasswordToken: 'token-hash',
        resetPasswordExpires: expires,
      });
    });
  });

  describe('setPassword', () => {
    it('saves the new hash and clears the reset token so it cannot be reused', async () => {
      await service.setPassword('user-1', 'new-hash');

      expect(repo.update).toHaveBeenCalledWith('user-1', {
        password: 'new-hash',
        resetPasswordToken: null,
        resetPasswordExpires: null,
      });
    });
  });

  describe('updateAccount', () => {
    it('returns the account unchanged, without writing, for an empty update', async () => {
      await expect(service.updateAccount(makeUser(), {})).resolves.toEqual({
        id: 'user-1',
        name: 'Jane',
        email: 'jane@example.com',
      });
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('does not look up or write the email when it has not changed', async () => {
      await service.updateAccount(makeUser(), { email: 'jane@example.com' });

      expect(repo.findOneBy).not.toHaveBeenCalled();
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('updates only the name when only the name is sent', async () => {
      const result = await service.updateAccount(makeUser(), {
        name: 'Janet',
      });

      expect(repo.update).toHaveBeenCalledWith('user-1', { name: 'Janet' });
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

      expect(repo.update).toHaveBeenCalledWith('user-1', {
        name: 'Janet',
        email: 'janet@example.com',
      });
      expect(result.email).toBe('janet@example.com');
    });

    it('rejects an email that another user has, without writing', async () => {
      repo.findOneBy.mockResolvedValue(makeUser({ id: 'user-2' }));

      await expect(
        service.updateAccount(makeUser(), {
          name: 'Janet',
          email: 'taken@example.com',
        }),
      ).rejects.toThrow(new ConflictException('That email is already in use'));
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('turns a unique violation from a concurrent change into a 409', async () => {
      repo.update.mockRejectedValue(uniqueViolation());

      await expect(
        service.updateAccount(makeUser(), { email: 'janet@example.com' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('rethrows other database errors unchanged', async () => {
      const error = new Error('connection lost');
      repo.update.mockRejectedValue(error);

      await expect(
        service.updateAccount(makeUser(), { name: 'Janet' }),
      ).rejects.toBe(error);
    });

    it('never returns the password or reset token', async () => {
      const result = await service.updateAccount(
        makeUser({ resetPasswordToken: 'token-hash' }),
        { name: 'Janet' },
      );

      expect(Object.keys(result).sort()).toEqual(['email', 'id', 'name']);
    });
  });

  describe('findHeartedStores', () => {
    it("returns the user's hearted stores", async () => {
      const hearts = [{ id: 'store-1' }];
      repo.findOne.mockResolvedValue(makeUser({ hearts } as Partial<User>));

      await expect(service.findHeartedStores('user-1')).resolves.toBe(hearts);
    });

    it('returns an empty list for an unknown user', async () => {
      repo.findOne.mockResolvedValue(null);

      await expect(service.findHeartedStores('nobody')).resolves.toEqual([]);
    });
  });
});
