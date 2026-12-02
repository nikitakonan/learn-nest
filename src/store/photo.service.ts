import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as jimp from 'jimp';
import { rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import * as uuid from 'uuid';

@Injectable()
export class PhotoService {
  private readonly logger = new Logger(PhotoService.name);

  constructor(private readonly configService: ConfigService) {}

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

  async resizeAndUpload(
    file: Express.Multer.File,
  ): Promise<string | undefined> {
    if (!file) {
      return undefined;
    }

    const extention = file.mimetype.split('/')[1];
    const serverFileName = `${uuid.v4()}.${extention}`;

    const photo = await jimp.read(file.buffer);
    photo.resize(800, jimp.AUTO);
    await photo.writeAsync(
      `${this.configService.get('UPLOADS_FOLDER')}/${serverFileName}`,
    );
    return serverFileName;
  }
}
