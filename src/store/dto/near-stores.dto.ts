import { Transform } from 'class-transformer';
import { IsLatitude, IsLongitude } from 'class-validator';
import { toNumber } from '../../common/transforms/to-number';

export class NearStoresDto {
  @Transform(toNumber)
  @IsLatitude()
  lat: number;

  @Transform(toNumber)
  @IsLongitude()
  lng: number;
}
