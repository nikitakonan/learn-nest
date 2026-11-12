import { IsInt, IsNotEmpty, IsString, Max, Min } from 'class-validator';

export class CreateReviewDto {
  @IsString()
  @IsNotEmpty()
  text: string;

  /** Whole number from 1 to 5. */
  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;
}
