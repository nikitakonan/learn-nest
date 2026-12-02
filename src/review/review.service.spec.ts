import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { StoreService } from '../store/store.service';
import { User } from '../user/entities/user.entity';
import { Review } from './entities/review.entity';
import { ReviewService } from './review.service';

describe('ReviewService', () => {
  let service: ReviewService;
  let repo: Record<'save' | 'findOne' | 'remove', ReturnType<typeof vi.fn>>;
  let storeService: { ensureExists: ReturnType<typeof vi.fn> };
  const author = Object.assign(new User(), { id: 'user-1' });

  beforeEach(async () => {
    repo = {
      save: vi.fn(async (review) => review),
      findOne: vi.fn(),
      remove: vi.fn(),
    };
    storeService = { ensureExists: vi.fn().mockResolvedValue(undefined) };

    const moduleRef = await Test.createTestingModule({
      providers: [
        ReviewService,
        { provide: getRepositoryToken(Review), useValue: repo },
        { provide: StoreService, useValue: storeService },
      ],
    }).compile();

    service = moduleRef.get(ReviewService);
  });

  it('saves a review by the user for the store', async () => {
    const review = await service.create(
      'store-1',
      { text: 'Great coffee', rating: 5 },
      author,
    );

    expect(storeService.ensureExists).toHaveBeenCalledWith('store-1');
    expect(review).toBeInstanceOf(Review);
    expect(review).toMatchObject({
      text: 'Great coffee',
      rating: 5,
      author,
      store: { id: 'store-1' },
    });
    expect(repo.save).toHaveBeenCalledWith(review);
  });

  it('does not save a review for a store that does not exist', async () => {
    storeService.ensureExists.mockRejectedValue(
      new NotFoundException('Store store-1 not found'),
    );

    await expect(
      service.create('store-1', { text: 'Hi', rating: 3 }, author),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.save).not.toHaveBeenCalled();
  });

  const existing = () =>
    Object.assign(new Review(), {
      id: 'review-1',
      text: 'Great coffee',
      rating: 4,
      author,
    });

  describe('update', () => {
    it('looks the review up in the given store, with its author', async () => {
      repo.findOne.mockResolvedValue(existing());

      await service.update('store-1', 'review-1', {}, author);

      expect(repo.findOne).toHaveBeenCalledWith({
        where: { id: 'review-1', store: { id: 'store-1' } },
        relations: ['author'],
      });
    });

    it.each([
      [
        { text: 'Even better', rating: 5 },
        { text: 'Even better', rating: 5 },
      ],
      [{ rating: 2 }, { text: 'Great coffee', rating: 2 }],
      [{ text: 'Changed' }, { text: 'Changed', rating: 4 }],
    ])('applies %j, keeping the rest', async (changes, expected) => {
      repo.findOne.mockResolvedValue(existing());

      const review = await service.update(
        'store-1',
        'review-1',
        changes,
        author,
      );

      expect(review).toMatchObject(expected);
      expect(repo.save).toHaveBeenCalledWith(review);
    });

    it('throws NotFoundException when the store has no such review', async () => {
      repo.findOne.mockResolvedValue(null);

      await expect(
        service.update('store-1', 'review-1', { rating: 1 }, author),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('forbids anyone but the author', async () => {
      repo.findOne.mockResolvedValue(existing());

      await expect(
        service.update(
          'store-1',
          'review-1',
          { rating: 1 },
          Object.assign(new User(), { id: 'user-2' }),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(repo.save).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it("removes the author's review", async () => {
      const review = existing();
      repo.findOne.mockResolvedValue(review);

      await service.remove('store-1', 'review-1', author);

      expect(repo.remove).toHaveBeenCalledWith(review);
    });

    it('forbids anyone but the author', async () => {
      repo.findOne.mockResolvedValue(existing());

      await expect(
        service.remove(
          'store-1',
          'review-1',
          Object.assign(new User(), { id: 'user-2' }),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(repo.remove).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when the store has no such review', async () => {
      repo.findOne.mockResolvedValue(null);

      await expect(
        service.remove('store-1', 'review-1', author),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(repo.remove).not.toHaveBeenCalled();
    });
  });
});
