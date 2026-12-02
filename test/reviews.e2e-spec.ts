import { createStore, newUser, postReview, seedTags } from './utils/fixtures';
import { createTestApp, TestApp } from './utils/test-app';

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
    await postReview(
      testApp,
      reviewer.token,
      '00000000-0000-4000-8000-000000000000',
    ).expect(404);
  });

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
});
