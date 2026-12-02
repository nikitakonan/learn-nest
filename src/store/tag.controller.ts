import { Controller, Get, Param } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  ApiServerError,
  ApiTooManyRequests,
} from '../common/decorators/api-errors.decorator';
import { TagsPageDto } from './dto/tags-page.dto';
import { StoreService } from './store.service';

@ApiTags('tags')
@ApiServerError()
@ApiTooManyRequests()
@Controller('tags')
export class TagController {
  constructor(private readonly storeService: StoreService) {}

  @Get()
  @ApiOkResponse({
    description: 'All tags with store counts, and all stores',
    type: TagsPageDto,
  })
  findAll() {
    return this.storeService.findByTag();
  }

  @Get(':tag')
  @ApiOkResponse({
    description:
      'All tags with store counts, and the stores with the given tag (empty if none)',
    type: TagsPageDto,
  })
  findByTag(@Param('tag') tag: string) {
    return this.storeService.findByTag(tag);
  }
}
