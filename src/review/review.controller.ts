import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  ApiAuth,
  ApiBadRequest,
  ApiNotFound,
  ApiServerError,
} from '../common/decorators/api-errors.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { User } from '../user/entities/user.entity';
import { CreateReviewDto } from './dto/create-review.dto';
import { ReviewService } from './review.service';

@ApiTags('reviews')
@ApiServerError()
@Controller('stores/:storeId/reviews')
export class ReviewController {
  constructor(private readonly reviewService: ReviewService) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiAuth()
  @ApiBadRequest('storeId is not a valid UUID, or validation failed')
  @ApiNotFound('Store not found')
  create(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Body() createReviewDto: CreateReviewDto,
    @Req() req: Request,
  ) {
    return this.reviewService.create(
      storeId,
      createReviewDto,
      req.user as User,
    );
  }
}
