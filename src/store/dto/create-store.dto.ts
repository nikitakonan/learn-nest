import { Transform } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsString,
} from 'class-validator';
import { toNumber } from '../../common/transforms/to-number';

export class CreateStoreDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  description: string;

  @IsString()
  @IsNotEmpty()
  address: string;

  @Transform(toNumber)
  @IsLatitude()
  lat: number;

  @Transform(toNumber)
  @IsLongitude()
  lng: number;

  // Multipart form-data sends tags as a single string ("a,b") or repeated fields.
  @Transform(({ value }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean)
      : value,
  )
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  tags: string[];
}
