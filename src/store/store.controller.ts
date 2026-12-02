import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  Req,
  UseInterceptors,
  UploadedFile,
  ParseFilePipe,
  FileTypeValidator,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { StoreService } from './store.service';
import { CreateStoreDto } from './dto/create-store.dto';
import { UpdateStoreDto } from './dto/update-store.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { Request } from 'express';
import type { User } from '../generated/prisma/client';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Express } from 'express';
import { ApiBody, ApiConsumes, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { TopStoreDto } from './dto/top-store.dto';
import { SearchStoresDto } from './dto/search-stores.dto';
import { NearStoresDto } from './dto/near-stores.dto';
import { PageQueryDto } from './dto/page-query.dto';
import { StoreDto } from './dto/store.dto';
import {
  ApiAuth,
  ApiBadRequest,
  ApiForbidden,
  ApiNotFound,
  ApiPayloadTooLarge,
  ApiServerError,
  ApiTooManyRequests,
} from '../common/decorators/api-errors.decorator';
import {
  PHOTO_MAX_BYTES,
  PHOTO_TYPE_MESSAGE,
  PHOTO_TYPES,
  PhotoService,
} from './photo.service';
import { UserService } from '../user/user.service';
import { HeartsDto } from '../user/dto/hearts.dto';

/** Reads the `photo` field, rejecting files over PHOTO_MAX_BYTES with 413. */
const photoInterceptor = () =>
  FileInterceptor('photo', { limits: { fileSize: PHOTO_MAX_BYTES } });

/**
 * Accepts only JPEG and PNG, detected from the content. The file's mimetype is
 * replaced by the detected one, so the client's claim is never used.
 */
const photoPipe = (fileIsRequired: boolean) =>
  new ParseFilePipe({
    fileIsRequired,
    validators: [
      new FileTypeValidator({
        fileType: PHOTO_TYPES,
        overrideMimeType: true,
        errorMessage: PHOTO_TYPE_MESSAGE,
      }),
    ],
  });

@ApiTags('stores')
@ApiServerError()
@ApiTooManyRequests()
@Controller('stores')
export class StoreController {
  constructor(
    private readonly storeService: StoreService,
    private readonly photoService: PhotoService,
    private readonly userService: UserService,
  ) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiAuth()
  @ApiBadRequest(
    'Validation failed, or photo is missing, not a readable JPEG or PNG, or over 25 megapixels',
  )
  @ApiPayloadTooLarge('photo is over 5 MB')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['name', 'address', 'lat', 'lng', 'tags', 'photo'],
      properties: {
        name: { type: 'string' },
        description: { type: 'string' },
        address: { type: 'string' },
        lat: { type: 'number', example: 43.2557 },
        lng: { type: 'number', example: -79.8711 },
        tags: {
          type: 'string',
          description: 'Comma-separated list of tags',
          example: 'coffee,wifi',
        },
        photo: { type: 'string', format: 'binary' },
      },
    },
  })
  @UseInterceptors(photoInterceptor())
  async create(
    @Body() createStoreDto: CreateStoreDto,
    @Req() req: Request,
    @UploadedFile(photoPipe(true))
    file: Express.Multer.File,
  ) {
    const photo = await this.photoService.resizeAndUpload(file);
    try {
      return await this.storeService.create(
        createStoreDto,
        req.user as User,
        photo,
      );
    } catch (error) {
      // Don't keep the photo of a store that wasn't saved.
      await this.photoService.delete(photo);
      throw error;
    }
  }

  @Get()
  @ApiBadRequest(
    'page is not a whole number, is less than 1, or is past the last page',
  )
  findAll(@Query() { page }: PageQueryDto) {
    return this.storeService.findAll(page);
  }

  @Get('search')
  @ApiOkResponse({
    description:
      'Up to 5 stores whose name or description match, best match first',
    type: [StoreDto],
  })
  @ApiBadRequest('q is missing or empty')
  search(@Query() { q }: SearchStoresDto) {
    return this.storeService.search(q);
  }

  @Get('near')
  @ApiOkResponse({
    description: 'Up to 10 stores within 10 km of the point, closest first',
    type: [StoreDto],
  })
  @ApiBadRequest('lat or lng is missing or out of range')
  findNear(@Query() { lat, lng }: NearStoresDto) {
    return this.storeService.findNear(lat, lng);
  }

  @Get('top')
  @ApiOkResponse({
    description:
      'Top 8 stores by average rating, counting only stores with at least 2 reviews',
    type: [TopStoreDto],
  })
  findTop() {
    return this.storeService.findTop();
  }

  @Get('slug/:slug')
  @ApiNotFound('Store not found')
  findBySlug(@Param('slug') slug: string) {
    return this.storeService.findBySlug(slug);
  }

  @Get(':id')
  @ApiBadRequest('id is not a valid UUID')
  @ApiNotFound('Store not found')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.storeService.findOne(id);
  }

  @Post(':id/heart')
  @UseGuards(JwtAuthGuard)
  @ApiAuth()
  @ApiOkResponse({
    description: 'Hearts the store, or unhearts it if already hearted',
    type: HeartsDto,
  })
  @ApiBadRequest('id is not a valid UUID')
  @ApiNotFound('Store not found')
  @HttpCode(HttpStatus.OK)
  async toggleHeart(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    await this.storeService.ensureExists(id);
    return this.userService.toggleHeart((req.user as User).id, id);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  @ApiAuth()
  @ApiBadRequest(
    'id is not a valid UUID, validation failed, or photo is not a readable JPEG or PNG, or over 25 megapixels',
  )
  @ApiPayloadTooLarge('photo is over 5 MB')
  @ApiForbidden('Only the author can update the store')
  @ApiNotFound('Store not found')
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        description: { type: 'string' },
        address: { type: 'string' },
        lat: { type: 'number', example: 43.2557 },
        lng: { type: 'number', example: -79.8711 },
        tags: {
          type: 'string',
          description: 'Comma-separated list of tags',
          example: 'coffee,wifi',
        },
        photo: { type: 'string', format: 'binary' },
      },
    },
  })
  @UseInterceptors(photoInterceptor())
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateStoreDto: UpdateStoreDto,
    @UploadedFile(photoPipe(false))
    file: Express.Multer.File | undefined,
    @Req() req: Request,
  ) {
    return this.storeService.update(id, updateStoreDto, req.user as User, file);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  @ApiAuth()
  @ApiBadRequest('id is not a valid UUID')
  @ApiForbidden('Only the author can delete the store')
  @ApiNotFound('Store not found')
  remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    return this.storeService.remove(id, req.user as User);
  }
}
