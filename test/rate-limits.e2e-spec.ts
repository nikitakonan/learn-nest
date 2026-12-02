import type { Test } from 'supertest';
import { RATE_LIMITS } from '../src/common/rate-limits';
import { createTestApp, TestApp } from './utils/test-app';

describe('Rate limits (e2e)', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await createTestApp({ rateLimits: true });
  });

  beforeEach(async () => {
    await testApp.reset();
  });

  afterAll(async () => {
    await testApp.close();
  });

  // The app trusts one proxy, so X-Forwarded-For sets the client IP. Each
  // call gets a fresh IP, so tests don't share counters.
  let lastIp = 0;
  const newClientIp = () =>
    `10.0.${Math.floor(++lastIp / 256)}.${lastIp % 256}`;

  type Send = (ip: string) => Test;
  const as = (ip: string, req: Test) => req.set('X-Forwarded-For', ip);

  const login: Send = (ip) =>
    as(
      ip,
      testApp
        .http()
        .post('/api/auth/login')
        .send({ email: 'nobody@example.com', password: 'wrong-password' }),
    );
  const forgot: Send = (ip) =>
    as(
      ip,
      testApp
        .http()
        .post('/api/auth/forgot')
        .send({ email: 'nobody@example.com' }),
    );

  /** Sends `count` requests one after another and returns their statuses. */
  const sendTimes = async (count: number, send: () => Test) => {
    const statuses: number[] = [];
    for (let i = 0; i < count; i++) {
      statuses.push((await send()).status);
    }
    return statuses;
  };

  const routes: [string, number, number, Send][] = [
    ['POST /api/auth/login', RATE_LIMITS.login.limit, 401, login],
    [
      'POST /api/auth/register',
      RATE_LIMITS.register.limit,
      400,
      (ip) => as(ip, testApp.http().post('/api/auth/register').send({})),
    ],
    ['POST /api/auth/forgot', RATE_LIMITS.forgot.limit, 200, forgot],
    [
      'GET /api/auth/reset/:token',
      RATE_LIMITS.reset.limit,
      400,
      (ip) => as(ip, testApp.http().get('/api/auth/reset/not-a-token')),
    ],
    [
      'POST /api/auth/reset/:token',
      RATE_LIMITS.reset.limit,
      400,
      (ip) =>
        as(
          ip,
          testApp
            .http()
            .post('/api/auth/reset/not-a-token')
            .send({ password: 'secret123', passwordConfirm: 'secret123' }),
        ),
    ],
    [
      'GET /api/tags (default limit)',
      RATE_LIMITS.default.limit,
      200,
      (ip) => as(ip, testApp.http().get('/api/tags')),
    ],
  ];

  it.each(routes)(
    '%s allows %i requests per client, then returns 429',
    async (_, limit, status, send) => {
      const ip = newClientIp();

      const statuses = await sendTimes(limit, () => send(ip));
      expect(statuses).toEqual(Array(limit).fill(status));

      const res = await send(ip).expect(429);
      expect(res.body).toEqual({
        statusCode: 429,
        message: 'Too many requests, try again later',
      });
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    },
  );

  it('blocks a client that guesses passwords for 15 minutes', async () => {
    const ip = newClientIp();
    await sendTimes(RATE_LIMITS.login.limit, () => login(ip));

    const res = await login(ip).expect(429);

    // In seconds, rounded up.
    expect(Number(res.headers['retry-after'])).toBe(
      RATE_LIMITS.login.blockDuration / 1000,
    );
  });

  it('counts each client IP separately', async () => {
    const blocked = newClientIp();
    await sendTimes(RATE_LIMITS.login.limit, () => login(blocked));
    await login(blocked).expect(429);

    await login(newClientIp()).expect(401);
  });

  it('counts each route separately', async () => {
    const ip = newClientIp();
    await sendTimes(RATE_LIMITS.login.limit, () => login(ip));
    await login(ip).expect(429);

    await forgot(ip).expect(200);
  });

  it('never limits GET /health', async () => {
    const ip = newClientIp();

    const statuses = await sendTimes(RATE_LIMITS.default.limit + 1, () =>
      as(ip, testApp.http().get('/health')),
    );

    expect(statuses).toEqual(Array(RATE_LIMITS.default.limit + 1).fill(200));
  });
});
