import { ConfigService } from '@nestjs/config';
import jimp from 'jimp';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
