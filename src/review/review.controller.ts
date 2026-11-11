import { Controller } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiServerError } from '../common/decorators/api-errors.decorator';
import { ReviewService } from './review.service';

@ApiTags('review')
@ApiServerError()
@Controller('review')
export class ReviewController {
  constructor(private readonly reviewService: ReviewService) {}
}
