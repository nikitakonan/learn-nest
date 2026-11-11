import { Store } from '../entities/store.entity';

export class TopStoreDto extends Store {
  averageRating: number;
  reviewCount: number;
}
