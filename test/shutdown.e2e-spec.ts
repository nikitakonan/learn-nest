import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createTestApp, defaultUser, TestApp } from './utils/test-app';

describe('Shutdown (e2e)', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await createTestApp();
    await testApp.reset();
    await testApp
      .http()
      .post('/api/auth/register')
      .send({ ...defaultUser, passwordConfirm: defaultUser.password })
      .expect(201);
  });

  afterAll(async () => {
    // Already closed by the test; close() is safe to call again.
    await testApp.close();
  });

  it('finishes a request in progress before closing the database', async () => {
    // Prisma reconnects on the next query after $disconnect(), so a request
    // that queries after it would leave a pool open and keep the process
    // alive. The database must close only after the last request.
    const events: string[] = [];
    const disconnect = testApp.prisma.$disconnect.bind(testApp.prisma);
    vi.spyOn(testApp.prisma, '$disconnect').mockImplementation(async () => {
      events.push('database closed');
      return disconnect();
    });
    const { port } = testApp.app.getHttpServer().address() as AddressInfo;
    const body = JSON.stringify({
      email: defaultUser.email,
      password: defaultUser.password,
    });
    // Start a login and send only half its body, so the request is still in
    // progress when the app starts shutting down.
    const req = http.request({
      host: '127.0.0.1',
      port,
      method: 'POST',
      path: '/api/auth/login',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      },
    });
    const response = new Promise<number>((resolve, reject) => {
      req.on('response', (res) => {
        res.resume();
        res.on('end', () => {
          events.push('response sent');
          resolve(res.statusCode);
        });
      });
      req.on('error', reject);
    });
    req.write(body.slice(0, 10));
    await new Promise((resolve) => setTimeout(resolve, 50));

    const closed = testApp.close();
    await new Promise((resolve) => setTimeout(resolve, 50));
    // The login needs the database, which must still be connected.
    req.end(body.slice(10));

    expect(await response).toBe(200);
    await closed;
    expect(events).toEqual(['response sent', 'database closed']);
  });
});
