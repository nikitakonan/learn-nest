import { AuthorDto } from '../../user/dto/author.dto';

export class ReviewDto {
  id: string;
  text: string;
  /** A whole number from 1 to 5. */
  rating: number;
  created: Date;
  author: AuthorDto;
}
