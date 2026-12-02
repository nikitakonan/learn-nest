import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Repository } from 'typeorm';
import { Review } from './entities/review.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { CreateReviewDto } from './dto/create-review.dto';
import { UpdateReviewDto } from './dto/update-review.dto';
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

  async update(
    storeId: string,
    id: string,
    { text, rating }: UpdateReviewDto,
    user: User,
  ): Promise<Review> {
    const review = await this.findOwnedReview(storeId, id, user);
    if (text !== undefined) {
      review.text = text;
    }
    if (rating !== undefined) {
      review.rating = rating;
    }
    return this.reviewRepository.save(review);
  }

  async remove(storeId: string, id: string, user: User): Promise<void> {
    const review = await this.findOwnedReview(storeId, id, user);
    await this.reviewRepository.remove(review);
  }

  /**
   * The review `id` of store `storeId`, if `user` wrote it. Only the review's
   * author may change it, not the store's author.
   */
  private async findOwnedReview(
    storeId: string,
    id: string,
    user: User,
  ): Promise<Review> {
    const review = await this.reviewRepository.findOne({
      where: { id, store: { id: storeId } },
      relations: ['author'],
    });
    if (!review) {
      throw new NotFoundException(`Review ${id} not found`);
    }
    if (review.author?.id !== user.id) {
      throw new ForbiddenException('Only the author can modify this review');
    }
    return review;
  }
}
