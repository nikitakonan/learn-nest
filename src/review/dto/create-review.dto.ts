import {
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateReviewDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  text: string;

  /** Whole number from 1 to 5. */
  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;
}
