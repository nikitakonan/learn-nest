import type { Test } from 'supertest';
import {
  auth,
  createStore,
  newUser,
  places,
  postReview,
  postStore,
  seedTags,
} from './utils/fixtures';
import { createTestApp, TestApp } from './utils/test-app';

const missingId = '00000000-0000-4000-8000-000000000000';

const roles = ['anonymous', 'otherUser', 'author'] as const;
type Role = (typeof roles)[number];

/**
 * Who may call each protected route. `author` created the store the route acts
 * on; `otherUser` is logged in but didn't. There are no other roles: anyone
 * logged in may create stores, heart them and review them, including their own.
 */
const permissions: [
  route: string,
  anonymous: number,
  otherUser: number,
  author: number,
][] = [
  ['POST /stores', 401, 201, 201],
  ['PATCH /stores/:id', 401, 403, 200],
  ['DELETE /stores/:id', 401, 403, 200],
  ['POST /stores/:id/heart', 401, 200, 200],
  ['POST /stores/:id/reviews', 401, 201, 201],
  ['GET /user/account', 401, 200, 200],
  ['PATCH /user/account', 401, 200, 200],
  ['GET /user/hearts', 401, 200, 200],
];

/**
 * Routes that don't exist yet (backlog #12). `otherUser` wrote the review they
 * act on, so the store's author may not change it. Move these rows into
 * `permissions` with the fix.
 */
const pendingPermissions: typeof permissions = [
  ['PATCH /stores/:id/reviews/:reviewId', 401, 200, 403],
  ['DELETE /stores/:id/reviews/:reviewId', 401, 200, 403],
];

const toCases = (table: typeof permissions) =>
  table.flatMap(([route, ...statuses]) =>
    roles.map((role, i) => [route, role, statuses[i]] as const),
  );
const permissionCases = toCases(permissions);

describe('Access control (e2e)', () => {
  let testApp: TestApp;
  let users: Record<Exclude<Role, 'anonymous'>, { id: string; token: string }>;
  let tokens: Record<Role, string | null>;
  let storeId: string;
  let reviewId: string;

  beforeAll(async () => {
    testApp = await createTestApp();
  });

  beforeEach(async () => {
    await testApp.reset();
    await seedTags(testApp, ['Wifi']);
    users = {
      author: await newUser(testApp, 'Author'),
      otherUser: await newUser(testApp, 'Other'),
    };
    tokens = {
      anonymous: null,
      author: users.author.token,
      otherUser: users.otherUser.token,
    };
    storeId = (await createStore(testApp, users.author.token)).id;
    reviewId = (
      await postReview(testApp, users.otherUser.token, storeId).expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await testApp.close();
  });

  /** Sends a valid request to the route; a null token sends no Authorization header. */
  const send = (route: string, token: string | null, id = storeId): Test => {
    const http = testApp.http();
    switch (route) {
      case 'POST /stores':
        return postStore(testApp, token);
      case 'PATCH /stores/:id':
        return http
          .patch(`/stores/${id}`)
          .set(auth(token))
          .send({ name: 'Renamed' });
      case 'DELETE /stores/:id':
        return http.delete(`/stores/${id}`).set(auth(token));
      case 'POST /stores/:id/heart':
        return http.post(`/stores/${id}/heart`).set(auth(token));
      case 'POST /stores/:id/reviews':
        return postReview(testApp, token, id);
      case 'GET /user/account':
        return http.get('/user/account').set(auth(token));
      case 'PATCH /user/account':
        return http
          .patch('/user/account')
          .set(auth(token))
          .send({ name: 'Renamed' });
      case 'GET /user/hearts':
        return http.get('/user/hearts').set(auth(token));
      case 'PATCH /stores/:id/reviews/:reviewId':
        return http
          .patch(`/stores/${id}/reviews/${reviewId}`)
          .set(auth(token))
          .send({ rating: 1 });
      case 'DELETE /stores/:id/reviews/:reviewId':
        return http
          .delete(`/stores/${id}/reviews/${reviewId}`)
          .set(auth(token));
    }
    throw new Error(`No request for ${route}`);
  };

  /** Everything a rejected request must leave unchanged. */
  const state = async () => {
    const list = await testApp.http().get('/stores').expect(200);
    const store = await testApp.http().get(`/stores/${storeId}`).expect(200);
    const accounts = await Promise.all(
      Object.values(users).map(({ token }) =>
        testApp.http().get('/user/account').set(auth(token)).expect(200),
      ),
    );
    return {
      storeCount: list.body.paging.count,
      store: store.body,
      accounts: accounts.map((res) => res.body),
    };
  };

  describe('protected routes', () => {
    it.each(permissionCases)(
      '%s as %s returns %i',
      async (route, role, status) => {
        const before = await state();

        await send(route, tokens[role]).expect(status);

        if (status >= 400) {
          expect(await state()).toEqual(before);
        }
      },
    );

    // Known gap, backlog #12: these routes return 404 for everyone. Remove
    // `.fails` with the fix.
    it.fails.each(toCases(pendingPermissions))(
      '%s as %s returns %i',
      async (route, role, status) => {
        const before = await state();

        await send(route, tokens[role]).expect(status);

        if (status >= 400) {
          expect(await state()).toEqual(before);
        }
      },
    );

    it.each(
      permissions.map(([route]) => route).filter((r) => r.includes(':id')),
    )(
      '%s asks an anonymous user to log in before looking up the store',
      async (route) => {
        // 401 rather than 404, so the response doesn't reveal which stores exist.
        await send(route, null, missingId).expect(401);
      },
    );
  });

  describe('public routes', () => {
    it.each([
      '/stores',
      '/stores/:id',
      '/stores/slug/coffee-corner',
      '/stores/search?q=coffee',
      `/stores/near?lat=${places.hamilton.lat}&lng=${places.hamilton.lng}`,
      '/stores/top',
      '/tags',
      '/tags/Wifi',
    ])('GET %s needs no login', async (path) => {
      await testApp.http().get(path.replace(':id', storeId)).expect(200);
    });
  });

  describe('fields that clients may not set', () => {
    const notAllowed = (field: string) => `property ${field} should not exist`;
    const values = () => ({
      id: missingId,
      author: users.otherUser.id,
      slug: 'chosen-slug',
      created: '2020-01-01T00:00:00Z',
    });

    it.each(['id', 'author', 'slug', 'created'])(
      'POST /stores rejects %s',
      async (field) => {
        const { body } = await postStore(testApp, users.author.token)
          .field(field, values()[field])
          .expect(400);

        expect(body.message).toContain(notAllowed(field));
        const list = await testApp.http().get('/stores').expect(200);
        expect(list.body.paging.count).toBe(1);
      },
    );

    it.each(['id', 'author', 'slug', 'created'])(
      'PATCH /stores/:id rejects %s and leaves the store unchanged',
      async (field) => {
        const before = await state();

        const { body } = await testApp
          .http()
          .patch(`/stores/${storeId}`)
          .set(auth(users.author.token))
          .send({ [field]: values()[field] })
          .expect(400);

        expect(body.message).toContain(notAllowed(field));
        expect(await state()).toEqual(before);
      },
    );

    it.each(['id', 'author', 'store', 'created'])(
      'POST /stores/:id/reviews rejects %s and saves no review',
      async (field) => {
        const before = await state();

        const { body } = await testApp
          .http()
          .post(`/stores/${storeId}/reviews`)
          .set(auth(users.otherUser.token))
          .send({ text: 'Lovely place', rating: 5, [field]: missingId })
          .expect(400);

        expect(body.message).toContain(notAllowed(field));
        expect(await state()).toEqual(before);
      },
    );

    it.each(['id', 'hearts', 'resetPasswordToken'])(
      'PATCH /user/account rejects %s and leaves the account unchanged',
      async (field) => {
        const before = await state();

        const { body } = await testApp
          .http()
          .patch('/user/account')
          .set(auth(users.author.token))
          .send({ [field]: field === 'hearts' ? [storeId] : missingId })
          .expect(400);

        expect(body.message).toContain(notAllowed(field));
        expect(await state()).toEqual(before);
      },
    );
  });
});
