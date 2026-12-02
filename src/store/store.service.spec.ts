import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '../generated/prisma/client';
import type { User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateStoreDto } from './dto/create-store.dto';
import { PhotoService } from './photo.service';
import { StoreService } from './store.service';

const uniqueViolation = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });

const author = { id: 'user-1', name: 'Jane' } as User;
const otherUser = { id: 'user-2' } as User;
const created = new Date('2026-01-01T00:00:00Z');

/** A store as Prisma returns it with `storeInclude`. */
const storeRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'store-1',
  name: 'Coffee Corner',
  slug: 'coffee-corner',
  description: 'Good coffee',
  created,
  photo: 'old.jpeg',
  address: '1 Main St',
  lng: -79.87,
  lat: 43.25,
  authorId: 'user-1',
  tags: [],
  author: { id: 'user-1', name: 'Jane' },
  ...overrides,
});

/**
 * What Prisma returns for a create or update: the stored row with the scalar
 * fields that were written. Relations in `data` (connect/set) are not applied,
 * so tests check those in the call itself.
 */
const applyWrite = (
  base: ReturnType<typeof storeRow>,
  data: Record<string, unknown>,
) =>
  storeRow({
    ...base,
    ...Object.fromEntries(
      Object.entries(data).filter(
        ([key, value]) =>
          value !== undefined && !['tags', 'author'].includes(key),
      ),
    ),
  });

const createDto: CreateStoreDto = {
  name: 'Coffee Corner',
  description: 'Good coffee',
  address: '1 Main St',
  lat: 43.25,
  lng: -79.87,
  tags: ['Wifi'],
};

type Mock = ReturnType<typeof vi.fn>;

describe('StoreService', () => {
  let service: StoreService;
  let store: Record<
    'create' | 'update' | 'delete' | 'findMany' | 'findUnique' | 'count',
    Mock
  >;
  let tag: Record<'createMany' | 'findMany', Mock>;
  let review: { groupBy: Mock };
  let queryRaw: Mock;
  let photoService: { resizeAndUpload: Mock; delete: Mock };

  /** The `where` of the slug lookup, the first store.findMany call. */
  const slugLookup = () => store.findMany.mock.calls[0][0].where;

  beforeEach(async () => {
    store = {
      create: vi.fn(async ({ data }) => applyWrite(storeRow(), data)),
      update: vi.fn(async ({ data }) => applyWrite(storeRow(), data)),
      delete: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(storeRow()),
      count: vi.fn().mockResolvedValue(0),
    };
    tag = {
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
      findMany: vi.fn().mockResolvedValue([]),
    };
    review = { groupBy: vi.fn().mockResolvedValue([]) };
    queryRaw = vi.fn().mockResolvedValue([]);
    photoService = {
      resizeAndUpload: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn().mockResolvedValue(undefined),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        StoreService,
        {
          provide: PrismaService,
          useValue: { store, tag, review, $queryRaw: queryRaw },
        },
        { provide: PhotoService, useValue: photoService },
      ],
    }).compile();

    service = moduleRef.get(StoreService);
  });

  describe('create', () => {
    it('saves the store with its author, photo, tags and coordinates', async () => {
      tag.findMany.mockResolvedValue([{ id: 'tag-1' }]);

      await service.create(createDto, author, 'photo.jpeg');

      expect(store.create.mock.calls[0][0].data).toEqual({
        name: 'Coffee Corner',
        slug: 'coffee-corner',
        description: 'Good coffee',
        photo: 'photo.jpeg',
        address: '1 Main St',
        lat: 43.25,
        lng: -79.87,
        author: { connect: { id: 'user-1' } },
        tags: { connect: [{ id: 'tag-1' }] },
      });
    });

    it('returns the store with [lng, lat] coordinates and no foreign keys', async () => {
      const result = await service.create(createDto, author, 'photo.jpeg');

      expect(result).toEqual({
        id: 'store-1',
        name: 'Coffee Corner',
        slug: 'coffee-corner',
        description: 'Good coffee',
        created,
        photo: 'photo.jpeg',
        location: { address: '1 Main St', coordinates: [-79.87, 43.25] },
        tags: [],
        author: { id: 'user-1', name: 'Jane' },
      });
    });

    it('creates missing tags, skipping existing ones, then reads them all back', async () => {
      await service.create(createDto, author);

      expect(tag.createMany).toHaveBeenCalledWith({
        data: [{ name: 'Wifi' }],
        skipDuplicates: true,
      });
      expect(tag.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { name: { in: ['Wifi'] } } }),
      );
      expect(tag.createMany.mock.invocationCallOrder[0]).toBeLessThan(
        tag.findMany.mock.invocationCallOrder[0],
      );
    });

    it('sends each tag once, spelt as it first appears', async () => {
      await service.create(
        { ...createDto, tags: ['Board Games', 'wifi', 'board games', 'WIFI'] },
        author,
      );

      expect(tag.createMany.mock.calls[0][0].data).toEqual([
        { name: 'Board Games' },
        { name: 'wifi' },
      ]);
      expect(tag.findMany.mock.calls[0][0].where.name.in).toEqual([
        'Board Games',
        'wifi',
      ]);
    });

    it.each([
      [
        'one more than the highest in use',
        ['coffee-corner', 'coffee-corner-2'],
        'coffee-corner-3',
      ],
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
      store.findMany.mockResolvedValue(taken.map((slug) => ({ slug })));

      await service.create(createDto, author);

      expect(store.create.mock.calls[0][0].data.slug).toBe(expected);
    });

    it('looks up only the slug itself and slug-<suffix>', async () => {
      await service.create(createDto, author);

      expect(slugLookup()).toEqual({
        OR: [
          { slug: 'coffee-corner' },
          { slug: { startsWith: 'coffee-corner-' } },
        ],
      });
    });

    it('chooses the slug again when another request took it', async () => {
      store.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ slug: 'coffee-corner' }]);
      store.create.mockRejectedValueOnce(uniqueViolation());

      const result = await service.create(createDto, author);

      expect(result.slug).toBe('coffee-corner-2');
      expect(store.create).toHaveBeenCalledTimes(2);
    });

    it('gives up after three unique violations', async () => {
      const error = uniqueViolation();
      store.create.mockRejectedValue(error);

      await expect(service.create(createDto, author)).rejects.toBe(error);
      expect(store.create).toHaveBeenCalledTimes(3);
    });

    it('does not retry other errors', async () => {
      store.create.mockRejectedValue(new Error('db down'));

      await expect(service.create(createDto, author)).rejects.toThrow(
        'db down',
      );
      expect(store.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('findAll', () => {
    it.each([0, -1])('rejects page %i without querying', async (page) => {
      await expect(service.findAll(page)).rejects.toThrow(
        new BadRequestException('page must be 1 or greater'),
      );
      expect(store.findMany).not.toHaveBeenCalled();
    });

    it('returns four stores per page with paging info', async () => {
      store.findMany.mockResolvedValue([storeRow(), storeRow()]);
      store.count.mockResolvedValue(9);

      const result = await service.findAll(2);

      expect(store.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 4, take: 4 }),
      );
      expect(result.data).toHaveLength(2);
      expect(result.paging).toEqual({ page: 2, pages: 3, count: 9 });
    });

    it('defaults to page 1', async () => {
      store.findMany.mockResolvedValue([storeRow()]);
      store.count.mockResolvedValue(1);

      await service.findAll();

      expect(store.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0 }),
      );
    });

    it('returns an empty first page when there are no stores', async () => {
      await expect(service.findAll(1)).resolves.toEqual({
        data: [],
        paging: { page: 1, pages: 0, count: 0 },
      });
    });

    it('rejects a page past the last one', async () => {
      store.count.mockResolvedValue(4);

      await expect(service.findAll(2)).rejects.toThrow(
        new BadRequestException('No such page 2'),
      );
    });
  });

  describe('findTop', () => {
    it('counts only stores with two or more reviews, best first, up to 8', async () => {
      await service.findTop();

      expect(review.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          by: ['storeId'],
          having: { storeId: { _count: { gte: 2 } } },
          orderBy: { _avg: { rating: 'desc' } },
          take: 8,
        }),
      );
    });

    it('keeps the rating order and adds the rating and review count', async () => {
      review.groupBy.mockResolvedValue([
        { storeId: 'store-b', _avg: { rating: 4.5 }, _count: { _all: 2 } },
        { storeId: 'store-a', _avg: { rating: 3.25 }, _count: { _all: 4 } },
      ]);
      // The second query returns stores in no particular order.
      store.findMany.mockResolvedValue([
        storeRow({ id: 'store-a' }),
        storeRow({ id: 'store-b' }),
      ]);

      const top = await service.findTop();

      expect(top.map((s) => s.id)).toEqual(['store-b', 'store-a']);
      expect(top[0]).toMatchObject({ averageRating: 4.5, reviewCount: 2 });
      expect(top[1]).toMatchObject({ averageRating: 3.25, reviewCount: 4 });
    });

    it('returns an empty list when no store has enough reviews', async () => {
      await expect(service.findTop()).resolves.toEqual([]);
      expect(store.findMany).not.toHaveBeenCalled();
    });
  });

  describe('search', () => {
    /** The values bound to the $queryRaw call's parameters. */
    const queryValues = () => queryRaw.mock.calls[0].slice(1).flatMap(values);
    const values = (value: unknown): unknown[] =>
      value instanceof Prisma.Sql ? value.values : [value];

    it.each(['', '   ', "!?'-"])(
      'returns nothing for %j without querying',
      async (q) => {
        await expect(service.search(q)).resolves.toEqual([]);
        expect(queryRaw).not.toHaveBeenCalled();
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
        await service.search(q);

        expect(queryValues()).toContain(query);
        expect(queryValues().every((value) => value === query)).toBe(true);
      },
    );

    it('returns at most five results, in rank order', async () => {
      queryRaw.mockResolvedValue([{ id: 'store-b' }, { id: 'store-a' }]);
      store.findMany.mockResolvedValue([
        storeRow({ id: 'store-a' }),
        storeRow({ id: 'store-b' }),
      ]);

      const result = await service.search('coffee');

      expect(queryRaw.mock.calls[0][0].join('')).toMatch(/LIMIT 5\s*$/);
      expect(result.map((s) => s.id)).toEqual(['store-b', 'store-a']);
    });
  });

  describe('findNear', () => {
    it('searches within 10 km of (lng, lat) and returns at most ten stores', async () => {
      await service.findNear(43.25, -79.87);

      const [strings, ...params] = queryRaw.mock.calls[0];
      const origin = params[0] as Prisma.Sql;
      // ST_MakePoint takes (x, y) = (lng, lat).
      expect(origin.values).toEqual([-79.87, 43.25]);
      expect(params).toContain(10_000);
      expect(strings.join('')).toMatch(/LIMIT 10\s*$/);
    });

    it('returns the stores closest first', async () => {
      queryRaw.mockResolvedValue([{ id: 'store-b' }, { id: 'store-a' }]);
      store.findMany.mockResolvedValue([
        storeRow({ id: 'store-a' }),
        storeRow({ id: 'store-b' }),
      ]);

      const result = await service.findNear(43.25, -79.87);

      expect(result.map((s) => s.id)).toEqual(['store-b', 'store-a']);
    });
  });

  describe('findByTag', () => {
    beforeEach(() => {
      tag.findMany.mockResolvedValue([
        { name: 'Wifi', _count: { stores: 3 } },
        { name: 'Vegan', _count: { stores: 1 } },
      ]);
      store.findMany.mockResolvedValue([storeRow()]);
    });

    it('returns all stores and tag counts when no tag is given', async () => {
      const result = await service.findByTag();

      expect(result.tags).toEqual([
        { name: 'Wifi', count: 3 },
        { name: 'Vegan', count: 1 },
      ]);
      expect(result.tag).toBeUndefined();
      expect(result.stores.map((s) => s.id)).toEqual(['store-1']);
      expect(store.findMany.mock.calls[0][0].where).toEqual({});
    });

    it('filters stores by the tag', async () => {
      const result = await service.findByTag('Wifi');

      expect(result.tag).toBe('Wifi');
      expect(store.findMany.mock.calls[0][0].where).toEqual({
        tags: { some: { name: 'Wifi' } },
      });
    });
  });

  describe('lookups', () => {
    const withReviews = () =>
      storeRow({
        reviews: [
          {
            id: 'review-1',
            text: 'Nice',
            rating: 4,
            created,
            authorId: 'user-2',
            storeId: 'store-1',
            author: { id: 'user-2', name: 'Bob' },
          },
        ],
      });

    it('findOne returns the store with its reviews', async () => {
      store.findUnique.mockResolvedValue(withReviews());

      const result = await service.findOne('store-1');

      expect(store.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'store-1' } }),
      );
      expect(result.reviews).toEqual([
        {
          id: 'review-1',
          text: 'Nice',
          rating: 4,
          created,
          author: { id: 'user-2', name: 'Bob' },
        },
      ]);
    });

    it('findOne throws NotFoundException for an unknown id', async () => {
      store.findUnique.mockResolvedValue(null);

      await expect(service.findOne('nope')).rejects.toThrow(
        new NotFoundException('Store nope not found'),
      );
    });

    it('findBySlug throws NotFoundException for an unknown slug', async () => {
      store.findUnique.mockResolvedValue(null);

      await expect(service.findBySlug('nope')).rejects.toThrow(
        new NotFoundException("Store 'nope' not found"),
      );
      expect(store.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { slug: 'nope' } }),
      );
    });

    it('ensureExists passes for an existing store', async () => {
      store.count.mockResolvedValue(1);

      await expect(service.ensureExists('store-1')).resolves.toBeUndefined();
    });

    it('ensureExists throws NotFoundException for an unknown store', async () => {
      await expect(service.ensureExists('nope')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('update', () => {
    /** The `data` of the store.update call. */
    const written = () => store.update.mock.calls[0][0].data;

    it.each([{ lat: 1 }, { lng: 1 }])(
      'rejects %j, since lat and lng must be sent together, before any lookup',
      async (dto) => {
        await expect(service.update('store-1', dto, author)).rejects.toThrow(
          new BadRequestException('lat and lng must be sent together'),
        );
        expect(store.findUnique).not.toHaveBeenCalled();
      },
    );

    it('throws NotFoundException for an unknown store', async () => {
      store.findUnique.mockResolvedValue(null);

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
      expect(store.update).not.toHaveBeenCalled();
    });

    it('regenerates the slug for a new name, ignoring the store itself', async () => {
      const result = await service.update(
        'store-1',
        { name: 'Tea Time' },
        author,
      );

      expect(result).toMatchObject({ name: 'Tea Time', slug: 'tea-time' });
      expect(slugLookup().id).toEqual({ not: 'store-1' });
    });

    it('keeps the slug when the name is unchanged', async () => {
      await service.update('store-1', { name: 'Coffee Corner' }, author);

      expect(written().slug).toBeUndefined();
      expect(written().name).toBeUndefined();
      expect(store.findMany).not.toHaveBeenCalled();
    });

    it('does not retry a unique violation when the slug is unchanged', async () => {
      const error = uniqueViolation();
      store.update.mockRejectedValue(error);

      await expect(
        service.update('store-1', { description: 'X' }, author),
      ).rejects.toBe(error);
      expect(store.update).toHaveBeenCalledTimes(1);
    });

    it('changes the address without touching the coordinates', async () => {
      const result = await service.update(
        'store-1',
        { address: '2 High St' },
        author,
      );

      expect(written()).toMatchObject({ lat: undefined, lng: undefined });
      expect(result.location).toEqual({
        address: '2 High St',
        coordinates: [-79.87, 43.25],
      });
    });

    it('stores new coordinates without touching the address', async () => {
      const result = await service.update(
        'store-1',
        { lat: 10, lng: 20 },
        author,
      );

      expect(written()).toMatchObject({ lat: 10, lng: 20, address: undefined });
      expect(result.location).toEqual({
        address: '1 Main St',
        coordinates: [20, 10],
      });
    });

    it('replaces the tags and description when they are sent', async () => {
      tag.findMany.mockResolvedValue([{ id: 'tag-2' }]);

      await service.update(
        'store-1',
        { tags: ['Vegan'], description: '' },
        author,
      );

      expect(written()).toMatchObject({
        tags: { set: [{ id: 'tag-2' }] },
        description: '',
      });
    });

    it('replaces the photo when a new one is uploaded', async () => {
      photoService.resizeAndUpload.mockResolvedValue('new.jpeg');
      const file = { buffer: Buffer.from('') } as Express.Multer.File;

      const result = await service.update('store-1', {}, author, file);

      expect(photoService.resizeAndUpload).toHaveBeenCalledWith(file);
      expect(result.photo).toBe('new.jpeg');
      expect(photoService.delete).toHaveBeenCalledWith('old.jpeg');
    });

    it('keeps the old photo and deletes the new one if saving fails', async () => {
      photoService.resizeAndUpload.mockResolvedValue('new.jpeg');
      store.update.mockRejectedValue(new Error('db down'));

      await expect(
        service.update('store-1', {}, author, {} as Express.Multer.File),
      ).rejects.toThrow('db down');

      expect(photoService.delete).toHaveBeenCalledTimes(1);
      expect(photoService.delete).toHaveBeenCalledWith('new.jpeg');
    });

    it('keeps the photo and other fields for an empty update', async () => {
      const result = await service.update('store-1', {}, author);

      expect(
        Object.values(written()).filter((value) => value !== undefined),
      ).toEqual([]);
      expect(result.photo).toBe('old.jpeg');
      expect(photoService.delete).not.toHaveBeenCalledWith('old.jpeg');
    });
  });

  describe('remove', () => {
    it("removes the author's store and then its photo", async () => {
      await service.remove('store-1', author);

      expect(store.delete).toHaveBeenCalledWith({ where: { id: 'store-1' } });
      expect(photoService.delete).toHaveBeenCalledWith('old.jpeg');
    });

    it('keeps the photo if removing the store fails', async () => {
      store.delete.mockRejectedValue(new Error('db down'));

      await expect(service.remove('store-1', author)).rejects.toThrow(
        'db down',
      );
      expect(photoService.delete).not.toHaveBeenCalled();
    });

    it('forbids other users', async () => {
      await expect(service.remove('store-1', otherUser)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      expect(store.delete).not.toHaveBeenCalled();
      expect(photoService.delete).not.toHaveBeenCalled();
    });

    it('throws NotFoundException for an unknown store', async () => {
      store.findUnique.mockResolvedValue(null);

      await expect(service.remove('nope', author)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });
});
