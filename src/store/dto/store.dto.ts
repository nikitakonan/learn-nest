import { ApiProperty } from '@nestjs/swagger';
import { ReviewDto } from '../../review/dto/review.dto';
import { AuthorDto } from '../../user/dto/author.dto';

/** [longitude, latitude], the GeoJSON order the learn-node API used. */
export type Coordinates = [number, number];

export class TagDto {
  id: string;
  name: string;
}

export class LocationDto {
  address: string;

  @ApiProperty({
    type: [Number],
    description: '[longitude, latitude]',
    example: [-79.8711, 43.2557],
  })
  coordinates: Coordinates;
}

export class StoreDto {
  id: string;
  name: string;
  slug: string;
  description: string;
  created: Date;
  /** File name of the photo under /uploads. */
  photo?: string;
  location: LocationDto;
  tags: TagDto[];
  author: AuthorDto;
}

export class StoreDetailsDto extends StoreDto {
  /** Newest first. */
  reviews: ReviewDto[];
}
