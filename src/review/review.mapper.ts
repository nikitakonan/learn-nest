import type { Prisma } from '../generated/prisma/client';
import { ReviewDto } from './dto/review.dto';

/** Only the author's public fields, never their email or password hash. */
export const authorSelect = {
  select: { id: true, name: true },
} satisfies Prisma.UserDefaultArgs;

export const reviewInclude = {
  author: authorSelect,
} satisfies Prisma.ReviewInclude;

type ReviewWithAuthor = Prisma.ReviewGetPayload<{
  include: typeof reviewInclude;
}>;

export const toReviewDto = (review: ReviewWithAuthor): ReviewDto => ({
  id: review.id,
  text: review.text,
  rating: review.rating,
  created: review.created,
  author: review.author,
});
