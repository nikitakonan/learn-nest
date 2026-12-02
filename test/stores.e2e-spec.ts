import jimp from 'jimp';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Review } from '../src/review/entities/review.entity';
import { Tag } from '../src/store/entities/tag.entity';
import {
  auth,
  createStore,
  newUser,
  photoPng,
  places,
  postReview,
  postStore,
  seedTags,
} from './utils/fixtures';
import { createTestApp, TestApp } from './utils/test-app';

const missingId = '00000000-0000-4000-8000-000000000000';

/** A valid 1×1 WebP image: an image type that jimp can't read. */
const webp = Buffer.from(
  'UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==',
  'base64',
);

describe('Stores (e2e)', () => {
  let testApp: TestApp;
  let author: Awaited<ReturnType<typeof newUser>>;
  let otherUser: Awaited<ReturnType<typeof newUser>>;
  const uploads = () => process.env.UPLOADS_FOLDER;

  beforeAll(async () => {
    testApp = await createTestApp();
  });

  beforeEach(async () => {
    await testApp.reset();
    await seedTags(testApp, ['Wifi', 'Open Late', 'Vegan', 'Licensed']);
    author = await newUser(testApp, 'Author');
    otherUser = await newUser(testApp, 'Other');
  });

  afterAll(async () => {
    await testApp.close();
  });

  describe('POST /stores', () => {
    it('creates a store with a resized photo, its tags and [lng, lat]', async () => {
      const { body } = await postStore(testApp, author.token, {
        tags: 'Wifi, Open Late',
      }).expect(201);

      expect(body).toMatchObject({
        id: expect.any(String),
        name: 'Coffee Corner',
        slug: 'coffee-corner',
        location: {
          address: '1 Main St',
          coordinates: [places.hamilton.lng, places.hamilton.lat],
        },
        author: { id: author.id, name: 'Author' },
      });
      expect(body.tags.map((tag) => tag.name).sort()).toEqual([
        'Open Late',
        'Wifi',
      ]);

      const photo = await jimp.read(join(uploads(), body.photo));
      expect(photo.getWidth()).toBe(800);
      expect(photo.getHeight()).toBe(400);
    });

    it("never returns the author's password hash", async () => {
      const { body } = await postStore(testApp, author.token).expect(201);

      expect(body.author).not.toHaveProperty('password');
      expect(body.author).not.toHaveProperty('resetPasswordToken');
    });

    describe('tags', () => {
      const tagNames = (body: { tags: { name: string }[] }) =>
        body.tags.map((tag) => tag.name).sort();
      /** The tags whose names match `name`, ignoring case. */
      const tagsNamed = (name: string) =>
        testApp.dataSource
          .getRepository(Tag)
          .createQueryBuilder('tag')
          .where('lower(tag.name) = lower(:name)', { name })
          .getMany();

      // Known gap, backlog #13: unknown tags are dropped today, and names match
      // case-sensitively. Remove `.fails` with the fix.
      it.fails('creates tags that do not exist yet', async () => {
        const { body } = await postStore(testApp, author.token, {
          tags: 'Wifi,Made Up',
        }).expect(201);

        expect(tagNames(body)).toEqual(['Made Up', 'Wifi']);
        const tags = await testApp.http().get('/tags').expect(200);
        expect(tags.body.tags).toContainEqual({ name: 'Made Up', count: 1 });
      });

      it.fails(
        'reuses an existing tag whatever its case, keeping its spelling',
        async () => {
          const { body } = await postStore(testApp, author.token, {
            tags: 'wifi,OPEN LATE',
          }).expect(201);

          expect(tagNames(body)).toEqual(['Open Late', 'Wifi']);
          expect(await tagsNamed('wifi')).toHaveLength(1);
        },
      );

      it.fails(
        'links a tag repeated in one request once, spelt as first sent',
        async () => {
          const { body } = await postStore(testApp, author.token, {
            tags: 'Board Games, board games, BOARD GAMES',
          }).expect(201);

          expect(tagNames(body)).toEqual(['Board Games']);
          expect(await tagsNamed('board games')).toHaveLength(1);
        },
      );

      it.fails(
        'creates a new tag once when two stores add it at the same time',
        async () => {
          const responses = await Promise.all(
            ['First', 'Second'].map((name) =>
              postStore(testApp, author.token, { name, tags: 'Brand New' }),
            ),
          );

          for (const res of responses) {
            expect(res.status).toBe(201);
            expect(tagNames(res.body)).toEqual(['Brand New']);
          }
          expect(await tagsNamed('brand new')).toHaveLength(1);
        },
      );

      it.fails('creates missing tags on PATCH /stores/:id too', async () => {
        const store = await createStore(testApp, author.token);

        const { body } = await testApp
          .http()
          .patch(`/stores/${store.id}`)
          .set(auth(author.token))
          .send({ tags: ['vegan', 'Dog Friendly'] })
          .expect(200);

        expect(tagNames(body)).toEqual(['Dog Friendly', 'Vegan']);
      });
    });

    describe('slugs', () => {
      it('numbers the slug of a store with an existing name', async () => {
        await createStore(testApp, author.token);
        const second = await createStore(testApp, otherUser.token);

        expect(second.slug).toBe('coffee-corner-2');
      });

      // Known bug, backlog #9: the count of matching slugs is 1 again, so the
      // new store gets coffee-corner-2 and the save fails with 500. Remove
      // `.fails` with the fix.
      it.fails(
        'does not reuse a number that is still taken after a delete',
        async () => {
          const first = await createStore(testApp, author.token);
          const second = await createStore(testApp, author.token);
          expect(second.slug).toBe('coffee-corner-2');
          await testApp
            .http()
            .delete(`/stores/${first.id}`)
            .set(auth(author.token))
            .expect(200);

          const third = await createStore(testApp, author.token);

          expect(third.slug).not.toBe('coffee-corner-2');
          const { body } = await testApp
            .http()
            .get(`/stores/slug/${third.slug}`)
            .expect(200);
          expect(body.id).toBe(third.id);
        },
      );

      // Known bug, backlog #9: `tea` matches `green-tea-house` as a substring,
      // so the store gets tea-2. Remove `.fails` with the fix.
      it.fails(
        'ignores other slugs that merely contain the new one',
        async () => {
          await createStore(testApp, author.token, { name: 'Green Tea House' });

          const store = await createStore(testApp, author.token, {
            name: 'Tea',
          });

          expect(store.slug).toBe('tea');
        },
      );
    });

    it('requires login', async () => {
      await testApp
        .http()
        .post('/stores')
        .field('name', 'Coffee Corner')
        .expect(401);
    });

    /** Checks that a rejected POST /stores saved no store and no photo. */
    const expectNothingSaved = async (filesBefore: string[]) => {
      await expect(readdir(uploads())).resolves.toEqual(filesBefore);
      const { body } = await testApp.http().get('/stores').expect(200);
      expect(body.paging.count).toBe(0);
    };

    it('requires a photo', async () => {
      const filesBefore = await readdir(uploads());

      const { body } = await postStore(testApp, author.token, {}, null).expect(
        400,
      );

      expect(body.message).toBe('File is required');
      await expectNothingSaved(filesBefore);
    });

    it.each([
      ['a text file', { buffer: Buffer.from('hello'), filename: 'notes.txt' }],
      [
        'a text file named and sent as a PNG',
        {
          buffer: Buffer.from('hello'),
          filename: 'photo.png',
          contentType: 'image/png',
        },
      ],
    ])('rejects %s and saves nothing', async (_, photo) => {
      const filesBefore = await readdir(uploads());

      const { body } = await postStore(testApp, author.token, {}, photo).expect(
        400,
      );

      expect(body.message).toMatch(/^Validation failed \(.*image\/\*\)$/);
      await expectNothingSaved(filesBefore);
    });

    // Known bug, backlog #18: these return 500. Remove `.fails` with the fix.
    it.fails.each([
      [
        // Starts like a PNG, so its type is detected, but can't be decoded.
        'a truncated PNG',
        { buffer: photoPng.subarray(0, 64), filename: 'photo.png' },
      ],
      [
        'a WebP image, which jimp cannot read',
        { buffer: webp, filename: 'photo.webp' },
      ],
    ])('rejects %s with 400 and saves nothing', async (_, photo) => {
      const filesBefore = await readdir(uploads());

      await postStore(testApp, author.token, {}, photo).expect(400);

      await expectNothingSaved(filesBefore);
    });

    // Known bug, backlog #18: the file is named after the declared type
    // (.x-anything). Remove `.fails` with the fix.
    it.fails(
      'saves a PNG as .png whatever type the client declares',
      async () => {
        const { body } = await postStore(
          testApp,
          author.token,
          {},
          {
            buffer: photoPng,
            filename: 'photo',
            contentType: 'image/x-anything',
          },
        ).expect(201);

        expect(body.photo).toMatch(/\.png$/);
        const photo = await jimp.read(join(uploads(), body.photo));
        expect(photo.getMIME()).toBe(jimp.MIME_PNG);
      },
    );

    it.each([
      ['lat out of range', { lat: 91 }],
      ['lng that is not a number', { lng: 'west' }],
      ['no tags', { tags: ' , ' }],
      ['an empty name', { name: '' }],
    ])('rejects %s and saves no store or photo', async (_, fields) => {
      const filesBefore = await readdir(uploads());

      await postStore(testApp, author.token, fields).expect(400);

      // Validation runs before the upload, so no file was written.
      await expect(readdir(uploads())).resolves.toEqual(filesBefore);
      const { body } = await testApp.http().get('/stores').expect(200);
      expect(body.paging.count).toBe(0);
    });

    it('rejects unknown fields', async () => {
      const { body } = await testApp
        .http()
        .post('/stores')
        .set(auth(author.token))
        .field('name', 'Coffee Corner')
        .field('description', 'x')
        .field('address', '1 Main St')
        .field('lat', '43')
        .field('lng', '-79')
        .field('tags', 'Wifi')
        .field('featured', 'true')
        .attach('photo', Buffer.from(''), 'photo.png')
        .expect(400);

      expect(body.message).toContain('property featured should not exist');
    });
  });

  describe('GET /stores', () => {
    it('returns an empty first page when there are no stores', async () => {
      await testApp
        .http()
        .get('/stores')
        .expect(200)
        .expect({ data: [], paging: { page: 1, pages: 0, count: 0 } });
    });

    it('pages through stores four at a time, newest first', async () => {
      for (let i = 1; i <= 5; i++) {
        await createStore(testApp, author.token, { name: `Store ${i}` });
      }

      const first = await testApp.http().get('/stores').expect(200);
      expect(first.body.paging).toEqual({ page: 1, pages: 2, count: 5 });
      expect(first.body.data.map((store) => store.name)).toEqual([
        'Store 5',
        'Store 4',
        'Store 3',
        'Store 2',
      ]);

      const second = await testApp.http().get('/stores?page=2').expect(200);
      expect(second.body.data.map((store) => store.name)).toEqual(['Store 1']);
    });

    it.each([
      ['0', 'page must not be less than 1'],
      ['-1', 'page must not be less than 1'],
      ['1.5', 'page must be an integer number'],
    ])('rejects page=%s', async (page, message) => {
      const { body } = await testApp
        .http()
        .get(`/stores?page=${page}`)
        .expect(400);

      expect(body.message).toContain(message);
    });

    it('treats an empty page as page 1', async () => {
      const { body } = await testApp.http().get('/stores?page=').expect(200);

      expect(body.paging.page).toBe(1);
    });

    it.each(['abc', '2abc'])('rejects page=%s with 400', async (page) => {
      const { body } = await testApp
        .http()
        .get(`/stores?page=${page}`)
        .expect(400);

      expect(JSON.stringify(body.message)).toMatch(/page/);
    });

    it('rejects a page past the last one', async () => {
      await createStore(testApp, author.token);

      const { body } = await testApp.http().get('/stores?page=2').expect(400);
      expect(body.message).toBe('No such page 2');
    });
  });

  describe('GET /stores/:id and /stores/slug/:slug', () => {
    it('returns the store with its reviews, newest first', async () => {
      const store = await createStore(testApp, author.token);
      await postReview(testApp, otherUser.token, store.id, {
        text: 'First',
      }).expect(201);
      await postReview(testApp, author.token, store.id, {
        text: 'Second',
      }).expect(201);

      const { body } = await testApp
        .http()
        .get(`/stores/${store.id}`)
        .expect(200);

      expect(body.reviews.map((review) => review.text)).toEqual([
        'Second',
        'First',
      ]);
      expect(body.reviews[1].author).toMatchObject({ name: 'Other' });
      expect(body.reviews[1].author).not.toHaveProperty('password');
    });

    it('finds a store by slug', async () => {
      const store = await createStore(testApp, author.token);

      const { body } = await testApp
        .http()
        .get('/stores/slug/coffee-corner')
        .expect(200);
      expect(body.id).toBe(store.id);
    });

    it('returns 404 for an unknown id or slug', async () => {
      await testApp.http().get(`/stores/${missingId}`).expect(404);
      await testApp.http().get('/stores/slug/nope').expect(404);
    });

    it('returns 400 for an id that is not a UUID', async () => {
      await testApp.http().get('/stores/123').expect(400);
    });
  });

  describe('PATCH /stores/:id', () => {
    let store: Awaited<ReturnType<typeof createStore>>;

    beforeEach(async () => {
      store = await createStore(testApp, author.token, { tags: 'Wifi' });
    });

    const patch = (token: string, id = store.id) =>
      testApp.http().patch(`/stores/${id}`).set(auth(token));

    it('lets the author update fields with JSON, keeping the rest', async () => {
      const { body } = await patch(author.token)
        .send({ name: 'Tea Time', tags: ['Vegan', 'Licensed'] })
        .expect(200);

      expect(body).toMatchObject({
        name: 'Tea Time',
        slug: 'tea-time',
        description: 'Good coffee and quiet tables',
        photo: store.photo,
        location: { address: '1 Main St' },
      });
      expect(body.tags.map((tag) => tag.name).sort()).toEqual([
        'Licensed',
        'Vegan',
      ]);
      await testApp.http().get('/stores/slug/tea-time').expect(200);
    });

    it('updates coordinates and the photo with multipart form-data', async () => {
      const { body } = await patch(author.token)
        .field('lat', String(places.toronto.lat))
        .field('lng', String(places.toronto.lng))
        .attach(
          'photo',
          await new jimp(100, 100, 0xffffffff).getBufferAsync(jimp.MIME_JPEG),
          'new.jpg',
        )
        .expect(200);

      expect(body.location.coordinates).toEqual([
        places.toronto.lng,
        places.toronto.lat,
      ]);
      expect(body.photo).not.toBe(store.photo);
      expect(body.photo).toMatch(/\.jpeg$/);
    });

    // Known gap, backlog #15: the replaced photo stays in the uploads folder.
    // Remove `.fails` with the fix.
    it.fails('deletes the old photo when a new one replaces it', async () => {
      const { body } = await patch(author.token)
        .attach('photo', photoPng, 'new.png')
        .expect(200);

      const files = await readdir(uploads());
      expect(files).toContain(body.photo);
      expect(files).not.toContain(store.photo);
    });

    it('forbids other users and leaves the store unchanged', async () => {
      await patch(otherUser.token).send({ name: 'Hijacked' }).expect(403);

      const { body } = await testApp
        .http()
        .get(`/stores/${store.id}`)
        .expect(200);
      expect(body.name).toBe('Coffee Corner');
    });

    it('rejects lat without lng', async () => {
      const { body } = await patch(author.token).send({ lat: 10 }).expect(400);

      expect(body.message).toBe('lat and lng must be sent together');
    });

    it.each([
      ['no tags', { tags: [] }, 'tags should not be empty'],
      ['an empty name', { name: '' }, 'name should not be empty'],
      ['an empty address', { address: '' }, 'address should not be empty'],
      [
        'lat out of range',
        { lat: 91, lng: 0 },
        'lat must be a latitude string or number',
      ],
    ])(
      'rejects %s and leaves the store unchanged',
      async (_, fields, message) => {
        const before = await testApp.http().get(`/stores/${store.id}`);

        const { body } = await patch(author.token).send(fields).expect(400);

        expect(body.message).toContain(message);
        const after = await testApp.http().get(`/stores/${store.id}`);
        expect(after.body).toEqual(before.body);
      },
    );

    it('rejects a new photo that is not an image and keeps the old one', async () => {
      const filesBefore = await readdir(uploads());

      await patch(author.token)
        .attach('photo', Buffer.from('hello'), 'photo.png')
        .expect(400);

      await expect(readdir(uploads())).resolves.toEqual(filesBefore);
      const { body } = await testApp.http().get(`/stores/${store.id}`);
      expect(body.photo).toBe(store.photo);
    });

    it('returns 404 for an unknown store and 401 without login', async () => {
      await patch(author.token, missingId).send({ name: 'X' }).expect(404);
      await testApp
        .http()
        .patch(`/stores/${store.id}`)
        .send({ name: 'X' })
        .expect(401);
    });
  });

  describe('DELETE /stores/:id', () => {
    it('lets the author delete the store with its reviews and hearts', async () => {
      const store = await createStore(testApp, author.token);
      await postReview(testApp, otherUser.token, store.id).expect(201);
      await testApp
        .http()
        .post(`/stores/${store.id}/heart`)
        .set(auth(otherUser.token))
        .expect(200);

      await testApp
        .http()
        .delete(`/stores/${store.id}`)
        .set(auth(author.token))
        .expect(200);

      await testApp.http().get(`/stores/${store.id}`).expect(404);
      const hearts = await testApp
        .http()
        .get('/user/hearts')
        .set(auth(otherUser.token))
        .expect(200);
      expect(hearts.body).toEqual([]);
      await expect(
        testApp.dataSource.getRepository(Review).count(),
      ).resolves.toBe(0);
    });

    // Known gap, backlog #15: the photo stays in the uploads folder. Remove
    // `.fails` with the fix.
    it.fails("deletes the store's photo", async () => {
      const store = await createStore(testApp, author.token);
      await expect(readdir(uploads())).resolves.toContain(store.photo);

      await testApp
        .http()
        .delete(`/stores/${store.id}`)
        .set(auth(author.token))
        .expect(200);

      await expect(readdir(uploads())).resolves.not.toContain(store.photo);
    });

    it('deletes the store even when its photo file is already gone', async () => {
      const store = await createStore(testApp, author.token);
      await rm(join(uploads(), store.photo));

      await testApp
        .http()
        .delete(`/stores/${store.id}`)
        .set(auth(author.token))
        .expect(200);

      await testApp.http().get(`/stores/${store.id}`).expect(404);
    });

    it('forbids other users and keeps the photo', async () => {
      const store = await createStore(testApp, author.token);

      await testApp
        .http()
        .delete(`/stores/${store.id}`)
        .set(auth(otherUser.token))
        .expect(403);
      await testApp.http().get(`/stores/${store.id}`).expect(200);
      await expect(readdir(uploads())).resolves.toContain(store.photo);
    });

    it('returns 404 for an unknown store', async () => {
      await testApp
        .http()
        .delete(`/stores/${missingId}`)
        .set(auth(author.token))
        .expect(404);
    });
  });

  describe('GET /stores/search', () => {
    beforeEach(async () => {
      await createStore(testApp, author.token, {
        name: 'Quiet Tea House',
        description: 'Tea, books and a little coffee',
      });
      await createStore(testApp, author.token, {
        name: 'Coffee Roasters',
        description: 'Beans roasted daily',
      });
      await createStore(testApp, author.token, {
        name: "O'Brien's Pub",
        description: 'Pints and pies',
      });
    });

    const search = (q: string) =>
      testApp.http().get('/stores/search').query({ q });

    it('ranks name matches above description matches', async () => {
      const { body } = await search('coffee').expect(200);

      expect(body.map((store) => store.name)).toEqual([
        'Coffee Roasters',
        'Quiet Tea House',
      ]);
    });

    it('matches word prefixes, for type-ahead', async () => {
      const { body } = await search('roas').expect(200);

      expect(body.map((store) => store.name)).toEqual(['Coffee Roasters']);
    });

    it('requires every word to match', async () => {
      const { body } = await search('coffee beans').expect(200);

      expect(body.map((store) => store.name)).toEqual(['Coffee Roasters']);
    });

    it.each(["o'brien", "o'brien's", 'pub & | ! (', ':*'])(
      'handles tsquery syntax in %j without an error',
      async (q) => {
        await search(q).expect(200);
      },
    );

    it("finds O'Brien's by its name", async () => {
      const { body } = await search("O'Brien").expect(200);

      expect(body.map((store) => store.name)).toEqual(["O'Brien's Pub"]);
    });

    it('returns at most five stores', async () => {
      for (let i = 0; i < 6; i++) {
        await createStore(testApp, author.token, { name: `Coffee ${i}` });
      }

      const { body } = await search('coffee').expect(200);
      expect(body).toHaveLength(5);
    });

    it('requires q', async () => {
      await testApp.http().get('/stores/search').expect(400);
      await search('').expect(400);
    });
  });

  describe('GET /stores/near', () => {
    const near = (lat: number | string, lng: number | string) =>
      testApp.http().get('/stores/near').query({ lat, lng });

    it('returns stores within 10 km, closest first', async () => {
      await createStore(testApp, author.token, {
        name: 'Five km',
        ...places.fartherAway,
      });
      await createStore(testApp, author.token, {
        name: 'Toronto',
        ...places.toronto,
      });
      await createStore(testApp, author.token, {
        name: 'Two km',
        ...places.nearby,
      });
      await createStore(testApp, author.token, {
        name: 'Right here',
        ...places.hamilton,
      });

      const { body } = await near(
        places.hamilton.lat,
        places.hamilton.lng,
      ).expect(200);

      expect(body.map((store) => store.name)).toEqual([
        'Right here',
        'Two km',
        'Five km',
      ]);
    });

    it('returns at most ten stores', async () => {
      for (let i = 0; i < 11; i++) {
        await createStore(testApp, author.token, { name: `Store ${i}` });
      }

      const { body } = await near(
        places.hamilton.lat,
        places.hamilton.lng,
      ).expect(200);
      expect(body).toHaveLength(10);
    });

    it.each([
      [91, 0],
      [0, 181],
      ['', 0],
      ['north', 0],
    ])('rejects lat=%j, lng=%j', async (lat, lng) => {
      await near(lat, lng).expect(400);
    });
  });

  describe('GET /stores/top', () => {
    it('ranks stores with at least two reviews by average rating', async () => {
      const good = await createStore(testApp, author.token, { name: 'Good' });
      const okay = await createStore(testApp, author.token, { name: 'Okay' });
      const once = await createStore(testApp, author.token, { name: 'Once' });
      await createStore(testApp, author.token, { name: 'Unreviewed' });

      for (const [store, rating] of [
        [okay, 3],
        [okay, 3],
        [okay, 4],
        [good, 5],
        [good, 4],
        [once, 5],
      ] as const) {
        await postReview(testApp, otherUser.token, store.id, {
          rating,
        }).expect(201);
      }

      const { body } = await testApp.http().get('/stores/top').expect(200);

      expect(
        body.map(({ name, averageRating, reviewCount }) => ({
          name,
          averageRating,
          reviewCount,
        })),
      ).toEqual([
        { name: 'Good', averageRating: 4.5, reviewCount: 2 },
        { name: 'Okay', averageRating: 10 / 3, reviewCount: 3 },
      ]);
    });

    it('returns an empty list without reviews', async () => {
      await createStore(testApp, author.token);

      await testApp.http().get('/stores/top').expect(200).expect([]);
    });

    it('returns at most eight stores, dropping the lowest rated', async () => {
      // Nine stores whose averages run from 1 to 5 in steps of 0.5.
      const ratings = [
        [1, 1],
        [1, 2],
        [2, 2],
        [2, 3],
        [3, 3],
        [3, 4],
        [4, 4],
        [4, 5],
        [5, 5],
      ];
      for (const [i, pair] of ratings.entries()) {
        const store = await createStore(testApp, author.token, {
          name: `Store ${i}`,
        });
        for (const rating of pair) {
          await postReview(testApp, otherUser.token, store.id, {
            rating,
          }).expect(201);
        }
      }

      const { body } = await testApp.http().get('/stores/top').expect(200);

      expect(body.map((store) => store.averageRating)).toEqual([
        5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5,
      ]);
    });
  });

  describe('GET /tags', () => {
    beforeEach(async () => {
      await createStore(testApp, author.token, {
        name: 'A',
        tags: 'Wifi,Vegan',
      });
      await createStore(testApp, author.token, { name: 'B', tags: 'Wifi' });
      await createStore(testApp, author.token, {
        name: 'C',
        tags: 'Licensed',
      });
    });

    const expectedTags = [
      { name: 'Wifi', count: 2 },
      { name: 'Licensed', count: 1 },
      { name: 'Vegan', count: 1 },
    ];

    it('lists tag counts, most used first, and all stores', async () => {
      const { body } = await testApp.http().get('/tags').expect(200);

      expect(body.tags).toEqual(expectedTags);
      expect(body.tag).toBeUndefined();
      expect(body.stores.map((store) => store.name)).toEqual(['C', 'B', 'A']);
    });

    it('filters stores by tag, keeping all tags of each store', async () => {
      const { body } = await testApp.http().get('/tags/Wifi').expect(200);

      expect(body.tags).toEqual(expectedTags);
      expect(body.tag).toBe('Wifi');
      expect(body.stores.map((store) => store.name)).toEqual(['B', 'A']);
      const a = body.stores.find((store) => store.name === 'A');
      expect(a.tags.map((tag) => tag.name).sort()).toEqual(['Vegan', 'Wifi']);
    });

    // Known gap, backlog #13: the tag filter is case-sensitive. Remove `.fails`
    // with the fix.
    it.fails('matches the tag whatever its case', async () => {
      const { body } = await testApp.http().get('/tags/wifi').expect(200);

      expect(body.stores.map((store) => store.name)).toEqual(['B', 'A']);
    });

    it('returns no stores for an unused tag', async () => {
      const { body } = await testApp.http().get('/tags/Nope').expect(200);

      expect(body.stores).toEqual([]);
    });
  });
});
