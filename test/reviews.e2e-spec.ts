import {
  auth,
  createStore,
  newUser,
  postReview,
  seedTags,
} from './utils/fixtures';
import { createTestApp, TestApp } from './utils/test-app';
import { Review } from '../src/review/entities/review.entity';
import { Store } from '../src/store/entities/store.entity';
import { StoreService } from '../src/store/store.service';

const missingId = '00000000-0000-4000-8000-000000000000';

describe('Reviews (e2e)', () => {
  let testApp: TestApp;
  let owner: Awaited<ReturnType<typeof newUser>>;
  let reviewer: Awaited<ReturnType<typeof newUser>>;
  let storeId: string;

  beforeAll(async () => {
    testApp = await createTestApp();
  });

  beforeEach(async () => {
    await testApp.reset();
    await seedTags(testApp, ['Wifi']);
    owner = await newUser(testApp, 'Owner');
    reviewer = await newUser(testApp, 'Reviewer');
    storeId = (await createStore(testApp, owner.token)).id;
  });

  afterAll(async () => {
    await testApp.close();
  });

  const storedReviews = async () => {
    const { body } = await testApp.http().get(`/stores/${storeId}`).expect(200);
    return body.reviews as {
      text: string;
      rating: number;
      author: { id: string };
    }[];
  };

  it('saves a review by the logged-in user', async () => {
    const { body } = await postReview(testApp, reviewer.token, storeId, {
      text: 'Great coffee',
      rating: 4,
    }).expect(201);

    expect(body).toMatchObject({
      id: expect.any(String),
      text: 'Great coffee',
      rating: 4,
      author: { id: reviewer.id, name: 'Reviewer' },
    });
    expect(body.author).not.toHaveProperty('password');

    expect(await storedReviews()).toMatchObject([
      { text: 'Great coffee', rating: 4, author: { id: reviewer.id } },
    ]);
  });

  it.each([1, 5])('accepts and stores a rating of %i', async (rating) => {
    await postReview(testApp, reviewer.token, storeId, { rating }).expect(201);

    expect((await storedReviews()).map((review) => review.rating)).toEqual([
      rating,
    ]);
  });

  it.each([
    ['a rating of 0', { rating: 0 }, 'rating must not be less than 1'],
    ['a rating of 6', { rating: 6 }, 'rating must not be greater than 5'],
    [
      'a fractional rating',
      { rating: 4.5 },
      'rating must be an integer number',
    ],
    [
      'a rating sent as text',
      { rating: '5' },
      'rating must be an integer number',
    ],
    ['no rating', { rating: undefined }, 'rating must be an integer number'],
    ['empty text', { text: '' }, 'text should not be empty'],
  ])('rejects %s and saves nothing', async (_, review, message) => {
    const { body } = await postReview(
      testApp,
      reviewer.token,
      storeId,
      review,
    ).expect(400);

    expect(body.message).toContain(message);
    expect(await storedReviews()).toEqual([]);
  });

  // Intended: there's no limit of one review per user and store.
  it('lets a user review the same store more than once', async () => {
    await postReview(testApp, reviewer.token, storeId, {
      text: 'First visit',
    }).expect(201);
    await postReview(testApp, reviewer.token, storeId, {
      text: 'Second visit',
    }).expect(201);

    expect((await storedReviews()).map((review) => review.text)).toEqual([
      'Second visit',
      'First visit',
    ]);
  });

  // Intended: a store's author may review it like anyone else.
  it("lets a store's author review their own store", async () => {
    await postReview(testApp, owner.token, storeId).expect(201);

    expect(await storedReviews()).toMatchObject([{ author: { id: owner.id } }]);
  });

  it('returns 404 for an unknown store', async () => {
    await postReview(testApp, reviewer.token, missingId).expect(404);
  });

  // Backlog #20: the store is deleted between ensureExists() and the insert,
  // which then breaks the foreign key and fails with 500.
  it.fails(
    'returns 404 when the store is deleted while the review is saved',
    async () => {
      const storeService = testApp.app.get(StoreService);
      const ensureExists = storeService.ensureExists.bind(storeService);
      const spy = vi
        .spyOn(storeService, 'ensureExists')
        .mockImplementation(async (id: string) => {
          await ensureExists(id);
          await testApp.dataSource.getRepository(Store).delete(id);
        });
      try {
        await postReview(testApp, reviewer.token, storeId).expect(404);
      } finally {
        spy.mockRestore();
      }
      expect(await testApp.dataSource.getRepository(Review).count()).toBe(0);
    },
  );

  it('returns 400 for a store id that is not a UUID', async () => {
    await postReview(testApp, reviewer.token, 'abc').expect(400);
  });

  it('requires login', async () => {
    await testApp
      .http()
      .post(`/stores/${storeId}/reviews`)
      .send({ text: 'Hi', rating: 5 })
      .expect(401);
  });

  describe('editing and deleting', () => {
    let reviewId: string;

    beforeEach(async () => {
      const { body } = await postReview(testApp, reviewer.token, storeId, {
        text: 'Great coffee',
        rating: 4,
      }).expect(201);
      reviewId = body.id;
    });

    const edit = (token: string | null, body: object, store = storeId) =>
      testApp
        .http()
        .patch(`/stores/${store}/reviews/${reviewId}`)
        .set(auth(token))
        .send(body);
    const remove = (token: string | null, store = storeId) =>
      testApp
        .http()
        .delete(`/stores/${store}/reviews/${reviewId}`)
        .set(auth(token));
    const expectUnchanged = async () => {
      expect(await storedReviews()).toMatchObject([
        { text: 'Great coffee', rating: 4, author: { id: reviewer.id } },
      ]);
    };

    it('lets the author edit the text and rating', async () => {
      const { body } = await edit(reviewer.token, {
        text: 'Even better',
        rating: 5,
      }).expect(200);

      expect(body).toMatchObject({
        id: reviewId,
        text: 'Even better',
        rating: 5,
        author: { id: reviewer.id },
      });
      expect(await storedReviews()).toMatchObject([
        { text: 'Even better', rating: 5 },
      ]);
    });

    it('keeps the fields an edit leaves out', async () => {
      await edit(reviewer.token, { rating: 2 }).expect(200);

      expect(await storedReviews()).toMatchObject([
        { text: 'Great coffee', rating: 2 },
      ]);
    });

    it.each([
      ['a rating of 6', { rating: 6 }, 'rating must not be greater than 5'],
      ['empty text', { text: '' }, 'text should not be empty'],
      ['an author', { author: missingId }, 'property author should not exist'],
      ['a store', { store: missingId }, 'property store should not exist'],
    ])(
      'rejects an edit with %s and keeps the review',
      async (_, body, message) => {
        const res = await edit(reviewer.token, body).expect(400);

        expect(res.body.message).toContain(message);
        await expectUnchanged();
      },
    );

    it('lets the author delete the review', async () => {
      await remove(reviewer.token).expect(200);

      expect(await storedReviews()).toEqual([]);
    });

    it("forbids anyone else, including the store's author, to edit or delete it", async () => {
      const other = await newUser(testApp, 'Other');

      for (const token of [owner.token, other.token]) {
        await edit(token, { rating: 1 }).expect(403);
        await remove(token).expect(403);
      }

      await expectUnchanged();
    });

    it('requires login to edit or delete', async () => {
      await edit(null, { rating: 1 }).expect(401);
      await remove(null).expect(401);

      await expectUnchanged();
    });

    it('returns 404 for the review under another store, or an unknown review', async () => {
      const otherStore = await createStore(testApp, owner.token, {
        name: 'Other Store',
      });

      await edit(reviewer.token, { rating: 1 }, otherStore.id).expect(404);
      await remove(reviewer.token, otherStore.id).expect(404);
      await testApp
        .http()
        .patch(`/stores/${storeId}/reviews/${missingId}`)
        .set(auth(reviewer.token))
        .send({ rating: 1 })
        .expect(404);
      await expectUnchanged();
      // The same requests succeed under the right store.
      await edit(reviewer.token, { rating: 1 }).expect(200);
    });

    it('updates the /stores/top average after an edit and a delete', async () => {
      const average = async () => {
        const { body } = await testApp.http().get('/stores/top').expect(200);
        return body.map((store) => store.averageRating);
      };
      await postReview(testApp, reviewer.token, storeId, {
        rating: 2,
      }).expect(201);
      await postReview(testApp, reviewer.token, storeId, {
        rating: 3,
      }).expect(201);
      expect(await average()).toEqual([3]);

      await edit(reviewer.token, { rating: 1 }).expect(200);
      expect(await average()).toEqual([2]);

      await remove(reviewer.token).expect(200);
      expect(await average()).toEqual([2.5]);
    });
  });
});
