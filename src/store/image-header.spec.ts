import jimp from 'jimp';
import { readImageHeader } from './image-header';

const encode = (width: number, height: number, mime: string) =>
  new jimp(width, height, 0xff0000ff).getBufferAsync(mime);

describe('readImageHeader', () => {
  it.each([
    ['png', jimp.MIME_PNG],
    ['jpeg', jimp.MIME_JPEG],
  ] as const)('reads the type and size of a %s', async (type, mime) => {
    const buffer = await encode(300, 200, mime);

    expect(readImageHeader(buffer)).toEqual({ type, width: 300, height: 200 });
  });

  it('reads only the header, so a truncated PNG still gives its size', async () => {
    const buffer = await encode(300, 200, jimp.MIME_PNG);

    expect(readImageHeader(buffer.subarray(0, 24))).toEqual({
      type: 'png',
      width: 300,
      height: 200,
    });
  });

  it('skips JPEG segments before the frame header', async () => {
    const jpeg = await encode(300, 200, jimp.MIME_JPEG);
    // An extra APP1 segment, with fill bytes before its marker.
    const app1 = Buffer.from([0xff, 0xff, 0xe1, 0x00, 0x06, 1, 2, 3, 4]);
    const buffer = Buffer.concat([jpeg.subarray(0, 2), app1, jpeg.subarray(2)]);

    expect(readImageHeader(buffer)).toEqual({
      type: 'jpeg',
      width: 300,
      height: 200,
    });
  });

  it.each([
    ['GIF', () => encode(10, 10, jimp.MIME_GIF)],
    ['BMP', () => encode(10, 10, jimp.MIME_BMP)],
    ['text', async () => Buffer.from('hello')],
    ['an empty file', async () => Buffer.alloc(0)],
    [
      'a PNG cut off in its header',
      async () => (await encode(10, 10, jimp.MIME_PNG)).subarray(0, 20),
    ],
    [
      'a JPEG cut off before its frame header',
      async () => (await encode(10, 10, jimp.MIME_JPEG)).subarray(0, 20),
    ],
  ])('returns undefined for %s', async (_, make) => {
    expect(readImageHeader(await make())).toBeUndefined();
  });
});
