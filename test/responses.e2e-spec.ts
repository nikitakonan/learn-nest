import type { Response, Test } from 'supertest';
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

/** Fields of a user that no response may contain. */
const secretFields = ['password', 'resetPasswordToken', 'resetPasswordExpires'];

/** Paths in `value` (e.g. `body[0].author.password`) whose key is in `keys`. */
const findFields = (
  value: unknown,
  keys: string[],
  path = 'body',
): string[] => {
  if (Array.isArray(value)) {
    return value.flatMap((item, i) => findFields(item, keys, `${path}[${i}]`));
  }
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, child]) => [
      ...(keys.includes(key) ? [`${path}.${key}`] : []),
      ...findFields(child, keys, `${path}.${key}`),
    ]);
  }
  return [];
};
const findSecretFields = (value: unknown) => findFields(value, secretFields);

/** Checks the error body that `ErrorResponseDto` documents. */
const expectErrorBody = (res: Response) => {
  const { statusCode, message, error, ...rest } = res.body;
  expect(rest).toEqual({});
  expect(statusCode).toBe(res.status);
  expect(
    typeof message === 'string' ||
      (Array.isArray(message) &&
        message.length > 0 &&
        message.every((item) => typeof item === 'string')),
  ).toBe(true);
  if (error !== undefined) {
    expect(typeof error).toBe('string');
  }
};

describe('Response format (e2e)', () => {
  let testApp: TestApp;
  let author: Awaited<ReturnType<typeof newUser>>;
  let otherUser: Awaited<ReturnType<typeof newUser>>;
  let storeId: string;

  beforeAll(async () => {
    testApp = await createTestApp();
  });

  beforeEach(async () => {
    await testApp.reset();
    await seedTags(testApp, ['Wifi']);
    author = await newUser(testApp, 'Author');
    otherUser = await newUser(testApp, 'Other');
    storeId = (await createStore(testApp, author.token)).id;
  });

  afterAll(async () => {
    await testApp.close();
  });

  describe('error bodies', () => {
    const errors: [string, number, () => Test][] = [
      [
        'a failed validation',
        400,
        () => testApp.http().post('/auth/register').send({}),
      ],
      ['an invalid UUID', 400, () => testApp.http().get('/stores/abc')],
      [
        'a page past the last one',
        400,
        () => testApp.http().get('/stores?page=5'),
      ],
      ['a missing token', 401, () => testApp.http().get('/user/account')],
      [
        'a wrong password',
        401,
        () =>
          testApp
            .http()
            .post('/auth/login')
            .send({ email: author.email, password: 'wrong-password' }),
      ],
      [
        "another user's store",
        403,
        () =>
          testApp
            .http()
            .delete(`/stores/${storeId}`)
            .set(auth(otherUser.token)),
      ],
      [
        'an unknown store',
        404,
        () => testApp.http().get(`/stores/${missingId}`),
      ],
      ['an unknown route', 404, () => testApp.http().get('/no-such-route')],
      [
        'a photo over 5 MB',
        413,
        () =>
          postStore(
            testApp,
            author.token,
            {},
            {
              buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
              filename: 'photo.png',
            },
          ),
      ],
      [
        'an email that is already registered',
        409,
        () =>
          testApp.http().post('/auth/register').send({
            name: 'Again',
            email: author.email,
            password: 'secret123',
            passwordConfirm: 'secret123',
          }),
      ],
    ];

    it.each(errors)(
      '%s returns %i with { statusCode, message, error? }',
      async (_, status, send) => {
        const res = await send().expect(status);

        expectErrorBody(res);
      },
    );
  });

  describe('secret user fields', () => {
    let reviewId: string;

    beforeEach(async () => {
      for (const rating of [4, 5]) {
        const { body } = await postReview(testApp, otherUser.token, storeId, {
          rating,
        }).expect(201);
        reviewId = body.id;
      }
      await testApp
        .http()
        .post(`/stores/${storeId}/heart`)
        .set(auth(otherUser.token))
        .expect(200);
      // Gives both users a reset token, so the reset fields have values.
      for (const { email } of [author, otherUser]) {
        await testApp.http().post('/auth/forgot').send({ email }).expect(200);
      }
    });

    it.each([
      ['/stores', null],
      ['/stores/:id', null],
      ['/stores/slug/coffee-corner', null],
      ['/stores/search?q=coffee', null],
      [
        `/stores/near?lat=${places.hamilton.lat}&lng=${places.hamilton.lng}`,
        null,
      ],
      ['/stores/top', null],
      ['/tags', null],
      ['/tags/Wifi', null],
      ['/user/account', 'otherUser'],
      ['/user/hearts', 'otherUser'],
    ] as const)('GET %s returns none', async (path, as) => {
      const { body } = await testApp
        .http()
        .get(path.replace(':id', storeId))
        .set(auth(as ? otherUser.token : null))
        .expect(200);

      // Guards against a vacuous pass on an empty response.
      expect(JSON.stringify(body)).toMatch(/Coffee Corner|Other/);
      expect(findSecretFields(body)).toEqual([]);
    });

    it.each<[string, () => Test]>([
      ['POST /stores', () => postStore(testApp, author.token, { name: 'New' })],
      [
        'PATCH /stores/:id',
        () =>
          testApp
            .http()
            .patch(`/stores/${storeId}`)
            .set(auth(author.token))
            .send({ name: 'Renamed' }),
      ],
      [
        'POST /stores/:id/reviews',
        () => postReview(testApp, otherUser.token, storeId),
      ],
      [
        'PATCH /stores/:id/reviews/:reviewId',
        () =>
          testApp
            .http()
            .patch(`/stores/${storeId}/reviews/${reviewId}`)
            .set(auth(otherUser.token))
            .send({ rating: 3 }),
      ],
      [
        'PATCH /user/account',
        () =>
          testApp
            .http()
            .patch('/user/account')
            .set(auth(otherUser.token))
            .send({ name: 'Renamed' }),
      ],
      [
        'POST /auth/login',
        () =>
          testApp
            .http()
            .post('/auth/login')
            .send({ email: otherUser.email, password: 'secret123' }),
      ],
    ])('%s returns none', async (_, send) => {
      const { body } = await send().expect((res) => {
        expect(res.status).toBeLessThan(300);
      });

      expect(findSecretFields(body)).toEqual([]);
    });

    // Every route that returns a store's or review's author. /stores/search and
    // /stores/near don't load authors.
    it.each<[string, () => Test]>([
      ['GET /stores', () => testApp.http().get('/stores')],
      ['GET /stores/:id', () => testApp.http().get(`/stores/${storeId}`)],
      [
        'GET /stores/slug/:slug',
        () => testApp.http().get('/stores/slug/coffee-corner'),
      ],
      ['GET /stores/top', () => testApp.http().get('/stores/top')],
      ['GET /tags', () => testApp.http().get('/tags')],
      ['GET /tags/:tag', () => testApp.http().get('/tags/Wifi')],
      [
        'GET /user/hearts',
        () => testApp.http().get('/user/hearts').set(auth(otherUser.token)),
      ],
      ['POST /stores', () => postStore(testApp, author.token, { name: 'New' })],
      [
        'PATCH /stores/:id',
        () =>
          testApp
            .http()
            .patch(`/stores/${storeId}`)
            .set(auth(author.token))
            .send({ name: 'Renamed' }),
      ],
      [
        'POST /stores/:id/reviews',
        () => postReview(testApp, otherUser.token, storeId),
      ],
      [
        'PATCH /stores/:id/reviews/:reviewId',
        () =>
          testApp
            .http()
            .patch(`/stores/${storeId}/reviews/${reviewId}`)
            .set(auth(otherUser.token))
            .send({ rating: 3 }),
      ],
    ])("%s hides the authors' emails", async (_, send) => {
      const { body } = await send().expect((res) => {
        expect(res.status).toBeLessThan(300);
      });

      expect(JSON.stringify(body)).toMatch(/"author"/);
      expect(findFields(body, ['email'])).toEqual([]);
    });

    it.each([
      [
        'GET /user/account',
        () => testApp.http().get('/user/account').set(auth(otherUser.token)),
      ],
      [
        'POST /auth/login',
        () =>
          testApp
            .http()
            .post('/auth/login')
            .send({ email: otherUser.email, password: 'secret123' }),
      ],
    ])("%s still returns the user's own email", async (_, send) => {
      const { body } = await send().expect(200);

      expect(body.email ?? body.user.email).toBe(otherUser.email);
    });
  });
});
