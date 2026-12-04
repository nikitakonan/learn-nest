import { Controller, Get } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from './configure-app';

@Controller('ping')
class PingController {
  @Get()
  ping() {
    return { ok: true };
  }
}

/** Boots a small app through configureApp() with the given config. */
async function appWith(env: Record<string, unknown>) {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        ignoreEnvFile: true,
        ignoreEnvVars: true,
        load: [() => env],
      }),
    ],
    controllers: [PingController],
  }).compile();
  const app = configureApp(
    moduleRef.createNestApplication<NestExpressApplication>({ logger: false }),
  );
  await app.init();
  return app;
}

describe('configureApp', () => {
  let app: NestExpressApplication;

  afterEach(async () => {
    await app?.close();
  });

  it('sets security headers', async () => {
    app = await appWith({});

    const res = await request(app.getHttpServer()).get('/api/ping').expect(200);

    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['content-security-policy']).toContain(
      "default-src 'self'",
    );
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['cross-origin-resource-policy']).toBe('same-site');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  describe('CORS', () => {
    it('allows no other origin by default', async () => {
      app = await appWith({});

      const res = await request(app.getHttpServer())
        .get('/api/ping')
        .set('Origin', 'https://evil.example')
        .expect(200);

      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('allows the origins in CORS_ORIGINS, and only those', async () => {
      app = await appWith({ CORS_ORIGINS: ['http://localhost:5173'] });
      const server = app.getHttpServer();

      const allowed = await request(server)
        .options('/api/ping')
        .set('Origin', 'http://localhost:5173')
        .set('Access-Control-Request-Method', 'POST')
        .expect(204);
      const other = await request(server)
        .get('/api/ping')
        .set('Origin', 'https://evil.example');

      expect(allowed.headers['access-control-allow-origin']).toBe(
        'http://localhost:5173',
      );
      expect(other.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('Swagger', () => {
    it.each(['development', 'test', undefined])(
      'is served with NODE_ENV=%s',
      async (NODE_ENV) => {
        app = await appWith({ NODE_ENV });

        await request(app.getHttpServer()).get('/api/docs').expect(200);
        await request(app.getHttpServer()).get('/api/docs-json').expect(200);
      },
    );

    it('is not served in production', async () => {
      app = await appWith({ NODE_ENV: 'production' });

      await request(app.getHttpServer()).get('/api/docs').expect(404);
      await request(app.getHttpServer()).get('/api/docs-json').expect(404);
    });
  });
});
