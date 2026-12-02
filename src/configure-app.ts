import { INestApplication, ValidationPipe } from '@nestjs/common';

/**
 * App-wide setup that isn't part of AppModule. Shared by main.ts and the e2e
 * tests, so the tests run with the same validation as the real server.
 */
export function configureApp(app: INestApplication): INestApplication {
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
