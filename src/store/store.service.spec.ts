import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { QueryFailedError } from 'typeorm';
import { User } from '../user/entities/user.entity';
import { CreateStoreDto } from './dto/create-store.dto';
import { Store } from './entities/store.entity';
import { Tag } from './entities/tag.entity';
import { PhotoService } from './photo.service';
import { StoreService } from './store.service';

const uniqueViolation = () =>
  new QueryFailedError(
    'INSERT ...',
    [],
    Object.assign(new Error('duplicate key'), { code: '23505' }),
  );

/**
 * A fake TypeORM query builder: every builder method returns the builder, and
 * the terminal methods resolve to the given results. These tests check the code
 * around a query (parameters, post-processing), not the SQL, which needs Postgres.
 */
const chain = (
  results: { getMany?: unknown[]; getRawMany?: unknown[] } = {},
) => {
  const qb: Record<string, ReturnType<typeof vi.fn>> = {
    getMany: vi.fn().mockResolvedValue(results.getMany ?? []),
    getRawMany: vi.fn().mockResolvedValue(results.getRawMany ?? []),
  };
  for (const method of [
    'innerJoin',
    'leftJoinAndSelect',
    'select',
    'addSelect',
    'where',
    'groupBy',
    'having',
    'orderBy',
    'addOrderBy',
    'limit',
  ]) {
    qb[method] = vi.fn(() => qb);
  }
  return qb;
};

const author = Object.assign(new User(), { id: 'user-1', name: 'Jane' });
const otherUser = Object.assign(new User(), { id: 'user-2' });

const makeStore = (overrides: Partial<Store> = {}): Store =>
  Object.assign(new Store(), {
    id: 'store-1',
    name: 'Coffee Corner',
    slug: 'coffee-corner',
    description: 'Good coffee',
    photo: 'old.jpeg',
    author,
    tags: [],
    location: { address: '1 Main St', coordinates: [-79.87, 43.25] },
    ...overrides,
  });

const createDto: CreateStoreDto = {
  name: 'Coffee Corner',
  description: 'Good coffee',
  address: '1 Main St',
  lat: 43.25,
  lng: -79.87,
  tags: ['Wifi'],
};

describe('StoreService', () => {
  let service: StoreService;
  let storeRepo: Record<string, ReturnType<typeof vi.fn>>;
  let tagRepo: {
    findBy: ReturnType<typeof vi.fn>;
    createQueryBuilder: ReturnType<typeof vi.fn>;
  };
  let tagInsert: Record<string, ReturnType<typeof vi.fn>>;
  let photoService: {
    resizeAndUpload: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    storeRepo = {
      save: vi.fn(async (store) => store),
      remove: vi.fn(),
      findBy: vi.fn().mockResolvedValue([]),
      findOne: vi.fn(),
      find: vi.fn(),
      findAndCount: vi.fn(),
      existsBy: vi.fn(),
      createQueryBuilder: vi.fn(() => chain()),
    };
    tagInsert = { execute: vi.fn().mockResolvedValue({}) };
    for (const method of ['insert', 'into', 'values', 'orIgnore']) {
      tagInsert[method] = vi.fn(() => tagInsert);
    }
    tagRepo = {
      findBy: vi.fn().mockResolvedValue([]),
      createQueryBuilder: vi.fn(() => tagInsert),
    };
    photoService = {
      resizeAndUpload: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        StoreService,
        { provide: getRepositoryToken(Store), useValue: storeRepo },
        { provide: getRepositoryToken(Tag), useValue: tagRepo },
        { provide: PhotoService, useValue: photoService },
      ],
    }).compile();

    service = moduleRef.get(StoreService);
  });

  describe('create', () => {
    it('saves the store with its author, photo, tags and [lng, lat] coordinates', async () => {
      const tags = [Object.assign(new Tag(), { id: 'tag-1', name: 'Wifi' })];
      tagRepo.findBy.mockResolvedValue(tags);

      const store = await service.create(createDto, author, 'photo.jpeg');

      expect(store).toMatchObject({
        name: 'Coffee Corner',
        slug: 'coffee-corner',
        description: 'Good coffee',
        photo: 'photo.jpeg',
        author,
        tags,
        location: { address: '1 Main St', coordinates: [-79.87, 43.25] },
      });
      expect(storeRepo.save).toHaveBeenCalledWith(store);
    });

    it('creates missing tags, ignoring conflicts, then reads them all back', async () => {
      await service.create(createDto, author);

      expect(tagInsert.values).toHaveBeenCalledWith([{ name: 'Wifi' }]);
      expect(tagInsert.orIgnore).toHaveBeenCalled();
      expect(tagInsert.execute).toHaveBeenCalled();
      const where = tagRepo.findBy.mock.calls[0][0];
      expect(where.name.type).toBe('in');
      expect(where.name.value).toEqual(['Wifi']);
      expect(tagInsert.execute.mock.invocationCallOrder[0]).toBeLessThan(
        tagRepo.findBy.mock.invocationCallOrder[0],
      );
    });

    it('sends each tag once, spelt as it first appears', async () => {
      await service.create(
        { ...createDto, tags: ['Board Games', 'wifi', 'board games', 'WIFI'] },
        author,
      );

      expect(tagInsert.values).toHaveBeenCalledWith([
        { name: 'Board Games' },
        { name: 'wifi' },
      ]);
      expect(tagRepo.findBy.mock.calls[0][0].name.value).toEqual([
        'Board Games',
        'wifi',
      ]);
    });

    it('numbers the slug when stores with that slug already exist', async () => {
      storeRepo.findBy.mockResolvedValue([
        makeStore({ slug: 'coffee-corner' }),
        makeStore({ slug: 'coffee-corner-2' }),
      ]);

      const store = await service.create(createDto, author);

      expect(store.slug).toBe('coffee-corner-3');
    });

    it.each([
      [
        'one more than the highest number, even with gaps',
        ['coffee-corner-2', 'coffee-corner-7'],
        'coffee-corner-8',
      ],
      ['the base slug when nothing uses it', [], 'coffee-corner'],
      [
        'the base slug when only longer slugs match',
        ['coffee-corner-shop', 'coffee-corner-2b', 'coffee-corner-02'],
        'coffee-corner',
      ],
    ])('numbers the slug as %s', async (_, taken, expected) => {
      storeRepo.findBy.mockResolvedValue(
        taken.map((slug) => makeStore({ slug })),
      );

      const store = await service.create(createDto, author);

      expect(store.slug).toBe(expected);
    });

    it('looks up only the slug itself and slug-<suffix>', async () => {
      await service.create(createDto, author);

      const [exact, numbered] = storeRepo.findBy.mock.calls[0][0];
      expect(exact).toEqual({ slug: 'coffee-corner' });
      expect(numbered.slug.type).toBe('like');
      expect(numbered.slug.value).toBe('coffee-corner-%');
    });

    it('chooses the slug again when another request took it', async () => {
      storeRepo.findBy
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([makeStore({ slug: 'coffee-corner' })]);
      storeRepo.save
        .mockRejectedValueOnce(uniqueViolation())
        .mockImplementation(async (store) => store);

      const store = await service.create(createDto, author);

      expect(store.slug).toBe('coffee-corner-2');
      expect(storeRepo.save).toHaveBeenCalledTimes(2);
    });

    it('gives up after three unique violations', async () => {
      const error = uniqueViolation();
      storeRepo.save.mockRejectedValue(error);

      await expect(service.create(createDto, author)).rejects.toBe(error);
      expect(storeRepo.save).toHaveBeenCalledTimes(3);
    });

    it('does not retry other errors', async () => {
      storeRepo.save.mockRejectedValue(new Error('db down'));

      await expect(service.create(createDto, author)).rejects.toThrow(
        'db down',
      );
      expect(storeRepo.save).toHaveBeenCalledTimes(1);
    });
  });

  describe('findAll', () => {
    it.each([0, -1])('rejects page %i without querying', async (page) => {
      await expect(service.findAll(page)).rejects.toThrow(
        new BadRequestException('page must be 1 or greater'),
      );
      expect(storeRepo.findAndCount).not.toHaveBeenCalled();
    });

    it('returns four stores per page with paging info', async () => {
      const stores = [makeStore(), makeStore()];
      storeRepo.findAndCount.mockResolvedValue([stores, 9]);

      const result = await service.findAll(2);

      expect(storeRepo.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 4, take: 4 }),
      );
      expect(result).toEqual({
        data: stores,
        paging: { page: 2, pages: 3, count: 9 },
      });
    });

    it('defaults to page 1', async () => {
      storeRepo.findAndCount.mockResolvedValue([[makeStore()], 1]);

      await service.findAll();

      expect(storeRepo.findAndCount).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0 }),
      );
    });

    it('returns an empty first page when there are no stores', async () => {
      storeRepo.findAndCount.mockResolvedValue([[], 0]);

      await expect(service.findAll(1)).resolves.toEqual({
        data: [],
        paging: { page: 1, pages: 0, count: 0 },
      });
    });

    it('rejects a page past the last one', async () => {
      storeRepo.findAndCount.mockResolvedValue([[], 4]);

      await expect(service.findAll(2)).rejects.toThrow(
        new BadRequestException('No such page 2'),
      );
    });
  });

  describe('findTop', () => {
    it('keeps the rating order and converts the Postgres strings to numbers', async () => {
      storeRepo.createQueryBuilder.mockReturnValue(
        chain({
          getRawMany: [
            { id: 'store-b', averageRating: '4.5000', reviewCount: '2' },
            { id: 'store-a', averageRating: '3.2500', reviewCount: '4' },
          ],
        }),
      );
      // The second query returns stores in no particular order.
      storeRepo.find.mockResolvedValue([
        makeStore({ id: 'store-a' }),
        makeStore({ id: 'store-b' }),
      ]);

      const top = await service.findTop();

      expect(top.map((store) => store.id)).toEqual(['store-b', 'store-a']);
      expect(top[0]).toMatchObject({ averageRating: 4.5, reviewCount: 2 });
      expect(top[1]).toMatchObject({ averageRating: 3.25, reviewCount: 4 });
    });

    it('returns an empty list when no store has enough reviews', async () => {
      storeRepo.find.mockResolvedValue([]);

      await expect(service.findTop()).resolves.toEqual([]);
    });
  });

  describe('search', () => {
    it.each(['', '   ', "!?'-"])(
      'returns nothing for %j without querying',
      async (q) => {
        await expect(service.search(q)).resolves.toEqual([]);
        expect(storeRepo.createQueryBuilder).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['coff', 'coff:*'],
      ['coff  shop', 'coff:* & shop:*'],
      ["o'brien", 'o:* & brien:*'],
      ['café & bar | !x', 'café:* & bar:* & x:*'],
      ["a:*) | (b ' c", 'a:* & b:* & c:*'],
    ])(
      'turns %j into the prefix query %j, dropping tsquery syntax',
      async (q, query) => {
        const qb = chain();
        storeRepo.createQueryBuilder.mockReturnValue(qb);

        await service.search(q);

        expect(qb.where).toHaveBeenCalledWith(expect.any(String), { query });
      },
    );

    it('returns at most five results', async () => {
      const stores = [makeStore()];
      const qb = chain({ getMany: stores });
      storeRepo.createQueryBuilder.mockReturnValue(qb);

      await expect(service.search('coffee')).resolves.toBe(stores);
      expect(qb.limit).toHaveBeenCalledWith(5);
    });
  });

  describe('findNear', () => {
    it('searches within 10 km and returns at most ten stores', async () => {
      const qb = chain();
      storeRepo.createQueryBuilder.mockReturnValue(qb);

      await service.findNear(43.25, -79.87);

      expect(qb.where).toHaveBeenCalledWith(expect.any(String), {
        lat: 43.25,
        lng: -79.87,
        maxDistanceMeters: 10_000,
      });
      expect(qb.limit).toHaveBeenCalledWith(10);
    });
  });

  describe('findByTag', () => {
    let storesQuery: ReturnType<typeof chain>;
    const stores = [makeStore()];

    beforeEach(() => {
      storesQuery = chain({ getMany: stores });
      const tagsQuery = chain({
        getRawMany: [
          { name: 'Wifi', count: '3' },
          { name: 'Vegan', count: '1' },
        ],
      });
      storeRepo.createQueryBuilder
        .mockReturnValueOnce(storesQuery)
        .mockReturnValueOnce(tagsQuery);
    });

    it('returns all stores and tag counts as numbers when no tag is given', async () => {
      await expect(service.findByTag()).resolves.toEqual({
        tags: [
          { name: 'Wifi', count: 3 },
          { name: 'Vegan', count: 1 },
        ],
        tag: undefined,
        stores,
      });
      expect(storesQuery.innerJoin).not.toHaveBeenCalled();
    });

    it('filters stores by the tag through a separate join', async () => {
      const result = await service.findByTag('Wifi');

      expect(result.tag).toBe('Wifi');
      expect(storesQuery.innerJoin).toHaveBeenCalledWith(
        'store.tags',
        'filterTag',
        expect.any(String),
        { tag: 'Wifi' },
      );
    });
  });

  describe('lookups', () => {
    it('findOne returns the store with its details', async () => {
      const store = makeStore();
      storeRepo.findOne.mockResolvedValue(store);

      await expect(service.findOne('store-1')).resolves.toBe(store);
      expect(storeRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'store-1' } }),
      );
    });

    it('findOne throws NotFoundException for an unknown id', async () => {
      storeRepo.findOne.mockResolvedValue(null);

      await expect(service.findOne('nope')).rejects.toThrow(
        new NotFoundException('Store nope not found'),
      );
    });

    it('findBySlug throws NotFoundException for an unknown slug', async () => {
      storeRepo.findOne.mockResolvedValue(null);

      await expect(service.findBySlug('nope')).rejects.toThrow(
        new NotFoundException("Store 'nope' not found"),
      );
      expect(storeRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { slug: 'nope' } }),
      );
    });

    it('ensureExists passes for an existing store', async () => {
      storeRepo.existsBy.mockResolvedValue(true);

      await expect(service.ensureExists('store-1')).resolves.toBeUndefined();
    });

    it('ensureExists throws NotFoundException for an unknown store', async () => {
      storeRepo.existsBy.mockResolvedValue(false);

      await expect(service.ensureExists('nope')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('update', () => {
    beforeEach(() => {
      storeRepo.findOne.mockResolvedValue(makeStore());
    });

    it.each([{ lat: 1 }, { lng: 1 }])(
      'rejects %j, since lat and lng must be sent together, before any lookup',
      async (dto) => {
        await expect(service.update('store-1', dto, author)).rejects.toThrow(
          new BadRequestException('lat and lng must be sent together'),
        );
        expect(storeRepo.findOne).not.toHaveBeenCalled();
      },
    );

    it('throws NotFoundException for an unknown store', async () => {
      storeRepo.findOne.mockResolvedValue(null);

      await expect(
        service.update('nope', { name: 'X' }, author),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('forbids other users and uploads no photo for them', async () => {
      const file = { buffer: Buffer.from('') } as Express.Multer.File;

      await expect(
        service.update('store-1', { name: 'X' }, otherUser, file),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(photoService.resizeAndUpload).not.toHaveBeenCalled();
      expect(storeRepo.save).not.toHaveBeenCalled();
    });

    it('forbids everyone when the store has no author', async () => {
      storeRepo.findOne.mockResolvedValue(makeStore({ author: null }));

      await expect(
        service.update('store-1', { name: 'X' }, author),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('regenerates the slug for a new name, ignoring the store itself', async () => {
      const store = await service.update(
        'store-1',
        { name: 'Tea Time' },
        author,
      );

      expect(store).toMatchObject({ name: 'Tea Time', slug: 'tea-time' });
      for (const where of storeRepo.findBy.mock.calls[0][0]) {
        expect(where.id.type).toBe('not');
        expect(where.id.value).toBe('store-1');
      }
    });

    it('keeps the slug when the name is unchanged', async () => {
      const store = await service.update(
        'store-1',
        { name: 'Coffee Corner' },
        author,
      );

      expect(store.slug).toBe('coffee-corner');
      expect(storeRepo.findBy).not.toHaveBeenCalled();
    });

    it('changes the address without touching the coordinates', async () => {
      const store = await service.update(
        'store-1',
        { address: '2 High St' },
        author,
      );

      expect(store.location).toEqual({
        address: '2 High St',
        coordinates: [-79.87, 43.25],
      });
    });

    it('stores new coordinates as [lng, lat] without touching the address', async () => {
      const store = await service.update(
        'store-1',
        { lat: 10, lng: 20 },
        author,
      );

      expect(store.location).toEqual({
        address: '1 Main St',
        coordinates: [20, 10],
      });
    });

    it('replaces the tags and description when they are sent', async () => {
      const tags = [Object.assign(new Tag(), { id: 'tag-2', name: 'Vegan' })];
      tagRepo.findBy.mockResolvedValue(tags);

      const store = await service.update(
        'store-1',
        { tags: ['Vegan'], description: '' },
        author,
      );

      expect(store.tags).toBe(tags);
      expect(store.description).toBe('');
    });

    it('replaces the photo when a new one is uploaded', async () => {
      photoService.resizeAndUpload.mockResolvedValue('new.jpeg');
      const file = { buffer: Buffer.from('') } as Express.Multer.File;

      const store = await service.update('store-1', {}, author, file);

      expect(photoService.resizeAndUpload).toHaveBeenCalledWith(file);
      expect(store.photo).toBe('new.jpeg');
      expect(photoService.delete).toHaveBeenCalledWith(makeStore().photo);
    });

    it('keeps the old photo and deletes the new one if saving fails', async () => {
      photoService.resizeAndUpload.mockResolvedValue('new.jpeg');
      storeRepo.save.mockRejectedValue(new Error('db down'));

      await expect(
        service.update('store-1', {}, author, {} as Express.Multer.File),
      ).rejects.toThrow('db down');

      expect(photoService.delete).toHaveBeenCalledTimes(1);
      expect(photoService.delete).toHaveBeenCalledWith('new.jpeg');
    });

    it('keeps the photo and other fields for an empty update', async () => {
      const store = await service.update('store-1', {}, author);

      expect(store).toEqual(makeStore());
      expect(storeRepo.save).toHaveBeenCalledWith(store);
      expect(photoService.delete).not.toHaveBeenCalledWith(store.photo);
    });
  });

  describe('remove', () => {
    it("removes the author's store", async () => {
      const store = makeStore();
      storeRepo.findOne.mockResolvedValue(store);

      await service.remove('store-1', author);

      expect(storeRepo.remove).toHaveBeenCalledWith(store);
      expect(photoService.delete).toHaveBeenCalledWith(makeStore().photo);
    });

    it('keeps the photo if removing the store fails', async () => {
      storeRepo.findOne.mockResolvedValue(makeStore());
      storeRepo.remove.mockRejectedValue(new Error('db down'));

      await expect(service.remove('store-1', author)).rejects.toThrow(
        'db down',
      );
      expect(photoService.delete).not.toHaveBeenCalled();
    });

    it('forbids other users', async () => {
      storeRepo.findOne.mockResolvedValue(makeStore());

      await expect(service.remove('store-1', otherUser)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(storeRepo.remove).not.toHaveBeenCalled();
      expect(photoService.delete).not.toHaveBeenCalled();
    });

    it('throws NotFoundException for an unknown store', async () => {
      storeRepo.findOne.mockResolvedValue(null);

      await expect(service.remove('nope', author)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });
});
