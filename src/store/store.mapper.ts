import type { Prisma } from '../generated/prisma/client';
import {
  authorSelect,
  reviewInclude,
  toReviewDto,
} from '../review/review.mapper';
import { StoreDetailsDto, StoreDto } from './dto/store.dto';

/** The relations every store response includes. */
export const storeInclude = {
  tags: { select: { id: true, name: true } },
  author: authorSelect,
} satisfies Prisma.StoreInclude;

/** A single store's page also lists its reviews, newest first. */
export const storeDetailsInclude = {
  ...storeInclude,
  reviews: { include: reviewInclude, orderBy: { created: 'desc' } },
} satisfies Prisma.StoreInclude;

export type StoreWithRelations = Prisma.StoreGetPayload<{
  include: typeof storeInclude;
}>;

type StoreWithDetails = Prisma.StoreGetPayload<{
  include: typeof storeDetailsInclude;
}>;

export const toStoreDto = (store: StoreWithRelations): StoreDto => ({
  id: store.id,
  name: store.name,
  slug: store.slug,
  description: store.description,
  created: store.created,
  photo: store.photo ?? undefined,
  // [lng, lat], as learn-node returned GeoJSON coordinates.
  location: { address: store.address, coordinates: [store.lng, store.lat] },
  tags: store.tags,
  author: store.author,
});

export const toStoreDetailsDto = (
  store: StoreWithDetails,
): StoreDetailsDto => ({
  ...toStoreDto(store),
  reviews: store.reviews.map(toReviewDto),
});
