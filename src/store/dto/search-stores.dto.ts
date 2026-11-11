import { IsNotEmpty, IsString } from 'class-validator';

export class SearchStoresDto {
  /** Words to search for in store names and descriptions. Partial words match. */
  @IsString()
  @IsNotEmpty()
  q: string;
}
