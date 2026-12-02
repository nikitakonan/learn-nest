export interface ImageHeader {
  type: 'png' | 'jpeg';
  width: number;
  height: number;
}

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

/** JPEG start-of-frame markers, which hold the image size. */
const isStartOfFrame = (marker: number) =>
  marker >= 0xc0 &&
  marker <= 0xcf &&
  // DHT, JPG and DAC share the range but aren't frames.
  marker !== 0xc4 &&
  marker !== 0xc8 &&
  marker !== 0xcc;

/**
 * Reads the type and size of a PNG or JPEG from its header, without decoding
 * the image. Returns undefined for any other type, or a header that is cut
 * short. The rest of the file isn't checked, so decoding can still fail.
 */
export function readImageHeader(buffer: Buffer): ImageHeader | undefined {
  if (buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    // The first chunk must be IHDR: length (4), type (4), width (4), height (4).
    if (buffer.length < 24 || buffer.toString('latin1', 12, 16) !== 'IHDR') {
      return undefined;
    }
    return {
      type: 'png',
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20),
    };
  }

  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 <= buffer.length) {
      if (buffer[offset] !== 0xff) {
        return undefined;
      }
      const marker = buffer[offset + 1];
      if (marker === 0xff) {
        // A fill byte before the marker.
        offset += 1;
        continue;
      }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        // Markers without a length.
        offset += 2;
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) {
        // End of image or start of scan before any frame.
        return undefined;
      }
      if (isStartOfFrame(marker)) {
        // Length (2), precision (1), height (2), width (2).
        if (offset + 9 > buffer.length) {
          return undefined;
        }
        return {
          type: 'jpeg',
          height: buffer.readUInt16BE(offset + 5),
          width: buffer.readUInt16BE(offset + 7),
        };
      }
      offset += 2 + buffer.readUInt16BE(offset + 2);
    }
  }

  return undefined;
}
