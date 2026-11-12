import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { DataSource } from 'typeorm';
import { ErrorResponseDto } from './common/dto/error-response.dto';

/** How long the database may take to answer before the app counts as down. */
export const HEALTH_DB_TIMEOUT_MS = 3000;

@ApiTags('app')
@Controller()
export class AppController {
  constructor(private readonly dataSource: DataSource) {}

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
      await Promise.race([this.dataSource.query('SELECT 1'), timeout]);
    } catch {
      throw new ServiceUnavailableException('Database is unreachable');
    } finally {
      clearTimeout(timer);
    }
    return { status: 'ok' };
  }
}
