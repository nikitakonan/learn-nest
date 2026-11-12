import { createStore, newUser, postReview, seedTags } from './utils/fixtures';
import { createTestApp, TestApp } from './utils/test-app';

describe('Reviews (e2e)', () => {
  let testApp: TestApp;
  let reviewer: Awaited<ReturnType<typeof newUser>>;
  let storeId: string;

  beforeAll(async () => {
    testApp = await createTestApp();
  });

  beforeEach(async () => {
    await testApp.reset();
    await seedTags(testApp, ['Wifi']);
    const owner = await newUser(testApp, 'Owner');
    reviewer = await newUser(testApp, 'Reviewer');
    storeId = (await createStore(testApp, owner.token)).id;
  });

  afterAll(async () => {
    await testApp.close();
  });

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

    const store = await testApp.http().get(`/stores/${storeId}`).expect(200);
    expect(store.body.reviews).toHaveLength(1);
  });

  it.each([1, 5])('accepts a rating of %i', async (rating) => {
    await postReview(testApp, reviewer.token, storeId, { rating }).expect(201);
  });

  it.each([
    ['a rating of 0', { rating: 0 }],
    ['a rating of 6', { rating: 6 }],
    ['a fractional rating', { rating: 4.5 }],
    ['a rating sent as text', { rating: '5' }],
    ['no rating', { rating: undefined }],
    ['empty text', { text: '' }],
  ])('rejects %s', async (_, review) => {
    await postReview(testApp, reviewer.token, storeId, review).expect(400);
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
