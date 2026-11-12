import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/configure-app';
import { MailMessage, MailService } from '../../src/mail/mail.service';

export interface TestApp {
  app: INestApplication;
  /** Starts a supertest request against the app. */
  http: () => ReturnType<typeof request>;
  dataSource: DataSource;
  /** Emails the app has sent, oldest first. */
  mails: MailMessage[];
  /** Empties every table and the captured emails. */
  reset: () => Promise<void>;
  close: () => Promise<void>;
}

/** Boots the real AppModule against the e2e database, with mail captured. */
export async function createTestApp(): Promise<TestApp> {
  const mails: MailMessage[] = [];
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailService)
    .useValue({
      send: async (message: MailMessage) => {
        mails.push(message);
      },
    })
    .compile();

  const app = configureApp(moduleRef.createNestApplication());
  await app.init();
  const dataSource = app.get(DataSource);

  return {
    app,
    http: () => request(app.getHttpServer()),
    dataSource,
    mails,
    reset: async () => {
      const tables = dataSource.entityMetadatas
        .map((metadata) => `"${metadata.tableName}"`)
        .join(', ');
      await dataSource.query(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`);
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
    .post('/auth/register')
    .send({ ...user, passwordConfirm: user.password })
    .expect(201);
  const { body } = await testApp
    .http()
    .post('/auth/login')
    .send({ email: user.email, password: user.password })
    .expect(200);
  return body as {
    access_token: string;
    user: { id: string; email: string; name: string; hearts: string[] };
  };
}
