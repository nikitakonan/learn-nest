import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StoreService } from '../store/store.service';
import { CreateReviewDto } from './dto/create-review.dto';
import { ReviewDto } from './dto/review.dto';
import { UpdateReviewDto } from './dto/update-review.dto';
import { reviewInclude, toReviewDto } from './review.mapper';

@Injectable()
export class ReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storeService: StoreService,
  ) {}

  async create(
    storeId: string,
    { text, rating }: CreateReviewDto,
    user: User,
  ): Promise<ReviewDto> {
    await this.storeService.ensureExists(storeId);

    const review = await this.prisma.review.create({
      data: {
        text,
        rating,
        author: { connect: { id: user.id } },
        store: { connect: { id: storeId } },
      },
      include: reviewInclude,
    });
    return toReviewDto(review);
  }

  async update(
    storeId: string,
    id: string,
    { text, rating }: UpdateReviewDto,
    user: User,
  ): Promise<ReviewDto> {
    await this.ensureOwnedReview(storeId, id, user);
    const review = await this.prisma.review.update({
      where: { id },
      data: { text, rating },
      include: reviewInclude,
    });
    return toReviewDto(review);
  }

  async remove(storeId: string, id: string, user: User): Promise<void> {
    await this.ensureOwnedReview(storeId, id, user);
    await this.prisma.review.delete({ where: { id } });
  }

  /**
   * Throws unless review `id` of store `storeId` exists and `user` wrote it.
   * Only the review's author may change it, not the store's author.
   */
  private async ensureOwnedReview(
    storeId: string,
    id: string,
    user: User,
  ): Promise<void> {
    const review = await this.prisma.review.findFirst({
      where: { id, storeId },
      select: { authorId: true },
    });
    if (!review) {
      throw new NotFoundException(`Review ${id} not found`);
    }
    if (review.authorId !== user.id) {
      throw new ForbiddenException('Only the author can modify this review');
    }
  }
}
