import { Logger } from '@nestjs/common';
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

  it('names the file with a UUID and the extension from its MIME type', async () => {
    const name = await service.resizeAndUpload(
      await imageFile(10, 10, jimp.MIME_JPEG),
    );

    expect(name).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}\.jpeg$/,
    );
    await expect(readdir(uploads)).resolves.toEqual([name]);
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

  it('rejects a file that is not an image', async () => {
    await expect(
      service.resizeAndUpload({
        mimetype: 'image/png',
        buffer: Buffer.from('not an image'),
      } as Express.Multer.File),
    ).rejects.toThrow();
    await expect(readdir(uploads)).resolves.toEqual([]);
  });
});
