import { BadRequestException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import jimp from 'jimp';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { PhotoService } from './photo.service';

const imageFile = async (
  width: number,
  height: number,
  mimetype: string = jimp.MIME_PNG,
) =>
  ({
    mimetype,
    buffer: await new jimp(width, height, 0xff0000ff).getBufferAsync(mimetype),
  }) as Express.Multer.File;

/** The start of a PNG, up to the size in its IHDR chunk. */
const pngHeader = (width: number, height: number) => {
  const buffer = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer);
  buffer.writeUInt32BE(13, 8);
  buffer.write('IHDR', 12, 'latin1');
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
};

describe('PhotoService', () => {
  let uploads: string;
  let service: PhotoService;

  beforeEach(async () => {
    uploads = await mkdtemp(join(tmpdir(), 'learn-nest-uploads-'));
    service = new PhotoService({
      get: (key: string) => (key === 'UPLOADS_FOLDER' ? uploads : undefined),
    } as ConfigService);
  });

  afterEach(async () => {
    await rm(uploads, { recursive: true, force: true });
  });

  it('returns undefined and writes nothing without a file', async () => {
    await expect(service.resizeAndUpload(undefined)).resolves.toBeUndefined();
    await expect(readdir(uploads)).resolves.toEqual([]);
  });

  it('resizes the photo to 800px wide, keeping the aspect ratio', async () => {
    const name = await service.resizeAndUpload(await imageFile(1600, 1200));

    const saved = await jimp.read(join(uploads, name));
    expect(saved.getWidth()).toBe(800);
    expect(saved.getHeight()).toBe(600);
  });

  it('enlarges a photo narrower than 800px', async () => {
    const name = await service.resizeAndUpload(await imageFile(400, 100));

    const saved = await jimp.read(join(uploads, name));
    expect(saved.getWidth()).toBe(800);
    expect(saved.getHeight()).toBe(200);
  });

  it('names the file with a UUID and the extension of its real type', async () => {
    const file = await imageFile(10, 10, jimp.MIME_JPEG);

    const name = await service.resizeAndUpload({
      ...file,
      mimetype: 'image/png',
    });

    expect(name).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}\.jpeg$/,
    );
    await expect(readdir(uploads)).resolves.toEqual([name]);
    expect((await jimp.read(join(uploads, name))).getMIME()).toBe(
      jimp.MIME_JPEG,
    );
  });

  it('gives each upload a different name', async () => {
    const file = await imageFile(10, 10);

    const first = await service.resizeAndUpload(file);
    const second = await service.resizeAndUpload(file);

    expect(first).not.toBe(second);
  });

  describe('delete', () => {
    it('deletes the photo', async () => {
      const name = await service.resizeAndUpload(await imageFile(10, 10));

      await service.delete(name);

      await expect(readdir(uploads)).resolves.toEqual([]);
    });

    it.each([undefined, 'missing.png'])('does nothing for %j', async (name) => {
      await expect(service.delete(name)).resolves.toBeUndefined();
    });

    it('only deletes inside the uploads folder', async () => {
      const outside = await mkdtemp(join(tmpdir(), 'learn-nest-outside-'));
      await writeFile(join(outside, 'keep.txt'), 'x');

      await service.delete(`../${basename(outside)}/keep.txt`);

      await expect(readdir(outside)).resolves.toEqual(['keep.txt']);
      await rm(outside, { recursive: true, force: true });
    });

    it('logs a failure instead of throwing it', async () => {
      // A non-empty folder can't be removed without `recursive`.
      await mkdir(join(uploads, 'dir.png'));
      await writeFile(join(uploads, 'dir.png', 'x'), 'x');
      const log = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);

      await expect(service.delete('dir.png')).resolves.toBeUndefined();

      expect(log).toHaveBeenCalledWith(
        'Failed to delete photo dir.png',
        expect.any(Error),
      );
      log.mockRestore();
    });
  });

  it.each([
    [
      'a file that is not an image',
      async () => Buffer.from('not an image'),
      'photo must be a JPEG or PNG image',
    ],
    [
      'a GIF',
      () => new jimp(10, 10, 0xff0000ff).getBufferAsync(jimp.MIME_GIF),
      'photo must be a JPEG or PNG image',
    ],
    [
      'a truncated PNG',
      async () => (await imageFile(100, 100)).buffer.subarray(0, 64),
      'photo could not be read',
    ],
    [
      // Only the header: the size check must come before decoding.
      'a PNG over 25 megapixels',
      async () => pngHeader(5001, 5000),
      'photo must have at most 25 megapixels',
    ],
  ])(
    'rejects %s with BadRequestException and writes nothing',
    async (_, buffer, message) => {
      await expect(
        service.resizeAndUpload({
          mimetype: 'image/png',
          buffer: await buffer(),
        } as Express.Multer.File),
      ).rejects.toThrow(new BadRequestException(message));
      await expect(readdir(uploads)).resolves.toEqual([]);
    },
  );
});
