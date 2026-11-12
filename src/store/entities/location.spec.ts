import { getMetadataArgsStorage, ValueTransformer } from 'typeorm';
import { Location } from './Location';

// The transformer is private to Location.ts, so read it from TypeORM's metadata,
// which is also how TypeORM itself finds it.
const pointTransformer = getMetadataArgsStorage().columns.find(
  (column) =>
    column.target === Location && column.propertyName === 'coordinates',
).options.transformer as ValueTransformer;

describe('Location coordinates transformer', () => {
  describe('to (writing to the database)', () => {
    it('wraps [lng, lat] in a GeoJSON Point, keeping the order', () => {
      expect(pointTransformer.to([-79.8711, 43.2557])).toEqual({
        type: 'Point',
        coordinates: [-79.8711, 43.2557],
      });
    });

    it('keeps null, which clears the column', () => {
      expect(pointTransformer.to(null)).toBeNull();
    });

    it('keeps undefined, which leaves the column unchanged', () => {
      expect(pointTransformer.to(undefined)).toBeUndefined();
    });
  });

  describe('from (reading from the database)', () => {
    it('unwraps a GeoJSON Point to [lng, lat]', () => {
      expect(
        pointTransformer.from({
          type: 'Point',
          coordinates: [-79.8711, 43.2557],
        }),
      ).toEqual([-79.8711, 43.2557]);
    });

    it('drops any extra dimensions such as altitude', () => {
      expect(
        pointTransformer.from({ type: 'Point', coordinates: [1, 2, 300] }),
      ).toEqual([1, 2]);
    });

    it.each([null, undefined])('returns null for %j', (value) => {
      expect(pointTransformer.from(value)).toBeNull();
    });
  });
});
