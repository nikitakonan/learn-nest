import jimp from 'jimp';
import { readdir } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import type { Test } from 'supertest';
import { Review } from '../src/review/entities/review.entity';
import { User } from '../src/user/entities/user.entity';
import {
  auth,
  createStore,
  newUser,
  photoPng,
  postReview,
  postStore,
  seedTags,
} from './utils/fixtures';
import { createTestApp, TestApp } from './utils/test-app';

/*
 * The limits in backlog #14. Each limit has a test that a value at the limit is
 * accepted, and one that a value just over it is rejected without saving
 * anything. The rejections that don't happen yet are marked `it.fails`; remove
 * `.fails` with the fix.
 */

const MB = 1024 * 1024;

/** A string of `length` characters. */
const chars = (length: number, char = 'a') => char.repeat(length);

/** A valid email address of exactly `length` characters (at least 70). */
const emailOfLength = (length: number) => {
  // isEmail allows at most 64 characters before the @ and 63 per domain label.
  const local = chars(64);
  const domainLength = length - local.length - 1;
  let domain = 'com';
  while (domain.length < domainLength) {
    const label = Math.min(63, domainLength - domain.length - 1);
    domain = `${chars(label, 'b')}.${domain}`;
  }
  return `${local}@${domain}`;
};

/** A PNG chunk: length, type, data and CRC. */
const pngChunk = (type: string, data: Buffer) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, crc]);
};

/**
 * A valid black-and-white PNG of the given size. It compresses to a few
 * kilobytes, however many pixels it has.
 */
const blankPng = (width: number, height: number) => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 1; // bit depth
  header[9] = 0; // greyscale
  // Each row is a filter byte (0, none) and one bit per pixel.
  const row = Buffer.alloc(1 + Math.ceil(width / 8));
  const pixels = deflateSync(Buffer.concat(Array(height).fill(row)));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', pixels),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
};

/**
 * `photoPng` padded to exactly `size` bytes with a private chunk before IEND,
 * which decoders skip.
 */
const pngOfSize = (size: number) => {
  // IEND is the last 12 bytes; a chunk adds 12 bytes to its data.
  const padding = pngChunk('paDd', Buffer.alloc(size - photoPng.length - 12));
  return Buffer.concat([
    photoPng.subarray(0, -12),
    padding,
    photoPng.subarray(-12),
  ]);
};

const tooLong = (field: string, max: number) =>
  `${field} must be shorter than or equal to ${max} characters`;

describe('Limits (e2e)', () => {
  let testApp: TestApp;
  let author: Awaited<ReturnType<typeof newUser>>;
  const uploads = () => process.env.UPLOADS_FOLDER;

  beforeAll(async () => {
    testApp = await createTestApp();
  });

  beforeEach(async () => {
    await testApp.reset();
    await seedTags(testApp, ['Wifi']);
    author = await newUser(testApp, 'Author');
  });

  afterAll(async () => {
    await testApp.close();
  });

  /** Checks that a rejected POST /stores saved no store and no photo. */
  const expectNoStoreSaved = async (filesBefore: string[]) => {
    await expect(readdir(uploads())).resolves.toEqual(filesBefore);
    const { body } = await testApp.http().get('/stores').expect(200);
    expect(body.paging.count).toBe(0);
  };

  describe('store fields', () => {
    const tagNames = (count: number) =>
      Array.from({ length: count }, (_, i) => `Tag ${i + 1}`);

    beforeEach(async () => {
      // The tags exist, so these tests don't depend on backlog #13.
      await seedTags(testApp, [
        ...tagNames(11),
        chars(30, 't'),
        chars(31, 't'),
      ]);
    });

    const fields: [
      string,
      number,
      (n: number) => Record<string, string>,
      string,
    ][] = [
      ['name', 100, (n) => ({ name: chars(n) }), tooLong('name', 100)],
      ['address', 200, (n) => ({ address: chars(n) }), tooLong('address', 200)],
      [
        'description',
        2000,
        (n) => ({ description: chars(n) }),
        tooLong('description', 2000),
      ],
      [
        'tag name',
        30,
        (n) => ({ tags: chars(n, 't') }),
        'each value in tags must be shorter than or equal to 30 characters',
      ],
      [
        'number of tags',
        10,
        (n) => ({ tags: tagNames(n).join(',') }),
        'tags must contain no more than 10 elements',
      ],
    ];

    it.each(fields)(
      'POST /stores accepts a %s of %i',
      async (_, max, values) => {
        await postStore(testApp, author.token, values(max)).expect(201);

        const { body } = await testApp.http().get('/stores').expect(200);
        expect(body.paging.count).toBe(1);
      },
    );

    it.fails.each(fields)(
      'POST /stores rejects a %s over %i and saves nothing',
      async (_, max, values, message) => {
        const filesBefore = await readdir(uploads());

        const { body } = await postStore(
          testApp,
          author.token,
          values(max + 1),
        ).expect(400);

        expect(body.message).toContain(message);
        await expectNoStoreSaved(filesBefore);
      },
    );

    it.fails.each([
      ['a name over 100', { name: chars(101) }, tooLong('name', 100)],
      [
        'more than 10 tags',
        { tags: tagNames(11) },
        'tags must contain no more than 10 elements',
      ],
    ])(
      'PATCH /stores/:id rejects %s and leaves the store unchanged',
      async (_, fields, message) => {
        const store = await createStore(testApp, author.token);
        const before = await testApp.http().get(`/stores/${store.id}`);

        const { body } = await testApp
          .http()
          .patch(`/stores/${store.id}`)
          .set(auth(author.token))
          .send(fields)
          .expect(400);

        expect(body.message).toContain(message);
        const after = await testApp.http().get(`/stores/${store.id}`);
        expect(after.body).toEqual(before.body);
      },
    );
  });

  describe('photos', () => {
    const photo = (buffer: Buffer, filename = 'photo.png') => ({
      buffer,
      filename,
    });

    it('accepts a photo of exactly 5 MB', async () => {
      const buffer = pngOfSize(5 * MB);
      expect(buffer.length).toBe(5 * MB);

      await postStore(testApp, author.token, {}, photo(buffer)).expect(201);
    });

    it.fails(
      'rejects a photo over 5 MB with 413 and saves nothing',
      async () => {
        const filesBefore = await readdir(uploads());

        await postStore(
          testApp,
          author.token,
          {},
          photo(pngOfSize(5 * MB + 1)),
        ).expect(413);

        await expectNoStoreSaved(filesBefore);
      },
    );

    it.fails(
      'rejects a new photo over 5 MB on PATCH and keeps the old one',
      async () => {
        const store = await createStore(testApp, author.token);
        const filesBefore = await readdir(uploads());

        await testApp
          .http()
          .patch(`/stores/${store.id}`)
          .set(auth(author.token))
          .attach('photo', pngOfSize(5 * MB + 1), 'photo.png')
          .expect(413);

        await expect(readdir(uploads())).resolves.toEqual(filesBefore);
        const { body } = await testApp.http().get(`/stores/${store.id}`);
        expect(body.photo).toBe(store.photo);
      },
    );

    // jimp decodes the whole image into memory, 4 bytes per pixel.
    it('accepts a photo of 25 megapixels', async () => {
      await postStore(
        testApp,
        author.token,
        {},
        photo(blankPng(5000, 5000)),
      ).expect(201);
    }, 60_000);

    it.fails(
      'rejects a photo over 25 megapixels, however small the file',
      async () => {
        const buffer = blankPng(5001, 5000);
        expect(buffer.length).toBeLessThan(MB);
        const filesBefore = await readdir(uploads());

        await postStore(testApp, author.token, {}, photo(buffer)).expect(400);

        await expectNoStoreSaved(filesBefore);
      },
      60_000,
    );

    it.fails.each([
      ['GIF', jimp.MIME_GIF, 'photo.gif'],
      ['BMP', jimp.MIME_BMP, 'photo.bmp'],
    ])(
      'rejects a %s image, which jimp reads but item 14 excludes',
      async (_, mime, filename) => {
        const buffer = await new jimp(10, 10, 0xff0000ff).getBufferAsync(mime);
        const filesBefore = await readdir(uploads());

        await postStore(
          testApp,
          author.token,
          {},
          photo(buffer, filename),
        ).expect(400);

        await expectNoStoreSaved(filesBefore);
      },
    );
  });

  describe('review text', () => {
    let storeId: string;

    beforeEach(async () => {
      storeId = (await createStore(testApp, author.token)).id;
    });

    it('accepts 1000 characters', async () => {
      await postReview(testApp, author.token, storeId, {
        text: chars(1000),
      }).expect(201);
    });

    it.fails('rejects 1001 characters and saves nothing', async () => {
      const { body } = await postReview(testApp, author.token, storeId, {
        text: chars(1001),
      }).expect(400);

      expect(body.message).toContain(tooLong('text', 1000));
      await expect(
        testApp.dataSource.getRepository(Review).count(),
      ).resolves.toBe(0);
    });
  });

  describe('search', () => {
    const search = (q: string) =>
      testApp.http().get('/stores/search').query({ q });

    it('accepts a q of 100 characters', async () => {
      await search(chars(100)).expect(200);
    });

    it.fails('rejects a q over 100 characters', async () => {
      const { body } = await search(chars(101)).expect(400);

      expect(body.message).toContain(tooLong('q', 100));
    });
  });

  describe('accounts', () => {
    const register = (fields: object) => {
      const user = {
        name: 'New',
        email: 'new@example.com',
        password: 'secret123',
        ...fields,
      };
      return testApp
        .http()
        .post('/auth/register')
        .send({ ...user, passwordConfirm: user.password });
    };
    // `author` is the only user before each test.
    const userCount = () => testApp.dataSource.getRepository(User).count();

    // 72 bytes: ASCII takes one byte per character, é takes two.
    const passwordsAtLimit = [chars(72), chars(36, 'é')];
    const passwordsOverLimit = [chars(73), chars(37, 'é')];

    type UserFields = { name?: string; email?: string; password?: string };

    it.each<[string, UserFields]>([
      ['a name of 100 characters', { name: chars(100) }],
      ['an email of 254 characters', { email: emailOfLength(254) }],
      ...passwordsAtLimit.map((password): [string, UserFields] => [
        `a password of ${password.length} characters (72 bytes)`,
        { password },
      ]),
    ])('register accepts %s and the user can log in', async (_, fields) => {
      await register(fields).expect(201);

      const { email = 'new@example.com', password = 'secret123' } = fields;
      await testApp
        .http()
        .post('/auth/login')
        .send({ email, password })
        .expect(200);
    });

    // isEmail already rejects addresses over 254 characters.
    it('register rejects an email of 255 characters', async () => {
      const { body } = await register({ email: emailOfLength(255) }).expect(
        400,
      );

      expect(body.message).toContain('email must be an email');
    });

    it.fails.each<[string, UserFields, RegExp]>([
      ['a name of 101 characters', { name: chars(101) }, /name/],
      ...passwordsOverLimit.map((password): [string, UserFields, RegExp] => [
        `a password of ${password.length} characters (${Buffer.byteLength(password)} bytes)`,
        { password },
        /password/,
      ]),
    ])(
      'register rejects %s and creates no user',
      async (_, fields, message) => {
        const { body } = await register(fields).expect(400);

        expect(JSON.stringify(body.message)).toMatch(message);
        expect(await userCount()).toBe(1);
      },
    );

    it.fails(
      'reset rejects a password over 72 bytes and keeps the link',
      async () => {
        await testApp
          .http()
          .post('/auth/forgot')
          .send({ email: author.email })
          .expect(200);
        const token = testApp.mails
          .at(-1)
          .text.match(/\/reset\/([0-9a-f]{64})/)[1];

        const { body } = await testApp
          .http()
          .post(`/auth/reset/${token}`)
          .send({ password: chars(73), passwordConfirm: chars(73) })
          .expect(400);

        expect(JSON.stringify(body.message)).toMatch(/password/);
        await testApp.http().get(`/auth/reset/${token}`).expect(200);
      },
    );

    describe('PATCH /user/account', () => {
      const update = (fields: object): Test =>
        testApp
          .http()
          .patch('/user/account')
          .set(auth(author.token))
          .send(fields);
      const account = async () =>
        (
          await testApp
            .http()
            .get('/user/account')
            .set(auth(author.token))
            .expect(200)
        ).body;

      it.each([
        ['a name of 100 characters', { name: chars(100) }],
        ['an email of 254 characters', { email: emailOfLength(254) }],
      ])('accepts %s', async (_, fields) => {
        await update(fields).expect(200);

        expect(await account()).toMatchObject(fields);
      });

      it('rejects an email of 255 characters', async () => {
        const before = await account();

        await update({ email: emailOfLength(255) }).expect(400);

        expect(await account()).toEqual(before);
      });

      it.fails(
        'rejects a name of 101 characters and keeps the account',
        async () => {
          const before = await account();

          const { body } = await update({ name: chars(101) }).expect(400);

          expect(body.message).toContain(tooLong('name', 100));
          expect(await account()).toEqual(before);
        },
      );
    });
  });
});
