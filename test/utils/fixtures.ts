import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Tag } from '../../src/store/entities/tag.entity';
import { registerAndLogin, TestApp } from './test-app';

/** Points in and around Hamilton, Ontario, as [lat, lng]. */
export const places = {
  hamilton: { lat: 43.2557, lng: -79.8711 },
  // About 2 km east of `hamilton`.
  nearby: { lat: 43.2557, lng: -79.8464 },
  // About 5 km east of `hamilton`.
  fartherAway: { lat: 43.2557, lng: -79.8094 },
  // Toronto, about 60 km away: outside the 10 km radius.
  toronto: { lat: 43.6532, lng: -79.3832 },
};

/** A 1200×600 PNG. */
export const photoPng = readFileSync(join(__dirname, '../fixtures/photo.png'));

/** Inserts tags directly, so they exist before any store uses them. */
export async function seedTags(testApp: TestApp, names: string[]) {
  await testApp.dataSource
    .getRepository(Tag)
    .save(names.map((name) => ({ name })));
}

let userCount = 0;

/** Registers a new user with a unique email and returns their token. */
export async function newUser(testApp: TestApp, name = 'User') {
  userCount += 1;
  const login = await registerAndLogin(testApp, {
    name,
    email: `user${userCount}@example.com`,
    password: 'secret123',
  });
  return {
    token: login.access_token,
    id: login.user.id,
    email: login.user.email,
  };
}

export interface StoreFields {
  name?: string;
  description?: string;
  address?: string;
  lat?: number | string;
  lng?: number | string;
  tags?: string;
}

export interface PhotoUpload {
  buffer: Buffer;
  filename: string;
  /** The declared MIME type; by default supertest derives it from `filename`. */
  contentType?: string;
}

/**
 * Sends POST /stores as multipart form-data, with a photo unless `photo` is
 * null. A null token sends the request without logging in.
 */
export function postStore(
  testApp: TestApp,
  token: string,
  fields: StoreFields = {},
  photo: PhotoUpload | null = undefined,
) {
  const values = {
    name: 'Coffee Corner',
    description: 'Good coffee and quiet tables',
    address: '1 Main St',
    ...places.hamilton,
    tags: 'Wifi',
    ...fields,
  };
  const req = testApp.http().post('/stores').set(auth(token));
  for (const [key, value] of Object.entries(values)) {
    req.field(key, String(value));
  }
  if (photo !== null) {
    const { buffer, filename, contentType } = photo ?? {
      buffer: photoPng,
      filename: 'photo.png',
    };
    req.attach('photo', buffer, { filename, contentType });
  }
  return req;
}

/** Creates a store and returns the response body. */
export async function createStore(
  testApp: TestApp,
  token: string,
  fields: StoreFields = {},
) {
  const { body } = await postStore(testApp, token, fields).expect(201);
  return body as { id: string; slug: string; name: string; photo: string };
}

/** Sends POST /stores/:id/reviews. A null token sends it without logging in. */
export function postReview(
  testApp: TestApp,
  token: string,
  storeId: string,
  review: { text?: string; rating?: unknown } = {},
) {
  return testApp
    .http()
    .post(`/stores/${storeId}/reviews`)
    .set(auth(token))
    .send({ text: 'Lovely place', rating: 5, ...review });
}

/** The Authorization header for a token; no header for a null token. */
export const auth = (token: string | null): Record<string, string> =>
  token ? { Authorization: `Bearer ${token}` } : {};
