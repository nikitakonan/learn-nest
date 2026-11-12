import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { StoreService } from '../store/store.service';
import { User } from '../user/entities/user.entity';
import { Review } from './entities/review.entity';
import { ReviewService } from './review.service';

describe('ReviewService', () => {
  let service: ReviewService;
  let repo: { save: ReturnType<typeof vi.fn> };
  let storeService: { ensureExists: ReturnType<typeof vi.fn> };
  const author = Object.assign(new User(), { id: 'user-1' });

  beforeEach(async () => {
    repo = { save: vi.fn(async (review) => review) };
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
});
