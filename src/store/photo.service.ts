import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as jimp from 'jimp';
import { rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import * as uuid from 'uuid';
import { readImageHeader } from './image-header';

/** The largest upload, in bytes. */
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

/**
 * The most pixels a photo may have. jimp decodes the whole image into memory
 * (4 bytes per pixel), so a small file with huge dimensions could use gigabytes.
 */
export const PHOTO_MAX_PIXELS = 25_000_000;

/** The photo types jimp 0.22 can read (it can't read WebP or HEIC). */
export const PHOTO_TYPES = /^image\/(jpeg|png)$/;

export const PHOTO_TYPE_MESSAGE = 'photo must be a JPEG or PNG image';

@Injectable()
export class PhotoService {
  private readonly logger = new Logger(PhotoService.name);

  constructor(private readonly configService: ConfigService) {}

  /**
   * Resizes the photo to 800px wide and saves it under UPLOADS_FOLDER, named
   * after its real type (not the one the client declared). Throws a
   * BadRequestException for a file that isn't a readable JPEG or PNG, or that
   * has more than PHOTO_MAX_PIXELS.
   */
  async resizeAndUpload(
    file: Express.Multer.File,
  ): Promise<string | undefined> {
    if (!file) {
      return undefined;
    }

    // Check the size from the header before decoding the whole image.
    const header = readImageHeader(file.buffer);
    if (!header) {
      throw new BadRequestException(PHOTO_TYPE_MESSAGE);
    }
    if (header.width * header.height > PHOTO_MAX_PIXELS) {
      throw new BadRequestException(
        `photo must have at most ${PHOTO_MAX_PIXELS / 1_000_000} megapixels`,
      );
    }

    let photo: Awaited<ReturnType<typeof jimp.read>>;
    try {
      photo = await jimp.read(file.buffer);
    } catch {
      throw new BadRequestException('photo could not be read');
    }

    const serverFileName = `${uuid.v4()}.${header.type}`;
    photo.resize(800, jimp.AUTO);
    await photo.writeAsync(
      `${this.configService.get('UPLOADS_FOLDER')}/${serverFileName}`,
    );
    return serverFileName;
  }

  /**
   * Deletes an uploaded photo. A file that is already gone counts as deleted.
   * Other failures are logged rather than thrown, because the caller's
   * database change has already succeeded by then.
   */
  async delete(fileName: string | undefined): Promise<void> {
    if (!fileName) {
      return;
    }
    // Names come from resizeAndUpload, but never let one leave the folder.
    const path = join(
      this.configService.get('UPLOADS_FOLDER'),
      basename(fileName),
    );
    try {
      await rm(path, { force: true });
    } catch (error) {
      this.logger.error(`Failed to delete photo ${fileName}`, error);
    }
  }
}
