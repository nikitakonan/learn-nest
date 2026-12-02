import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class SearchStoresDto {
  /** Words to search for in store names and descriptions. Partial words match. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  q: string;
}
