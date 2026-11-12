import { Injectable } from '@nestjs/common';
import { Repository } from 'typeorm';
import { Review } from './entities/review.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { CreateReviewDto } from './dto/create-review.dto';
import { User } from '../user/entities/user.entity';
import { Store } from '../store/entities/store.entity';
import { StoreService } from '../store/store.service';

@Injectable()
export class ReviewService {
  constructor(
    @InjectRepository(Review) private reviewRepository: Repository<Review>,
    private readonly storeService: StoreService,
  ) {}

  async create(
    storeId: string,
    createReviewDto: CreateReviewDto,
    user: User,
  ): Promise<Review> {
    await this.storeService.ensureExists(storeId);

    const review = new Review();
    review.text = createReviewDto.text;
    review.rating = createReviewDto.rating;
    review.author = user;
    review.store = { id: storeId } as Store;
    return this.reviewRepository.save(review);
  }
}
