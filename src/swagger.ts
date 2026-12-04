import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/** Serves the Swagger UI at /api/docs and the OpenAPI document beside it. */
export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('Learn Nest API')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  // At /api/docs, so it's reached the same way as the API it documents.
  SwaggerModule.setup('docs', app, document, { useGlobalPrefix: true });
}
