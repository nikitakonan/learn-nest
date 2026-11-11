import { ApiPropertyOptional } from '@nestjs/swagger';
import { Column, Index, Point, ValueTransformer } from 'typeorm';

/** [longitude, latitude], the GeoJSON order the learn-node API used. */
export type Coordinates = [number, number];

/**
 * TypeORM reads and writes PostGIS columns as GeoJSON. The API exposes only the
 * [lng, lat] pair, as learn-node did.
 */
const pointTransformer: ValueTransformer = {
  // Keep null (clear the column) and undefined (leave it alone) apart.
  to: (value?: Coordinates | null): Point | null | undefined => {
    if (value === null || value === undefined) {
      return value as null | undefined;
    }
    return { type: 'Point', coordinates: value };
  },
  from: (value?: Point | null): Coordinates | null => {
    if (!value) {
      return null;
    }
    return [value.coordinates[0], value.coordinates[1]];
  },
};

export class Location {
  @Column({ nullable: true })
  address: string;

  @ApiPropertyOptional({
    type: [Number],
    description: '[longitude, latitude]',
    example: [-79.8711, 43.2557],
  })
  // PostGIS geography on WGS 84 (SRID 4326, the GPS coordinate system), with a
  // GiST index: the Postgres counterpart of learn-node's Mongo 2dsphere index.
  @Index({ spatial: true })
  @Column({
    type: 'geography',
    spatialFeatureType: 'Point',
    srid: 4326,
    nullable: true,
    transformer: pointTransformer,
  })
  coordinates?: Coordinates;
}
