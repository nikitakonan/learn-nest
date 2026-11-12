import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateStoreDto } from './create-store.dto';
import { UpdateStoreDto } from './update-store.dto';

// Multipart form-data sends every field as a string.
const validForm = {
  name: 'Coffee Corner',
  description: 'Good coffee',
  address: '1 Main St',
  lat: '43.2557',
  lng: '-79.8711',
  tags: 'Wifi,Open Late',
};

const toDto = <T>(cls: new () => T, plain: object) =>
  plainToInstance(cls, plain);

const failedProperties = async (cls: new () => object, plain: object) =>
  (await validate(toDto(cls, plain))).map((error) => error.property);

describe('CreateStoreDto', () => {
  it('accepts a valid form and converts lat and lng to numbers', async () => {
    const dto = toDto(CreateStoreDto, validForm);

    await expect(validate(dto)).resolves.toEqual([]);
    expect(dto.lat).toBe(43.2557);
    expect(dto.lng).toBe(-79.8711);
  });

  describe('tags', () => {
    it.each([
      ['Wifi,Open Late', ['Wifi', 'Open Late']],
      [' Wifi , Open Late ', ['Wifi', 'Open Late']],
      ['Wifi,,Open Late,', ['Wifi', 'Open Late']],
      ['Wifi', ['Wifi']],
    ])('splits %j into %j', (tags, expected) => {
      expect(toDto(CreateStoreDto, { ...validForm, tags }).tags).toEqual(
        expected,
      );
    });

    it('keeps an array from repeated form fields as it is', () => {
      expect(
        toDto(CreateStoreDto, { ...validForm, tags: ['Wifi', 'Open Late'] })
          .tags,
      ).toEqual(['Wifi', 'Open Late']);
    });

    it.each(['', ' , ,', []])('rejects %j as empty', async (tags) => {
      await expect(
        failedProperties(CreateStoreDto, { ...validForm, tags }),
      ).resolves.toEqual(['tags']);
    });

    it('rejects non-string tags', async () => {
      await expect(
        failedProperties(CreateStoreDto, { ...validForm, tags: [1, 2] }),
      ).resolves.toEqual(['tags']);
    });
  });

  describe('lat and lng', () => {
    it.each([
      ['lat', '91'],
      ['lat', '-91'],
      ['lng', '181'],
      ['lng', '-181'],
      ['lat', 'north'],
      ['lng', ''],
    ])('rejects %s = %j', async (field, value) => {
      await expect(
        failedProperties(CreateStoreDto, { ...validForm, [field]: value }),
      ).resolves.toEqual([field]);
    });

    it('accepts the boundary values', async () => {
      await expect(
        failedProperties(CreateStoreDto, {
          ...validForm,
          lat: '-90',
          lng: '180',
        }),
      ).resolves.toEqual([]);
    });
  });

  it.each(['name', 'address'])('requires a non-empty %s', async (field) => {
    await expect(
      failedProperties(CreateStoreDto, { ...validForm, [field]: '' }),
    ).resolves.toEqual([field]);
  });

  it('allows an empty description', async () => {
    await expect(
      failedProperties(CreateStoreDto, { ...validForm, description: '' }),
    ).resolves.toEqual([]);
  });
});

describe('UpdateStoreDto', () => {
  it('accepts an empty update', async () => {
    await expect(failedProperties(UpdateStoreDto, {})).resolves.toEqual([]);
  });

  it('keeps the CreateStoreDto transforms', () => {
    const dto = toDto(UpdateStoreDto, { tags: 'Wifi, Open Late', lat: '1.5' });

    expect(dto.tags).toEqual(['Wifi', 'Open Late']);
    expect(dto.lat).toBe(1.5);
  });

  it('still validates the fields that are sent', async () => {
    await expect(
      failedProperties(UpdateStoreDto, { lat: '100', tags: '' }),
    ).resolves.toEqual(['lat', 'tags']);
  });
});
