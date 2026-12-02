import { Transform } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';
import { toNumber } from '../../common/transforms/to-number';

export class PageQueryDto {
  /** Page number, starting at 1. */
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  page?: number = 1;
}
