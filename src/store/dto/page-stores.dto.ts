import { StoreDto } from './store.dto';

export class PageStoresDto {
  data: StoreDto[];
  paging: {
    page: number;
    pages: number;
    count: number;
  };
}
