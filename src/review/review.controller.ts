import {
  Body,
  Controller,
  Delete,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import {
  ApiAuth,
  ApiBadRequest,
  ApiForbidden,
  ApiNotFound,
  ApiServerError,
  ApiTooManyRequests,
} from '../common/decorators/api-errors.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { User } from '../generated/prisma/client';
import { CreateReviewDto } from './dto/create-review.dto';
import { UpdateReviewDto } from './dto/update-review.dto';
import { ReviewService } from './review.service';

@ApiTags('reviews')
@ApiServerError()
@ApiTooManyRequests()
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

  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  @ApiAuth()
  @ApiBadRequest('storeId or id is not a valid UUID, or validation failed')
  @ApiForbidden('Only the author of the review can update it')
  @ApiNotFound('Review not found in this store')
  update(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateReviewDto: UpdateReviewDto,
    @Req() req: Request,
  ) {
    return this.reviewService.update(
      storeId,
      id,
      updateReviewDto,
      req.user as User,
    );
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  @ApiAuth()
  @ApiBadRequest('storeId or id is not a valid UUID')
  @ApiForbidden('Only the author of the review can delete it')
  @ApiNotFound('Review not found in this store')
  remove(
    @Param('storeId', ParseUUIDPipe) storeId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    return this.reviewService.remove(storeId, id, req.user as User);
  }
}
