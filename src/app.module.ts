import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { StoreModule } from './store/store.module';
import { ConfigModule } from '@nestjs/config';
import { UserModule } from './user/user.module';
import { ReviewModule } from './review/review.module';
import { AuthModule } from './auth/auth.module';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join } from 'path';
import { PrismaModule } from './prisma/prisma.module';
import { validateEnv } from './config/env.validation';
import { RATE_LIMITS } from './common/rate-limits';

@Module({
  imports: [
    UserModule,
    StoreModule,
    ReviewModule,
    AuthModule,
    ConfigModule.forRoot({
      envFilePath: ['.env.development.local', '.env'],
      isGlobal: true,
      validate: validateEnv,
    }),
    ServeStaticModule.forRoot({
      rootPath: join(__dirname, '..', 'public'),
    }),
    PrismaModule,
    ThrottlerModule.forRoot({
      throttlers: [RATE_LIMITS.default],
      errorMessage: 'Too many requests, try again later',
    }),
  ],
  controllers: [AppController],
  providers: [
    // Applies the default rate limit to every route. Provided as a class of
    // its own so the e2e tests can replace it (see createTestApp()).
    ThrottlerGuard,
    { provide: APP_GUARD, useExisting: ThrottlerGuard },
  ],
})
export class AppModule {}
