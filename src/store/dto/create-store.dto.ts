import { Transform } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsString,
} from 'class-validator';

// Multipart form-data sends numbers as strings. Treat a blank field as missing
// rather than as 0, so an empty form doesn't put the store at 0,0.
const toNumber = ({ value }: { value: unknown }) =>
  value === '' || value === null || value === undefined
    ? undefined
    : Number(value);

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
