import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { setupSwagger } from './swagger';

/**
 * App-wide setup that isn't part of AppModule. Shared by main.ts and the e2e
 * tests, so the tests run with the same validation as the real server.
 */
export function configureApp(
  app: NestExpressApplication,
): NestExpressApplication {
  const config = app.get(ConfigService);
  // In production the app sits behind exactly one reverse proxy (nginx), so
  // req.ip is taken from the last X-Forwarded-For entry, which nginx sets.
  // Without this every request would seem to come from the proxy, and the
  // rate limits would count all clients together.
  app.set('trust proxy', 1);
  // Security headers on every response: HSTS, nosniff, frame and referrer
  // policies, and a CSP that the JSON API and the Swagger UI both work under.
  // The client's own CSP is set by nginx, which serves it.
  app.use(
    helmet({
      // Same-site rather than helmet's same-origin, so a client in local
      // development on another port (localhost:5173) can still show photos.
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  // No CORS unless origins are listed: the client is served from the same
  // origin. CORS_ORIGINS is for a client running elsewhere in development.
  const corsOrigins = config.get<string[]>('CORS_ORIGINS');
  if (corsOrigins?.length) {
    app.enableCors({ origin: corsOrigins });
  }
  // Leaves the paths outside /api to the client, which is served from the
  // same domain. /health stays at the root for load balancers and Docker.
  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  // The docs list every route and DTO, so production doesn't serve them.
  if (config.get<string>('NODE_ENV') !== 'production') {
    setupSwagger(app);
  }
  return app;
}
