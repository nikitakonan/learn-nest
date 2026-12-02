import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { ErrorResponseDto } from './common/dto/error-response.dto';
import { PrismaService } from './prisma/prisma.service';

/** How long the database may take to answer before the app counts as down. */
export const HEALTH_DB_TIMEOUT_MS = 3000;

@ApiTags('app')
// Polled by Docker and uptime monitors, which mustn't be locked out.
@SkipThrottle()
@Controller()
export class AppController {
  constructor(private readonly prisma: PrismaService) {}

  /** Liveness and readiness check for load balancers and container healthchecks. */
  @Get('health')
  @ApiOkResponse({
    description: 'The app is up and the database answers',
    schema: { example: { status: 'ok' } },
  })
  @ApiServiceUnavailableResponse({
    description: 'The database is unreachable or too slow to answer',
    type: ErrorResponseDto,
  })
  async health(): Promise<{ status: 'ok' }> {
    let timer: NodeJS.Timeout;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('timed out')),
        HEALTH_DB_TIMEOUT_MS,
      );
    });
    try {
      await Promise.race([this.prisma.$queryRaw`SELECT 1`, timeout]);
    } catch {
      throw new ServiceUnavailableException('Database is unreachable');
    } finally {
      clearTimeout(timer);
    }
    return { status: 'ok' };
  }
}
