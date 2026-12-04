import { StoreService } from '../src/store/store.service';
import { auth, createStore, newUser, seedTags } from './utils/fixtures';
import {
  createTestApp,
  defaultUser,
  registerAndLogin,
  TestApp,
} from './utils/test-app';

describe('User (e2e)', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await createTestApp();
  });

  beforeEach(async () => {
    await testApp.reset();
    await seedTags(testApp, ['Wifi']);
  });

  afterAll(async () => {
    await testApp.close();
  });

  describe('hearts', () => {
    let user: Awaited<ReturnType<typeof newUser>>;
    let first: string;
    let second: string;

    beforeEach(async () => {
      user = await newUser(testApp, 'Hearter');
      first = (await createStore(testApp, user.token, { name: 'First' })).id;
      second = (await createStore(testApp, user.token, { name: 'Second' })).id;
    });

    const toggle = (storeId: string, token = user.token) =>
      testApp.http().post(`/api/stores/${storeId}/heart`).set(auth(token));
    const hearted = (token = user.token) =>
      testApp.http().get('/api/user/hearts').set(auth(token)).expect(200);

    it('hearts a store, then unhearts it on the next toggle', async () => {
      await toggle(first)
        .expect(200)
        .expect({ hearted: true, hearts: [first] });

      const added = await toggle(second).expect(200);
      expect(added.body.hearted).toBe(true);
      expect(added.body.hearts.sort()).toEqual([first, second].sort());

      await toggle(first)
        .expect(200)
        .expect({ hearted: false, hearts: [second] });
    });

    it('lists hearted stores, newest store first', async () => {
      await toggle(first).expect(200);
      await toggle(second).expect(200);

      const { body } = await hearted();
      expect(body.map((store) => store.name)).toEqual(['Second', 'First']);
      expect(body[0].tags.map((tag) => tag.name)).toEqual(['Wifi']);
    });

    it('keeps hearts separate per user', async () => {
      const other = await newUser(testApp, 'Other');
      await toggle(first).expect(200);

      await toggle(first, other.token)
        .expect(200)
        .expect({
          hearted: true,
          hearts: [first],
        });
      const { body } = await hearted();
      expect(body.map((store) => store.id)).toEqual([first]);
    });

    it('includes hearts in the login response', async () => {
      await toggle(first).expect(200);

      const { body } = await testApp
        .http()
        .post('/api/auth/login')
        .send({ email: user.email, password: 'secret123' })
        .expect(200);
      expect(body.user.hearts).toEqual([first]);
    });

    it('returns 404 for an unknown store and 400 for a bad id', async () => {
      await toggle('00000000-0000-4000-8000-000000000000').expect(404);
      await toggle('abc').expect(400);
      await hearted().expect([]);
    });

    // Backlog #20: the store is deleted between ensureExists() and the insert,
    // which then breaks the foreign key and fails with 500.
    it.fails(
      'returns 404 when the store is deleted while it is hearted',
      async () => {
        const storeService = testApp.app.get(StoreService);
        const ensureExists = storeService.ensureExists.bind(storeService);
        const spy = vi
          .spyOn(storeService, 'ensureExists')
          .mockImplementation(async (id: string) => {
            await ensureExists(id);
            await testApp.prisma.store.delete({ where: { id } });
          });
        try {
          await toggle(first).expect(404);
        } finally {
          spy.mockRestore();
        }
        await hearted().expect([]);
      },
    );

    it('requires login', async () => {
      await testApp.http().post(`/api/stores/${first}/heart`).expect(401);
      await testApp.http().get('/api/user/hearts').expect(401);
    });
  });

  describe('PATCH /api/user/account', () => {
    let token: string;

    beforeEach(async () => {
      token = (await registerAndLogin(testApp)).access_token;
    });

    const update = (body: object) =>
      testApp.http().patch('/api/user/account').set(auth(token)).send(body);

    it('changes the name', async () => {
      const { body } = await update({ name: 'Janet' }).expect(200);

      expect(body).toMatchObject({ name: 'Janet', email: defaultUser.email });
      await testApp
        .http()
        .get('/api/user/account')
        .set(auth(token))
        .expect(200)
        .expect((res) => expect(res.body.name).toBe('Janet'));
    });

    it('changes the email, which is then used to log in', async () => {
      await update({ email: 'janet@example.com' }).expect(200);

      await testApp
        .http()
        .post('/api/auth/login')
        .send({ email: 'janet@example.com', password: defaultUser.password })
        .expect(200);
      await testApp
        .http()
        .post('/api/auth/login')
        .send({ email: defaultUser.email, password: defaultUser.password })
        .expect(401);
    });

    it('saves a new email in lowercase', async () => {
      const { body } = await update({ email: 'Janet@Example.COM' }).expect(200);

      expect(body.email).toBe('janet@example.com');
    });

    it('rejects an email another user has, in any case, with 409', async () => {
      const other = await newUser(testApp);

      await update({ email: other.email.toUpperCase() }).expect(409);
    });

    it('rejects an email another user has with 409', async () => {
      const other = await newUser(testApp);

      const { body } = await update({ email: other.email }).expect(409);
      expect(body.message).toBe('That email is already in use');
    });

    it('keeps the account unchanged for an empty update', async () => {
      await update({})
        .expect(200)
        .expect((res) =>
          expect(res.body).toMatchObject({
            name: defaultUser.name,
            email: defaultUser.email,
          }),
        );
    });

    it.each([
      ['an invalid email', { email: 'nope' }, 'email must be an email'],
      ['an empty name', { name: '' }, 'name should not be empty'],
      [
        'a password',
        { password: 'newpass123' },
        'property password should not exist',
      ],
      [
        'a valid name with an invalid email',
        { name: 'Janet', email: 'nope' },
        'email must be an email',
      ],
    ])('rejects %s and changes nothing', async (_, fields, message) => {
      const { body } = await update(fields).expect(400);

      expect(body.message).toContain(message);
      await testApp
        .http()
        .get('/api/user/account')
        .set(auth(token))
        .expect(200)
        .expect((res) =>
          expect(res.body).toMatchObject({
            name: defaultUser.name,
            email: defaultUser.email,
          }),
        );
      // The password is unchanged too.
      await testApp
        .http()
        .post('/api/auth/login')
        .send({ email: defaultUser.email, password: defaultUser.password })
        .expect(200);
    });

    it('requires login', async () => {
      await testApp
        .http()
        .patch('/api/user/account')
        .send({ name: 'X' })
        .expect(401);
    });
  });
});
