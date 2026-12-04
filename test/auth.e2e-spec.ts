import { JwtService } from '@nestjs/jwt';
import {
  createTestApp,
  defaultUser,
  registerAndLogin,
  TestApp,
} from './utils/test-app';

const forgotMessage =
  'If that email is registered, a password reset link has been sent to it';

describe('Auth (e2e)', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await createTestApp();
  });

  beforeEach(async () => {
    await testApp.reset();
  });

  afterAll(async () => {
    await testApp.close();
  });

  const register = (body: object) =>
    testApp.http().post('/api/auth/register').send(body);
  const login = (email: string, password: string) =>
    testApp.http().post('/api/auth/login').send({ email, password });
  const account = (token?: string) => {
    const req = testApp.http().get('/api/user/account');
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };

  /** Requests a reset email and returns the token from its link. */
  const requestResetToken = async (email = defaultUser.email) => {
    await testApp.http().post('/api/auth/forgot').send({ email }).expect(200);
    const mail = testApp.mails.at(-1);
    return mail.text.match(/http:\/\/e2e\.test\/reset\/([0-9a-f]{64})/)[1];
  };

  describe('register and login', () => {
    it('registers a user who can then log in and open their account', async () => {
      await register({
        ...defaultUser,
        passwordConfirm: defaultUser.password,
      }).expect(201);

      const { body } = await login(
        defaultUser.email,
        defaultUser.password,
      ).expect(200);
      expect(body).toEqual({
        access_token: expect.any(String),
        expiresIn: '1h',
        issued: expect.any(String),
        user: {
          id: expect.any(String),
          name: 'Jane',
          email: 'jane@example.com',
          hearts: [],
        },
      });

      await account(body.access_token)
        .expect(200)
        .expect({ id: body.user.id, name: 'Jane', email: 'jane@example.com' });
    });

    it('stores a bcrypt hash, not the password', async () => {
      await registerAndLogin(testApp);

      const user = await testApp.prisma.user.findUniqueOrThrow({
        where: { email: defaultUser.email },
      });
      expect(user.password).toMatch(/^\$2[aby]\$10\$/);
    });

    it('rejects an email that is already registered with 409', async () => {
      await registerAndLogin(testApp);

      const { body } = await register({
        name: 'Other Jane',
        email: defaultUser.email,
        password: 'another123',
        passwordConfirm: 'another123',
      }).expect(409);
      expect(body.message).toBe('That email is already registered');
    });

    describe('emails in another case', () => {
      it('are saved in lowercase', async () => {
        await register({
          ...defaultUser,
          email: 'Jane@Example.COM',
          passwordConfirm: defaultUser.password,
        }).expect(201);

        const { body } = await login(
          defaultUser.email,
          defaultUser.password,
        ).expect(200);
        expect(body.user.email).toBe('jane@example.com');
      });

      it('log in to the same account', async () => {
        const { user } = await registerAndLogin(testApp);

        const { body } = await login(
          'JANE@example.com',
          defaultUser.password,
        ).expect(200);
        expect(body.user.id).toBe(user.id);
      });

      it('cannot register a second account', async () => {
        await registerAndLogin(testApp);

        await register({
          ...defaultUser,
          email: 'JANE@EXAMPLE.COM',
          passwordConfirm: defaultUser.password,
        }).expect(409);
      });

      it('get a password reset email', async () => {
        await registerAndLogin(testApp);

        await testApp
          .http()
          .post('/api/auth/forgot')
          .send({ email: 'JANE@EXAMPLE.COM' })
          .expect(200);
        expect(testApp.mails.map((mail) => mail.to)).toEqual([
          defaultUser.email,
        ]);
      });
    });

    it.each([
      [
        'mismatched passwords',
        { passwordConfirm: 'different1' },
        'Passwords do not match',
      ],
      [
        'a short password',
        { password: 'short', passwordConfirm: 'short' },
        'password must be longer than or equal to 8 characters',
      ],
      ['an invalid email', { email: 'not-an-email' }, 'email must be an email'],
      ['a blank name', { name: '' }, 'name should not be empty'],
      [
        'an unknown field',
        { isAdmin: true },
        'property isAdmin should not exist',
      ],
    ])('rejects %s with 400', async (_, overrides, message) => {
      const { body } = await register({
        ...defaultUser,
        passwordConfirm: defaultUser.password,
        ...overrides,
      }).expect(400);

      expect(body.message).toContain(message);
    });

    it.each([
      ['a wrong password', defaultUser.email, 'wrong-password'],
      ['an unknown email', 'nobody@example.com', defaultUser.password],
      ['a missing password', defaultUser.email, undefined],
    ])('rejects login with %s with 401', async (_, email, password) => {
      await registerAndLogin(testApp);

      await login(email, password).expect(401);
    });
  });

  describe('protected routes', () => {
    it('rejects a request without a token', async () => {
      await account().expect(401);
    });

    it('rejects a malformed token', async () => {
      await account('not-a-jwt').expect(401);
    });

    it('rejects a token signed with another secret', async () => {
      const { access_token } = await registerAndLogin(testApp);
      const [header, payload] = access_token.split('.');

      await account(`${header}.${payload}.forged-signature`).expect(401);
    });

    // Signs with the app's secret but without its default expiry, so a test
    // can set `exp` itself.
    const sign = (payload: object) =>
      new JwtService({ secret: process.env.JWT_SECRET }).signAsync(payload);

    it('rejects an expired token', async () => {
      const { user } = await registerAndLogin(testApp);
      const now = Math.floor(Date.now() / 1000);

      // The same token that hasn't expired works, so the expiry causes the 401.
      await account(await sign({ sub: user.id, exp: now + 60 })).expect(200);
      await account(
        await sign({ sub: user.id, iat: now - 120, exp: now - 60 }),
      ).expect(401);
    });

    it('rejects an unsigned token (alg: none)', async () => {
      const { access_token } = await registerAndLogin(testApp);
      const payload = access_token.split('.')[1];
      const header = Buffer.from(
        JSON.stringify({ alg: 'none', typ: 'JWT' }),
      ).toString('base64url');

      await account(`${header}.${payload}.`).expect(401);
    });

    it.each(['Token', 'Basic', 'bearer:'])(
      'rejects a valid token sent with the scheme %j',
      async (scheme) => {
        const { access_token } = await registerAndLogin(testApp);

        await testApp
          .http()
          .get('/api/user/account')
          .set('Authorization', `${scheme} ${access_token}`)
          .expect(401);
      },
    );

    it('rejects a valid token sent without a scheme', async () => {
      const { access_token } = await registerAndLogin(testApp);

      await testApp
        .http()
        .get('/api/user/account')
        .set('Authorization', access_token)
        .expect(401);
    });

    it('rejects a valid token once its user no longer exists', async () => {
      const { access_token } = await registerAndLogin(testApp);
      await testApp.reset();

      await account(access_token).expect(401);
    });

    it('never returns the password hash or reset token', async () => {
      const { access_token } = await registerAndLogin(testApp);
      await requestResetToken();

      const { body } = await account(access_token).expect(200);
      expect(Object.keys(body).sort()).toEqual(['email', 'id', 'name']);
    });
  });

  describe('password reset', () => {
    it('resets the password through the emailed link and logs the user in', async () => {
      await registerAndLogin(testApp);
      const token = await requestResetToken();
      expect(testApp.mails).toHaveLength(1);
      expect(testApp.mails[0].to).toBe(defaultUser.email);

      await testApp.http().get(`/api/auth/reset/${token}`).expect(200);
      const { body } = await testApp
        .http()
        .post(`/api/auth/reset/${token}`)
        .send({ password: 'newpass123', passwordConfirm: 'newpass123' })
        .expect(200);

      expect(body.user.email).toBe(defaultUser.email);
      await account(body.access_token).expect(200);
      await login(defaultUser.email, defaultUser.password).expect(401);
      await login(defaultUser.email, 'newpass123').expect(200);
    });

    it('gives the same response for an unknown email and sends nothing', async () => {
      const { body } = await testApp
        .http()
        .post('/api/auth/forgot')
        .send({ email: 'nobody@example.com' })
        .expect(200);

      expect(body).toEqual({ message: forgotMessage });
      expect(testApp.mails).toHaveLength(0);
    });

    it('rejects an invalid email and sends nothing', async () => {
      const { body } = await testApp
        .http()
        .post('/api/auth/forgot')
        .send({ email: 'not-an-email' })
        .expect(400);

      expect(body.message).toContain('email must be an email');
      expect(testApp.mails).toHaveLength(0);
    });

    it('rejects a new password that is too short and keeps the link', async () => {
      await registerAndLogin(testApp);
      const token = await requestResetToken();

      const { body } = await testApp
        .http()
        .post(`/api/auth/reset/${token}`)
        .send({ password: 'short', passwordConfirm: 'short' })
        .expect(400);

      expect(body.message).toContain(
        'password must be longer than or equal to 8 characters',
      );
      await login(defaultUser.email, defaultUser.password).expect(200);
      await testApp.http().get(`/api/auth/reset/${token}`).expect(200);
    });

    it('does not store the token itself', async () => {
      await registerAndLogin(testApp);
      const token = await requestResetToken();

      const user = await testApp.prisma.user.findUniqueOrThrow({
        where: { email: defaultUser.email },
      });
      expect(user.resetPasswordToken).toMatch(/^[0-9a-f]{64}$/);
      expect(user.resetPasswordToken).not.toBe(token);
    });

    it('accepts each link only once', async () => {
      await registerAndLogin(testApp);
      const token = await requestResetToken();
      const reset = () =>
        testApp
          .http()
          .post(`/api/auth/reset/${token}`)
          .send({ password: 'newpass123', passwordConfirm: 'newpass123' });

      await reset().expect(200);
      await reset().expect(400);
      await testApp.http().get(`/api/auth/reset/${token}`).expect(400);
    });

    // Backlog #19: the token is checked and the password set in separate
    // queries, with a bcrypt hash in between, so both requests pass the check.
    it.fails(
      'accepts a link only once when it is used twice at the same moment',
      async () => {
        await registerAndLogin(testApp);
        const token = await requestResetToken();
        const reset = (password: string) =>
          testApp
            .http()
            .post(`/api/auth/reset/${token}`)
            .send({ password, passwordConfirm: password });

        const responses = await Promise.all([
          reset('first-pass1'),
          reset('second-pass2'),
        ]);

        expect(responses.map((res) => res.status).sort()).toEqual([200, 400]);
      },
    );

    it('logs out every session when the password is reset', async () => {
      const { access_token: before } = await registerAndLogin(testApp);
      const {
        body: { access_token: otherDevice },
      } = await login(defaultUser.email, defaultUser.password).expect(200);
      const token = await requestResetToken();

      const { body } = await testApp
        .http()
        .post(`/api/auth/reset/${token}`)
        .send({ password: 'newpass123', passwordConfirm: 'newpass123' })
        .expect(200);

      await account(before).expect(401);
      await account(otherDevice).expect(401);
      // The token the reset returns, and later logins, work.
      await account(body.access_token).expect(200);
      const { body: relogin } = await login(
        defaultUser.email,
        'newpass123',
      ).expect(200);
      await account(relogin.access_token).expect(200);
    });

    it('keeps sessions when a reset is requested but not used', async () => {
      const { access_token } = await registerAndLogin(testApp);
      await requestResetToken();

      await account(access_token).expect(200);
    });

    it('rejects an expired link', async () => {
      await registerAndLogin(testApp);
      const token = await requestResetToken();
      await testApp.prisma.user.update({
        where: { email: defaultUser.email },
        data: { resetPasswordExpires: new Date(Date.now() - 1000) },
      });

      const { body } = await testApp
        .http()
        .get(`/api/auth/reset/${token}`)
        .expect(400);
      expect(body.message).toBe(
        'Password reset link is invalid or has expired',
      );
      await testApp
        .http()
        .post(`/api/auth/reset/${token}`)
        .send({ password: 'newpass123', passwordConfirm: 'newpass123' })
        .expect(400);
      await login(defaultUser.email, defaultUser.password).expect(200);
    });

    it('rejects an unknown token', async () => {
      await testApp
        .http()
        .get(`/api/auth/reset/${'0'.repeat(64)}`)
        .expect(400);
    });

    it('only accepts the newest link after several requests', async () => {
      await registerAndLogin(testApp);
      const first = await requestResetToken();
      const second = await requestResetToken();

      await testApp.http().get(`/api/auth/reset/${first}`).expect(400);
      await testApp.http().get(`/api/auth/reset/${second}`).expect(200);
    });

    it('keeps the old password when the new one is invalid', async () => {
      await registerAndLogin(testApp);
      const token = await requestResetToken();

      await testApp
        .http()
        .post(`/api/auth/reset/${token}`)
        .send({ password: 'newpass123', passwordConfirm: 'different1' })
        .expect(400);

      await login(defaultUser.email, defaultUser.password).expect(200);
      // A failed attempt doesn't use up the link.
      await testApp.http().get(`/api/auth/reset/${token}`).expect(200);
    });
  });
});
