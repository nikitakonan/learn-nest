import { BadRequestException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import type { Mocked } from 'vitest';
import { MailService } from '../mail/mail.service';
import type { User } from '../generated/prisma/client';
import { UserService } from '../user/user.service';
import { AuthService, hashResetToken } from './auth.service';

const makeUser = (overrides: Partial<User> = {}): User => ({
  id: 'user-1',
  email: 'jane@example.com',
  name: 'Jane',
  password: 'unused',
  resetPasswordToken: null,
  resetPasswordExpires: null,
  tokenVersion: 0,
  ...overrides,
});

describe('AuthService', () => {
  let service: AuthService;
  let jwtService: JwtService;
  let userService: Mocked<
    Pick<
      UserService,
      | 'findByEmail'
      | 'findHeartIds'
      | 'create'
      | 'setPasswordResetToken'
      | 'findByResetToken'
      | 'setPassword'
    >
  >;
  let mailService: { send: ReturnType<typeof vi.fn> };
  let config: Record<string, string>;

  beforeEach(async () => {
    userService = {
      findByEmail: vi.fn(),
      findHeartIds: vi.fn().mockResolvedValue([]),
      create: vi.fn(),
      setPasswordResetToken: vi.fn(),
      findByResetToken: vi.fn(),
      setPassword: vi.fn(),
    };
    mailService = { send: vi.fn().mockResolvedValue(undefined) };
    config = {
      JWT_EXPIRES_IN: '1h',
      PASSWORD_RESET_URL: 'https://app.example.com/reset',
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UserService, useValue: userService },
        { provide: MailService, useValue: mailService },
        {
          provide: JwtService,
          useValue: new JwtService({ secret: 'test-secret' }),
        },
        {
          provide: ConfigService,
          useValue: {
            get: (key: string, defaultValue?: unknown) =>
              config[key] ?? defaultValue,
          },
        },
      ],
    }).compile();

    service = moduleRef.get(AuthService);
    jwtService = moduleRef.get(JwtService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('login', () => {
    it('returns a signed token, its issue time, and the user with hearts', async () => {
      userService.findHeartIds.mockResolvedValue(['store-1', 'store-2']);

      const result = await service.login({
        id: 'user-1',
        email: 'jane@example.com',
        name: 'Jane',
        tokenVersion: 3,
      });

      const payload = jwtService.verify(result.access_token);
      expect(payload).toMatchObject({
        sub: 'user-1',
        username: 'jane@example.com',
        name: 'Jane',
        ver: 3,
      });
      expect(result.issued).toBe(new Date(payload.iat * 1000).toISOString());
      expect(result.expiresIn).toBe('1h');
      expect(result.user).toEqual({
        id: 'user-1',
        name: 'Jane',
        email: 'jane@example.com',
        hearts: ['store-1', 'store-2'],
      });
      expect(userService.findHeartIds).toHaveBeenCalledWith('user-1');
    });

    it('fails instead of returning a token without hearts when loading them fails', async () => {
      userService.findHeartIds.mockRejectedValue(new Error('db down'));

      await expect(
        service.login({
          id: 'user-1',
          email: 'jane@example.com',
          name: 'Jane',
          tokenVersion: 0,
        }),
      ).rejects.toThrow('db down');
    });
  });

  describe('register', () => {
    it('creates a user with a bcrypt hash instead of the plain password', async () => {
      await service.register({
        email: 'jane@example.com',
        name: 'Jane',
        password: 'secret123',
      } as never);

      expect(userService.create).toHaveBeenCalledTimes(1);
      const created = userService.create.mock.calls[0][0];
      expect(created).toEqual({
        email: 'jane@example.com',
        name: 'Jane',
        password: expect.any(String),
      });
      expect(created).toMatchObject({
        email: 'jane@example.com',
        name: 'Jane',
      });
      expect(created.password).not.toBe('secret123');
      await expect(bcrypt.compare('secret123', created.password)).resolves.toBe(
        true,
      );
    });

    it('propagates the ConflictException for an email that is already registered', async () => {
      userService.create.mockRejectedValue(
        new ConflictException('That email is already registered'),
      );

      await expect(
        service.register({
          email: 'jane@example.com',
          name: 'Jane',
          password: 'secret123',
        } as never),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('forgotPassword', () => {
    it('does nothing for an unknown email', async () => {
      userService.findByEmail.mockResolvedValue(null);

      await service.forgotPassword('nobody@example.com');

      expect(userService.setPasswordResetToken).not.toHaveBeenCalled();
      expect(mailService.send).not.toHaveBeenCalled();
    });

    it('stores only the token hash, with a one-hour expiry, and mails the link', async () => {
      userService.findByEmail.mockResolvedValue(makeUser());
      const before = Date.now();

      await service.forgotPassword('jane@example.com');

      const [userId, tokenHash, expires] =
        userService.setPasswordResetToken.mock.calls[0];
      expect(userId).toBe('user-1');

      const message = mailService.send.mock.calls[0][0];
      expect(message.to).toBe('jane@example.com');
      const token = message.text.match(
        /https:\/\/app\.example\.com\/reset\/([0-9a-f]{64})/,
      )?.[1];
      expect(token).toBeDefined();
      expect(tokenHash).toBe(hashResetToken(token));
      expect(tokenHash).not.toBe(token);

      const hour = 60 * 60 * 1000;
      expect(expires.getTime()).toBeGreaterThanOrEqual(before + hour);
      expect(expires.getTime()).toBeLessThanOrEqual(Date.now() + hour);
    });

    it('handles a trailing slash in PASSWORD_RESET_URL', async () => {
      config.PASSWORD_RESET_URL = 'https://app.example.com/reset/';
      userService.findByEmail.mockResolvedValue(makeUser());

      await service.forgotPassword('jane@example.com');

      expect(mailService.send.mock.calls[0][0].text).toMatch(
        /https:\/\/app\.example\.com\/reset\/[0-9a-f]{64}/,
      );
    });

    it('falls back to a localhost URL built from PORT', async () => {
      delete config.PASSWORD_RESET_URL;
      config.PORT = '4000';
      userService.findByEmail.mockResolvedValue(makeUser());

      await service.forgotPassword('jane@example.com');

      expect(mailService.send.mock.calls[0][0].text).toMatch(
        /http:\/\/localhost:4000\/api\/auth\/reset\/[0-9a-f]{64}/,
      );
    });

    it('escapes the user name in the HTML body', async () => {
      userService.findByEmail.mockResolvedValue(
        makeUser({ name: '<script>"x"</script>' }),
      );

      await service.forgotPassword('jane@example.com');

      const { html } = mailService.send.mock.calls[0][0];
      expect(html).toContain('&lt;script&gt;&quot;x&quot;&lt;/script&gt;');
      expect(html).not.toContain('<script>');
    });

    it('swallows mail errors so registered emails are not revealed', async () => {
      userService.findByEmail.mockResolvedValue(makeUser());
      mailService.send.mockRejectedValue(new Error('SMTP down'));
      const logError = vi
        .spyOn(service['logger'], 'error')
        .mockImplementation(() => undefined);

      await expect(
        service.forgotPassword('jane@example.com'),
      ).resolves.toBeUndefined();
      expect(logError).toHaveBeenCalled();
    });

    it('sends no email when the token cannot be stored', async () => {
      userService.findByEmail.mockResolvedValue(makeUser());
      userService.setPasswordResetToken.mockRejectedValue(new Error('db down'));

      await expect(service.forgotPassword('jane@example.com')).rejects.toThrow(
        'db down',
      );
      expect(mailService.send).not.toHaveBeenCalled();
    });

    it('issues a different token on each request', async () => {
      userService.findByEmail.mockResolvedValue(makeUser());

      await service.forgotPassword('jane@example.com');
      await service.forgotPassword('jane@example.com');

      const [first, second] = userService.setPasswordResetToken.mock.calls;
      expect(first[1]).not.toBe(second[1]);
    });
  });

  describe('checkResetToken', () => {
    it('looks the user up by the token hash', async () => {
      const user = makeUser();
      userService.findByResetToken.mockResolvedValue(user);

      await expect(service.checkResetToken('abc')).resolves.toBe(user);
      expect(userService.findByResetToken).toHaveBeenCalledWith(
        hashResetToken('abc'),
      );
    });

    it('throws BadRequestException for an invalid or expired token', async () => {
      userService.findByResetToken.mockResolvedValue(null);

      await expect(service.checkResetToken('abc')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('resetPassword', () => {
    it('saves a hash of the new password and logs the user in', async () => {
      userService.findByResetToken.mockResolvedValue(makeUser());
      userService.setPassword.mockResolvedValue(makeUser({ tokenVersion: 1 }));

      const result = await service.resetPassword('abc', 'newpass123');

      const [userId, passwordHash] = userService.setPassword.mock.calls[0];
      expect(userId).toBe('user-1');
      await expect(bcrypt.compare('newpass123', passwordHash)).resolves.toBe(
        true,
      );
      expect(result.user).toMatchObject({
        id: 'user-1',
        email: 'jane@example.com',
      });
      expect(result.access_token).toEqual(expect.any(String));
    });

    it('signs the new token with the version the reset raised, so it outlives the reset', async () => {
      userService.findByResetToken.mockResolvedValue(
        makeUser({ tokenVersion: 4 }),
      );
      userService.setPassword.mockResolvedValue(makeUser({ tokenVersion: 5 }));

      const result = await service.resetPassword('abc', 'newpass123');

      expect(jwtService.verify(result.access_token).ver).toBe(5);
    });

    it('does not change the password when the token is invalid', async () => {
      userService.findByResetToken.mockResolvedValue(null);

      await expect(
        service.resetPassword('abc', 'newpass123'),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(userService.setPassword).not.toHaveBeenCalled();
    });

    it('does not log the user in when saving the password fails', async () => {
      userService.findByResetToken.mockResolvedValue(makeUser());
      userService.setPassword.mockRejectedValue(new Error('db down'));
      const signAsync = vi.spyOn(jwtService, 'signAsync');

      await expect(service.resetPassword('abc', 'newpass123')).rejects.toThrow(
        'db down',
      );
      expect(signAsync).not.toHaveBeenCalled();
    });
  });

  describe('validateUser', () => {
    let passwordHash: string;

    beforeAll(async () => {
      passwordHash = await bcrypt.hash('secret123', 4);
    });

    it('returns the user without the password when it matches', async () => {
      userService.findByEmail.mockResolvedValue(
        makeUser({ password: passwordHash }),
      );

      await expect(
        service.validateUser('jane@example.com', 'secret123'),
      ).resolves.toEqual({
        id: 'user-1',
        name: 'Jane',
        email: 'jane@example.com',
        tokenVersion: 0,
      });
    });

    it('returns null for a wrong password', async () => {
      userService.findByEmail.mockResolvedValue(
        makeUser({ password: passwordHash }),
      );

      await expect(
        service.validateUser('jane@example.com', 'wrong'),
      ).resolves.toBeNull();
    });

    it('returns null for an unknown email, still comparing against a hash', async () => {
      userService.findByEmail.mockResolvedValue(null);
      const passwordMatch = vi.spyOn(service, 'passwordMatch');

      await expect(
        service.validateUser('nobody@example.com', 'secret123'),
      ).resolves.toBeNull();
      expect(passwordMatch).toHaveBeenCalledWith(
        'secret123',
        expect.stringMatching(/^\$2[aby]\$10\$/),
      );
    });
  });
});
