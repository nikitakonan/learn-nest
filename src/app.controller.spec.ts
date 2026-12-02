import { ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppController, HEALTH_DB_TIMEOUT_MS } from './app.controller';
import { PrismaService } from './prisma/prisma.service';

describe('AppController', () => {
  let controller: AppController;
  let query: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    query = vi.fn().mockResolvedValue([{ '?column?': 1 }]);
    const moduleRef = await Test.createTestingModule({
      controllers: [AppController],
      providers: [{ provide: PrismaService, useValue: { $queryRaw: query } }],
    }).compile();

    controller = moduleRef.get(AppController);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('health', () => {
    it('reports ok when the database answers', async () => {
      await expect(controller.health()).resolves.toEqual({ status: 'ok' });
      // $queryRaw is a tagged template: its first argument is the strings.
      expect(query.mock.calls[0][0]).toEqual(['SELECT 1']);
    });

    it('returns 503 when the database query fails', async () => {
      query.mockRejectedValue(new Error('ECONNREFUSED'));

      await expect(controller.health()).rejects.toThrow(
        new ServiceUnavailableException('Database is unreachable'),
      );
    });

    it('returns 503 when the database does not answer in time', async () => {
      vi.useFakeTimers();
      query.mockReturnValue(new Promise(() => {}));

      const result = controller.health();
      const assertion = expect(result).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      await vi.advanceTimersByTimeAsync(HEALTH_DB_TIMEOUT_MS);

      await assertion;
    });

    it('waits for a slow but working database up to the timeout', async () => {
      vi.useFakeTimers();
      query.mockReturnValue(
        new Promise((resolve) =>
          setTimeout(() => resolve([]), HEALTH_DB_TIMEOUT_MS - 1),
        ),
      );

      const result = controller.health();
      await vi.advanceTimersByTimeAsync(HEALTH_DB_TIMEOUT_MS - 1);

      await expect(result).resolves.toEqual({ status: 'ok' });
    });
  });
});
