import { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/configure-app';
import { MailMessage, MailService } from '../../src/mail/mail.service';
import { PrismaService } from '../../src/prisma/prisma.service';

export interface TestApp {
  app: INestApplication;
  /** Starts a supertest request against the app. */
  http: () => ReturnType<typeof request>;
  /** The app's Prisma client, to set up or check data directly. */
  prisma: PrismaService;
  /** Emails the app has sent, oldest first. */
  mails: MailMessage[];
  /** Empties every table and the captured emails. */
  reset: () => Promise<void>;
  close: () => Promise<void>;
}

export interface TestAppOptions {
  /**
   * Enforce the rate limits. Off by default, because every request in a test
   * comes from 127.0.0.1 and suites log in more often than the limits allow.
   */
  rateLimits?: boolean;
}

/** Boots the real AppModule against the e2e database, with mail captured. */
export async function createTestApp({
  rateLimits = false,
}: TestAppOptions = {}): Promise<TestApp> {
  const mails: MailMessage[] = [];
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailService)
    .useValue({
      send: async (message: MailMessage) => {
        mails.push(message);
      },
    });
  if (!rateLimits) {
    builder = builder
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true });
  }
  const moduleRef = await builder.compile();

  const app = configureApp(
    moduleRef.createNestApplication<NestExpressApplication>(),
  );
  // Listen once, on 127.0.0.1 itself. Given the server instead, supertest
  // would listen on a random port of every interface for each request and then
  // connect to 127.0.0.1, where another local process may hold that port
  // (macOS allows both), so the request would reach the wrong server.
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  const url = `http://127.0.0.1:${port}`;
  const prisma = app.get(PrismaService);

  return {
    app,
    http: () => request(url),
    prisma,
    mails,
    reset: async () => {
      // CASCADE also empties the join tables (hearts, store tags).
      await prisma.$executeRaw`TRUNCATE "user", store, tag, review CASCADE`;
      mails.length = 0;
    },
    close: () => app.close(),
  };
}

export const defaultUser = {
  name: 'Jane',
  email: 'jane@example.com',
  password: 'secret123',
};

/** Registers a user through the API and returns a login response. */
export async function registerAndLogin(
  testApp: TestApp,
  user: { name: string; email: string; password: string } = defaultUser,
) {
  await testApp
    .http()
    .post('/api/auth/register')
    .send({ ...user, passwordConfirm: user.password })
    .expect(201);
  const { body } = await testApp
    .http()
    .post('/api/auth/login')
    .send({ email: user.email, password: user.password })
    .expect(200);
  return body as {
    access_token: string;
    user: { id: string; email: string; name: string; hearts: string[] };
  };
}
