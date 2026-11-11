import { ApiPropertyOptional } from '@nestjs/swagger';
import { Column, ValueTransformer } from 'typeorm';

/** [longitude, latitude], the GeoJSON order the learn-node API used. */
export type Coordinates = [number, number];

/** Stores coordinates in a Postgres `point` as (x, y) = (lng, lat). */
const pointTransformer: ValueTransformer = {
  to: (value?: Coordinates | null) =>
    value ? `(${value[0]},${value[1]})` : value,
  // The pg driver parses `point` into { x, y }.
  from: (value?: { x: number; y: number } | null) =>
    value ? [value.x, value.y] : value,
};

export class Location {
  @Column({ nullable: true })
  address: string;

  @ApiPropertyOptional({
    type: [Number],
    description: '[longitude, latitude]',
    example: [-79.8711, 43.2557],
  })
  @Column('point', { nullable: true, transformer: pointTransformer })
  coordinates?: Coordinates;
}
