import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import slug from 'slug';
import { Prisma } from '../generated/prisma/client';
import type { User } from '../generated/prisma/client';
import { isUniqueViolation } from '../common/database/is-unique-violation';
import { PrismaService } from '../prisma/prisma.service';
import { CreateStoreDto } from './dto/create-store.dto';
import { PageStoresDto } from './dto/page-stores.dto';
import { StoreDetailsDto, StoreDto } from './dto/store.dto';
import { TagCountDto, TagsPageDto } from './dto/tags-page.dto';
import { TopStoreDto } from './dto/top-store.dto';
import { UpdateStoreDto } from './dto/update-store.dto';
import { PhotoService } from './photo.service';
import {
  storeDetailsInclude,
  storeInclude,
  StoreWithRelations,
  toStoreDetailsDto,
  toStoreDto,
} from './store.mapper';

@Injectable()
export class StoreService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly photoService: PhotoService,
  ) {}

  async create(
    createStoreDto: CreateStoreDto,
    user: User,
    photo?: string,
  ): Promise<StoreDto> {
    const { name, description, address, lat, lng } = createStoreDto;
    const tags = await this.findOrCreateTags(createStoreDto.tags);

    const store = await this.saveWithUniqueSlug(
      name,
      undefined,
      await this.generateSlug(name),
      (slug) =>
        this.prisma.store.create({
          data: {
            name,
            slug,
            description,
            photo,
            address,
            lat,
            lng,
            author: { connect: { id: user.id } },
            tags: { connect: tags },
          },
          include: storeInclude,
        }),
    );
    return toStoreDto(store);
  }

  /**
   * The IDs of the tags with these names, creating the ones that don't exist.
   * Names match case-insensitively; a new tag is spelt as it was first sent.
   */
  private async findOrCreateTags(names: string[]): Promise<{ id: string }[]> {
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
    await this.prisma.tag.createMany({
      data: unique.map((name) => ({ name })),
      skipDuplicates: true,
    });
    return this.prisma.tag.findMany({
      where: { name: { in: unique } },
      select: { id: true },
    });
  }

  /**
   * The slug for `name`, numbered if other stores use it: `coffee-corner`, then
   * `coffee-corner-2`, `coffee-corner-3`... One more than the highest number in
   * use, so a number freed by a deleted store isn't handed out while a higher
   * one is still taken.
   */
  private async generateSlug(name: string, excludeId?: string) {
    const base = slug(name);
    const stores = await this.prisma.store.findMany({
      where: {
        OR: [{ slug: base }, { slug: { startsWith: `${base}-` } }],
        ...(excludeId && { id: { not: excludeId } }),
      },
      select: { slug: true },
    });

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
   * Runs `save` with `slug`, choosing the slug again from `name` if another
   * request took it in the meantime (the slug column is unique). An undefined
   * slug leaves the store's slug as it is.
   */
  private async saveWithUniqueSlug<T>(
    name: string,
    excludeId: string | undefined,
    slug: string | undefined,
    save: (slug: string | undefined) => Promise<T>,
    attempts = 3,
  ): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await save(slug);
      } catch (error) {
        // Without a new slug, the violation isn't about the slug.
        if (
          !isUniqueViolation(error) ||
          slug === undefined ||
          attempt >= attempts
        ) {
          throw error;
        }
        slug = await this.generateSlug(name, excludeId);
      }
    }
  }

  async findAll(page = 1): Promise<PageStoresDto> {
    if (page < 1) {
      throw new BadRequestException('page must be 1 or greater');
    }
    const limit = 4;
    const skip = page * limit - limit;

    const [stores, count] = await Promise.all([
      this.prisma.store.findMany({
        skip,
        take: limit,
        orderBy: { created: 'desc' },
        include: storeInclude,
      }),
      this.prisma.store.count(),
    ]);

    const pages = Math.ceil(count / limit);

    // Page 1 of an empty list is fine; any later page with no stores is not.
    if (!stores.length && skip) {
      throw new BadRequestException(`No such page ${page}`);
    }
    return {
      data: stores.map(toStoreDto),
      paging: {
        page,
        pages,
        count,
      },
    };
  }

  /** Top 8 stores by average rating, counting only stores with 2+ reviews. */
  async findTop(): Promise<TopStoreDto[]> {
    const ratings = await this.prisma.review.groupBy({
      by: ['storeId'],
      _avg: { rating: true },
      _count: { _all: true },
      having: { storeId: { _count: { gte: 2 } } },
      orderBy: { _avg: { rating: 'desc' } },
      take: 8,
    });

    const stores = await this.findByIds(ratings.map((r) => r.storeId));
    return ratings.map((r, i) => ({
      ...stores[i],
      averageRating: r._avg.rating,
      reviewCount: r._count._all,
    }));
  }

  /**
   * Full-text search on name (ranked higher) and description, up to 5 results.
   * Each word also matches as a prefix ("coff" finds "coffee"), for type-ahead.
   */
  async search(q: string): Promise<StoreDto[]> {
    // Split on anything but letters and digits, as Postgres does ("o'brien" →
    // "o", "brien"), so user input can't break to_tsquery syntax.
    const words = q.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    if (!words.length) {
      return [];
    }
    const query = words.map((word) => `${word}:*`).join(' & ');

    const vector = Prisma.sql`setweight(to_tsvector('english', name), 'A') || setweight(to_tsvector('english', description), 'B')`;
    const tsquery = Prisma.sql`to_tsquery('english', ${query})`;
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM store
      WHERE ${vector} @@ ${tsquery}
      ORDER BY ts_rank(${vector}, ${tsquery}) DESC
      LIMIT 5`;
    return this.findByIds(rows.map((row) => row.id));
  }

  /**
   * Up to 10 stores within 10 km of the given point, closest first. Uses PostGIS
   * like learn-node's Mongo $near query, so the spatial index is used.
   */
  async findNear(lat: number, lng: number): Promise<StoreDto[]> {
    // ST_MakePoint takes (x, y) = (lng, lat). Geography distances are in meters.
    const origin = Prisma.sql`ST_SetSRID(ST_MakePoint(${lng}::float8, ${lat}::float8), 4326)::geography`;
    const maxDistanceMeters = 10_000;
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM store
      WHERE ST_DWithin(coordinates, ${origin}, ${maxDistanceMeters}::float8)
      ORDER BY ST_Distance(coordinates, ${origin})
      LIMIT 10`;
    return this.findByIds(rows.map((row) => row.id));
  }

  /** The stores with these IDs, in the same order. */
  private async findByIds(ids: string[]): Promise<StoreDto[]> {
    if (!ids.length) {
      return [];
    }
    const stores = await this.prisma.store.findMany({
      where: { id: { in: ids } },
      include: storeInclude,
    });
    const byId = new Map(stores.map((store) => [store.id, store]));
    return ids.map((id) => toStoreDto(byId.get(id)));
  }

  async findByTag(tag?: string): Promise<TagsPageDto> {
    const [tags, stores] = await Promise.all([
      this.getTagsList(),
      this.prisma.store.findMany({
        // Each store still lists all its tags, not only the one filtered on.
        where: tag ? { tags: { some: { name: tag } } } : {},
        orderBy: { created: 'desc' },
        include: storeInclude,
      }),
    ]);
    return { tags, tag, stores: stores.map(toStoreDto) };
  }

  /** Every tag that a store uses, most used first. */
  private async getTagsList(): Promise<TagCountDto[]> {
    const tags = await this.prisma.tag.findMany({
      where: { stores: { some: {} } },
      select: { name: true, _count: { select: { stores: true } } },
      orderBy: [{ stores: { _count: 'desc' } }, { name: 'asc' }],
    });
    return tags.map((tag) => ({ name: tag.name, count: tag._count.stores }));
  }

  async findOne(id: string): Promise<StoreDetailsDto> {
    const store = await this.prisma.store.findUnique({
      where: { id },
      include: storeDetailsInclude,
    });
    if (!store) {
      throw new NotFoundException(`Store ${id} not found`);
    }
    return toStoreDetailsDto(store);
  }

  async ensureExists(id: string): Promise<void> {
    if (!(await this.prisma.store.count({ where: { id } }))) {
      throw new NotFoundException(`Store ${id} not found`);
    }
  }

  async findBySlug(slug: string): Promise<StoreDetailsDto> {
    const store = await this.prisma.store.findUnique({
      where: { slug },
      include: storeDetailsInclude,
    });
    if (!store) {
      throw new NotFoundException(`Store '${slug}' not found`);
    }
    return toStoreDetailsDto(store);
  }

  async update(
    id: string,
    updateStoreDto: UpdateStoreDto,
    user: User,
    file?: Express.Multer.File,
  ): Promise<StoreDto> {
    const { name, description, address, lat, lng, tags } = updateStoreDto;
    if ((lat === undefined) !== (lng === undefined)) {
      throw new BadRequestException('lat and lng must be sent together');
    }

    const store = await this.findOwnedStore(id, user);

    const data: Prisma.StoreUpdateInput = { description, address, lat, lng };
    const nameChanged = name !== undefined && name !== store.name;
    if (nameChanged) {
      data.name = name;
    }
    if (tags !== undefined) {
      data.tags = { set: await this.findOrCreateTags(tags) };
    }
    // Upload only after the ownership check so rejected requests leave no files behind.
    const photo = await this.photoService.resizeAndUpload(file);
    if (photo) {
      data.photo = photo;
    }

    let saved: StoreWithRelations;
    try {
      saved = await this.saveWithUniqueSlug(
        name,
        id,
        nameChanged ? await this.generateSlug(name, id) : undefined,
        (slug) =>
          this.prisma.store.update({
            where: { id },
            data: { ...data, slug },
            include: storeInclude,
          }),
      );
    } catch (error) {
      await this.photoService.delete(photo);
      throw error;
    }
    if (photo) {
      await this.photoService.delete(store.photo);
    }
    return toStoreDto(saved);
  }

  async remove(id: string, user: User): Promise<void> {
    const { photo } = await this.findOwnedStore(id, user);
    await this.prisma.store.delete({ where: { id } });
    await this.photoService.delete(photo);
  }

  private async findOwnedStore(id: string, user: User) {
    const store = await this.prisma.store.findUnique({
      where: { id },
      select: { name: true, photo: true, authorId: true },
    });
    if (!store) {
      throw new NotFoundException(`Store ${id} not found`);
    }
    if (store.authorId !== user.id) {
      throw new ForbiddenException('Only the author can modify this store');
    }
    return store;
  }
}
