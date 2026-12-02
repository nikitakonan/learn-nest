import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CreateStoreDto } from './dto/create-store.dto';
import { UpdateStoreDto } from './dto/update-store.dto';
import { PageStoresDto } from './dto/page-stores.dto';
import { Store } from './entities/store.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, Repository, In, Like, Not } from 'typeorm';
import slug from 'slug';
import { Tag } from './entities/tag.entity';
import { User } from '../user/entities/user.entity';
import { Location } from './entities/Location';
import { PhotoService } from './photo.service';
import { TopStoreDto } from './dto/top-store.dto';
import { TagCountDto, TagsPageDto } from './dto/tags-page.dto';
import { Review } from '../review/entities/review.entity';
import { isUniqueViolation } from '../common/database/is-unique-violation';

@Injectable()
export class StoreService {
  constructor(
    @InjectRepository(Store)
    private readonly storeRepository: Repository<Store>,
    @InjectRepository(Tag)
    private readonly tagRepository: Repository<Tag>,
    private readonly photoService: PhotoService,
  ) {}

  async create(
    createStoreDto: CreateStoreDto,
    user: User,
    photo?: string,
  ): Promise<Store> {
    const store = new Store();
    store.location = new Location();
    store.location.address = createStoreDto.address;
    store.location.coordinates = [createStoreDto.lng, createStoreDto.lat];
    store.description = createStoreDto.description;
    store.name = createStoreDto.name;
    store.photo = photo;
    store.author = user;

    store.tags = await this.findOrCreateTags(createStoreDto.tags);
    store.slug = await this.generateSlug(createStoreDto.name);

    return this.saveWithUniqueSlug(store);
  }

  /**
   * The tags with these names, creating the ones that don't exist. Names match
   * case-insensitively; a new tag is spelt as it was first sent.
   */
  private async findOrCreateTags(names: string[]): Promise<Tag[]> {
    const byKey = new Map<string, string>();
    for (const name of names) {
      const key = name.toLowerCase();
      if (!byKey.has(key)) {
        byKey.set(key, name);
      }
    }
    const unique = [...byKey.values()];

    // ON CONFLICT DO NOTHING: a tag that exists in any case, or that another
    // request creates at the same moment, is left as it is and read back below.
    await this.tagRepository
      .createQueryBuilder()
      .insert()
      .into(Tag)
      .values(unique.map((name) => ({ name })))
      .orIgnore()
      .execute();
    return this.tagRepository.findBy({ name: In(unique) });
  }

  /**
   * The slug for `name`, numbered if other stores use it: `coffee-corner`, then
   * `coffee-corner-2`, `coffee-corner-3`... One more than the highest number in
   * use, so a number freed by a deleted store isn't handed out while a higher
   * one is still taken.
   */
  private async generateSlug(name: string, excludeId?: string) {
    const base = slug(name);
    const notThisStore = excludeId ? { id: Not(excludeId) } : {};
    const escaped = base.replace(/[\\%_]/g, '\\$&');
    const stores = await this.storeRepository.findBy([
      { slug: base, ...notThisStore },
      { slug: Like(`${escaped}-%`), ...notThisStore },
    ]);

    // `coffee-corner` counts as number 1; `coffee-corner-shop` doesn't count.
    const numbers = stores
      .map((store) =>
        store.slug === base ? '1' : store.slug.slice(base.length + 1),
      )
      .filter((suffix) => /^[1-9][0-9]*$/.test(suffix))
      .map(Number);
    return numbers.length ? `${base}-${Math.max(...numbers) + 1}` : base;
  }

  /**
   * Saves the store, choosing its slug again if another request took it in the
   * meantime (the slug column is unique).
   */
  private async saveWithUniqueSlug(store: Store, attempts = 3): Promise<Store> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.storeRepository.save(store);
      } catch (error) {
        if (!isUniqueViolation(error) || attempt >= attempts) {
          throw error;
        }
        store.slug = await this.generateSlug(store.name, store.id);
      }
    }
  }

  async findAll(page = 1): Promise<PageStoresDto> {
    if (page < 1) {
      throw new BadRequestException('page must be 1 or greater');
    }
    const limit = 4;
    const skip = page * limit - limit;

    const [stores, count] = await this.storeRepository.findAndCount({
      skip,
      take: limit,
      order: { created: 'desc' },
      relations: ['tags', 'author'],
    });

    const pages = Math.ceil(count / limit);

    // Page 1 of an empty list is fine; any later page with no stores is not.
    if (!stores.length && skip) {
      throw new BadRequestException(`No such page ${page}`);
    }
    return {
      data: stores,
      paging: {
        page,
        pages,
        count,
      },
    };
  }

  /** Top 8 stores by average rating, counting only stores with 2+ reviews. */
  async findTop(): Promise<TopStoreDto[]> {
    const ratings: {
      id: string;
      averageRating: string;
      reviewCount: string;
    }[] = await this.storeRepository
      .createQueryBuilder('store')
      .innerJoin(Review, 'review', 'review.store = store.id')
      .select('store.id', 'id')
      .addSelect('AVG(review.rating)', 'averageRating')
      .addSelect('COUNT(review.id)', 'reviewCount')
      .groupBy('store.id')
      .having('COUNT(review.id) >= 2')
      .orderBy('"averageRating"', 'DESC')
      .limit(8)
      .getRawMany();

    const stores = await this.storeRepository.find({
      where: { id: In(ratings.map((r) => r.id)) },
      relations: ['tags', 'author'],
    });
    const storesById = new Map(stores.map((store) => [store.id, store]));

    // Postgres returns AVG/COUNT as strings; keep the rating order from the query.
    return ratings.map((r) =>
      Object.assign(storesById.get(r.id), {
        averageRating: Number(r.averageRating),
        reviewCount: Number(r.reviewCount),
      }),
    );
  }

  /**
   * Full-text search on name (ranked higher) and description, up to 5 results.
   * Each word also matches as a prefix ("coff" finds "coffee"), for type-ahead.
   */
  async search(q: string): Promise<Store[]> {
    // Split on anything but letters and digits, as Postgres does ("o'brien" →
    // "o", "brien"), so user input can't break to_tsquery syntax.
    const words = q.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    if (!words.length) {
      return [];
    }
    const query = words.map((word) => `${word}:*`).join(' & ');

    const vector = `setweight(to_tsvector('english', store.name), 'A') || setweight(to_tsvector('english', store.description), 'B')`;
    return this.storeRepository
      .createQueryBuilder('store')
      .where(`${vector} @@ to_tsquery('english', :query)`, { query })
      .orderBy(`ts_rank(${vector}, to_tsquery('english', :query))`, 'DESC')
      .limit(5)
      .getMany();
  }

  /**
   * Up to 10 stores within 10 km of the given point, closest first. Uses PostGIS
   * like learn-node's Mongo $near query, so the spatial index is used.
   */
  async findNear(lat: number, lng: number): Promise<Store[]> {
    // ST_MakePoint takes (x, y) = (lng, lat). Geography distances are in meters.
    const origin = `ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography`;
    return this.storeRepository
      .createQueryBuilder('store')
      .where(`ST_DWithin(store.coordinates, ${origin}, :maxDistanceMeters)`, {
        lat,
        lng,
        maxDistanceMeters: 10_000,
      })
      .orderBy(`ST_Distance(store.coordinates, ${origin})`, 'ASC')
      .limit(10)
      .getMany();
  }

  async findByTag(tag?: string): Promise<TagsPageDto> {
    const storesQuery = this.storeRepository
      .createQueryBuilder('store')
      .leftJoinAndSelect('store.tags', 'tags')
      .leftJoinAndSelect('store.author', 'author')
      .orderBy('store.created', 'DESC');
    if (tag) {
      // Filter through a separate join so each store still lists all its tags.
      storesQuery.innerJoin(
        'store.tags',
        'filterTag',
        'filterTag.name = :tag',
        {
          tag,
        },
      );
    }

    const [tags, stores] = await Promise.all([
      this.getTagsList(),
      storesQuery.getMany(),
    ]);
    return { tags, tag, stores };
  }

  private async getTagsList(): Promise<TagCountDto[]> {
    const rows: { name: string; count: string }[] = await this.storeRepository
      .createQueryBuilder('store')
      .innerJoin('store.tags', 'tag')
      .select('tag.name', 'name')
      .addSelect('COUNT(store.id)', 'count')
      .groupBy('tag.name')
      .orderBy('count', 'DESC')
      .addOrderBy('name', 'ASC')
      .getRawMany();
    return rows.map((row) => ({ name: row.name, count: Number(row.count) }));
  }

  async findOne(id: string): Promise<Store> {
    const store = await this.findOneWithDetails({ id });
    if (!store) {
      throw new NotFoundException(`Store ${id} not found`);
    }
    return store;
  }

  async ensureExists(id: string): Promise<void> {
    if (!(await this.storeRepository.existsBy({ id }))) {
      throw new NotFoundException(`Store ${id} not found`);
    }
  }

  async findBySlug(slug: string): Promise<Store> {
    const store = await this.findOneWithDetails({ slug });
    if (!store) {
      throw new NotFoundException(`Store '${slug}' not found`);
    }
    return store;
  }

  /** A single store with its tags, author and reviews (newest first). */
  private findOneWithDetails(where: FindOptionsWhere<Store>) {
    return this.storeRepository.findOne({
      where,
      relations: ['tags', 'author', 'reviews', 'reviews.author'],
      order: { reviews: { created: 'DESC' } },
    });
  }

  async update(
    id: string,
    updateStoreDto: UpdateStoreDto,
    user: User,
    file?: Express.Multer.File,
  ): Promise<Store> {
    const { name, description, address, lat, lng, tags } = updateStoreDto;
    if ((lat === undefined) !== (lng === undefined)) {
      throw new BadRequestException('lat and lng must be sent together');
    }

    const store = await this.findOwnedStore(id, user, ['tags', 'author']);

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
    if (lat !== undefined) {
      store.location = { ...store.location, coordinates: [lng, lat] };
    }
    if (tags !== undefined) {
      store.tags = await this.findOrCreateTags(tags);
    }
    // Upload only after the ownership check so rejected requests leave no files behind.
    const oldPhoto = store.photo;
    const photo = await this.photoService.resizeAndUpload(file);
    if (photo) {
      store.photo = photo;
    }

    let saved: Store;
    try {
      saved = await this.saveWithUniqueSlug(store);
    } catch (error) {
      await this.photoService.delete(photo);
      throw error;
    }
    if (photo) {
      await this.photoService.delete(oldPhoto);
    }
    return saved;
  }

  async remove(id: string, user: User): Promise<void> {
    const store = await this.findOwnedStore(id, user);
    const { photo } = store;
    await this.storeRepository.remove(store);
    await this.photoService.delete(photo);
  }

  private async findOwnedStore(
    id: string,
    user: User,
    relations: string[] = ['author'],
  ): Promise<Store> {
    const store = await this.storeRepository.findOne({
      where: { id },
      relations,
    });
    if (!store) {
      throw new NotFoundException(`Store ${id} not found`);
    }
    if (store.author?.id !== user.id) {
      throw new ForbiddenException('Only the author can modify this store');
    }
    return store;
  }
}
