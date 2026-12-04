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

  it('sends security headers and no CORS headers', async () => {
    const res = await testApp
      .http()
      .get('/api/stores')
      .set('Origin', 'https://evil.example')
      .expect(200);

    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('serves the Swagger docs outside production', async () => {
    await testApp.http().get('/api/docs').expect(200);
  });
});
