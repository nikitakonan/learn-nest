import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StoreService } from '../store/store.service';
import { ReviewService } from './review.service';

const created = new Date('2026-01-01T00:00:00Z');

/** A review as Prisma returns it with `reviewInclude`. */
const reviewRow = (overrides = {}) => ({
  id: 'review-1',
  text: 'Great coffee',
  rating: 4,
  created,
  authorId: 'user-1',
  storeId: 'store-1',
  author: { id: 'user-1', name: 'Jane' },
  ...overrides,
});

describe('ReviewService', () => {
  let service: ReviewService;
  let review: Record<
    'create' | 'update' | 'delete' | 'findFirst',
    ReturnType<typeof vi.fn>
  >;
  let storeService: { ensureExists: ReturnType<typeof vi.fn> };
  const author = { id: 'user-1' } as User;
  const otherUser = { id: 'user-2' } as User;

  beforeEach(async () => {
    review = {
      create: vi.fn(async ({ data: { text, rating } }) =>
        reviewRow({ text, rating }),
      ),
      // Like Prisma, leaves the fields that are undefined unchanged.
      update: vi.fn(async ({ data }) =>
        reviewRow(
          Object.fromEntries(
            Object.entries(data).filter(([, value]) => value !== undefined),
          ),
        ),
      ),
      delete: vi.fn(),
      findFirst: vi.fn().mockResolvedValue({ authorId: 'user-1' }),
    };
    storeService = { ensureExists: vi.fn().mockResolvedValue(undefined) };

    const moduleRef = await Test.createTestingModule({
      providers: [
        ReviewService,
        { provide: PrismaService, useValue: { review } },
        { provide: StoreService, useValue: storeService },
      ],
    }).compile();

    service = moduleRef.get(ReviewService);
  });

  it('saves a review by the user for the store', async () => {
    const result = await service.create(
      'store-1',
      { text: 'Great coffee', rating: 5 },
      author,
    );

    expect(storeService.ensureExists).toHaveBeenCalledWith('store-1');
    expect(review.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          text: 'Great coffee',
          rating: 5,
          author: { connect: { id: 'user-1' } },
          store: { connect: { id: 'store-1' } },
        },
      }),
    );
    expect(result).toEqual({
      id: 'review-1',
      text: 'Great coffee',
      rating: 5,
      created,
      author: { id: 'user-1', name: 'Jane' },
    });
  });

  it('does not save a review for a store that does not exist', async () => {
    storeService.ensureExists.mockRejectedValue(
      new NotFoundException('Store store-1 not found'),
    );

    await expect(
      service.create('store-1', { text: 'Hi', rating: 3 }, author),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(review.create).not.toHaveBeenCalled();
  });

  describe('update', () => {
    it('looks the review up in the given store', async () => {
      await service.update('store-1', 'review-1', {}, author);

      expect(review.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'review-1', storeId: 'store-1' },
        }),
      );
    });

    it.each([
      [{ text: 'Even better', rating: 5 }],
      [{ rating: 2 }],
      [{ text: 'Changed' }],
    ])('writes only the fields sent: %j', async (changes) => {
      await service.update('store-1', 'review-1', changes, author);

      // Prisma leaves fields that are undefined unchanged.
      expect(review.update.mock.calls[0][0]).toMatchObject({
        where: { id: 'review-1' },
        data: { text: undefined, rating: undefined, ...changes },
      });
    });

    it('returns the updated review without its foreign keys', async () => {
      const result = await service.update(
        'store-1',
        'review-1',
        { rating: 2 },
        author,
      );

      expect(result).toEqual({
        id: 'review-1',
        text: 'Great coffee',
        rating: 2,
        created,
        author: { id: 'user-1', name: 'Jane' },
      });
    });

    it('throws NotFoundException when the store has no such review', async () => {
      review.findFirst.mockResolvedValue(null);

      await expect(
        service.update('store-1', 'review-1', { rating: 1 }, author),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(review.update).not.toHaveBeenCalled();
    });

    it('forbids anyone but the author', async () => {
      await expect(
        service.update('store-1', 'review-1', { rating: 1 }, otherUser),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(review.update).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it("removes the author's review", async () => {
      await service.remove('store-1', 'review-1', author);

      expect(review.delete).toHaveBeenCalledWith({ where: { id: 'review-1' } });
    });

    it('forbids anyone but the author', async () => {
      await expect(
        service.remove('store-1', 'review-1', otherUser),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(review.delete).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when the store has no such review', async () => {
      review.findFirst.mockResolvedValue(null);

      await expect(
        service.remove('store-1', 'review-1', author),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(review.delete).not.toHaveBeenCalled();
    });
  });
});
