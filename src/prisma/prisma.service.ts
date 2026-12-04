import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

/** The Prisma client, connected through node-postgres to DATABASE_URL. */
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnApplicationShutdown
{
  constructor(config: ConfigService) {
    super({
      adapter: new PrismaPg({
        connectionString: config.getOrThrow<string>('DATABASE_URL'),
      }),
    });
  }

  // Not onModuleDestroy: Nest calls that before it stops the HTTP server, so
  // requests still in progress would query after the disconnect, and Prisma
  // would open a new pool that nothing closes. This hook runs after the
  // server has finished its last request.
  async onApplicationShutdown() {
    await this.$disconnect();
  }
}
