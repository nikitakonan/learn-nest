import { ApiPropertyOptional } from '@nestjs/swagger';
import { Store } from '../entities/store.entity';

export class TagCountDto {
  name: string;
  count: number;
}

export class TagsPageDto {
  /** Every tag in use, most used first. */
  tags: TagCountDto[];

  @ApiPropertyOptional({ description: 'The selected tag, if any' })
  tag?: string;

  /** Stores with the selected tag, or all stores if no tag is selected. */
  stores: Store[];
}
