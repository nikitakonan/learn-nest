import { INestApplication, ValidationPipe } from '@nestjs/common';

/**
 * App-wide setup that isn't part of AppModule. Shared by main.ts and the e2e
 * tests, so the tests run with the same validation as the real server.
 */
export function configureApp(app: INestApplication): INestApplication {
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
