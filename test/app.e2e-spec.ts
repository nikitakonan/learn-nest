import { createTestApp, TestApp } from './utils/test-app';

describe('AppController (e2e)', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await createTestApp();
  });

  afterAll(async () => {
    await testApp.close();
  });

  it('GET /health reports ok with a reachable database', () => {
    return testApp.http().get('/health').expect(200).expect({ status: 'ok' });
  });

  it('no longer serves the old greeting at /', () => {
    return testApp.http().get('/').expect(404);
  });

  it('serves the API under /api only', async () => {
    await testApp.http().get('/api/stores').expect(200);
    await testApp.http().get('/stores').expect(404);
    await testApp.http().get('/api/health').expect(404);
  });
});
