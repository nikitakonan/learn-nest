import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateStoreDto } from './dto/create-store.dto';
import { UpdateStoreDto } from './dto/update-store.dto';
import { PageStoresDto } from './dto/page-stores.dto';
import { Store } from './entities/store.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, Like, Not } from 'typeorm';
import slug = require('slug');
import { Tag } from './entities/tag.entity';
import { User } from 'src/user/entities/user.entity';
import { Location } from './entities/Location';

@Injectable()
export class StoreService {
  constructor(
    @InjectRepository(Store)
    private readonly storeRepository: Repository<Store>,
    @InjectRepository(Tag)
    private readonly tagRepository: Repository<Tag>,
  ) {}

  async create(
    createStoreDto: CreateStoreDto,
    user: User,
    photo?: string,
  ): Promise<Store> {
    const store = new Store();
    store.location = new Location();
    store.location.address = createStoreDto.address;
    store.description = createStoreDto.description;
    store.name = createStoreDto.name;
    store.photo = photo;
    store.author = user;

    store.tags = await this.findTags(createStoreDto.tags);
    store.slug = await this.generateSlug(createStoreDto.name);

    return await this.storeRepository.save(store);
  }

  private findTags(names: string[]): Promise<Tag[]> {
    return this.tagRepository.findBy({ name: In(names) });
  }

  private async generateSlug(name: string, excludeId?: string) {
    const generatedSlug = slug(name);
    const storesWithSlug = await this.storeRepository.findBy({
      slug: Like(`%${generatedSlug}%`),
      ...(excludeId && { id: Not(excludeId) }),
    });
    return storesWithSlug.length
      ? `${generatedSlug}-${storesWithSlug.length + 1}`
      : generatedSlug;
  }

  async findAll(page?: number): Promise<PageStoresDto> {
    const limit = 4;
    const skip = page * limit - limit;

    const [stores, count] = await this.storeRepository.findAndCount({
      skip,
      take: limit,
      order: { created: 'desc' },
      relations: ['tags', 'author'],
    });

    const pages = Math.ceil(count / limit);

    // if (!stores.length && skip) {
    //   throw new ServerError(`No such page ${page}`, 400);
    // }
    return {
      data: stores,
      paging: {
        page,
        pages,
        count,
      },
    };
  }

  async findOne(id: string): Promise<Store> {
    const store = await this.storeRepository.findOneBy({ id });
    if (!store) {
      throw new NotFoundException(`Store ${id} not found`);
    }
    return store;
  }

  async update(
    id: string,
    updateStoreDto: UpdateStoreDto,
    photo?: string,
  ): Promise<Store> {
    const store = await this.storeRepository.findOne({
      where: { id },
      relations: ['tags', 'author'],
    });
    if (!store) {
      throw new NotFoundException(`Store ${id} not found`);
    }

    const { name, description, address, tags } = updateStoreDto;
    if (name !== undefined && name !== store.name) {
      store.name = name;
      store.slug = await this.generateSlug(name, id);
    }
    if (description !== undefined) {
      store.description = description;
    }
    if (address !== undefined) {
      store.location = { ...store.location, address };
    }
    if (tags !== undefined) {
      store.tags = await this.findTags(tags);
    }
    if (photo) {
      store.photo = photo;
    }

    return await this.storeRepository.save(store);
  }

  async remove(id: string): Promise<void> {
    const result = await this.storeRepository.delete(id);
    if (!result.affected) {
      throw new NotFoundException(`Store ${id} not found`);
    }
  }
}
