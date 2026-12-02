import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';

/**
 * App-wide setup that isn't part of AppModule. Shared by main.ts and the e2e
 * tests, so the tests run with the same validation as the real server.
 */
export function configureApp(
  app: NestExpressApplication,
): NestExpressApplication {
  // In production the app sits behind exactly one reverse proxy (nginx), so
  // req.ip is taken from the last X-Forwarded-For entry, which nginx sets.
  // Without this every request would seem to come from the proxy, and the
  // rate limits would count all clients together.
  app.set('trust proxy', 1);
  // Leaves the paths outside /api to the client, which is served from the
  // same domain. /health stays at the root for load balancers and Docker.
  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.enableCors();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  return app;
}
