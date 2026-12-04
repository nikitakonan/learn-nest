import { PrismaPg } from '@prisma/adapter-pg';
import { config } from 'dotenv';
import { PrismaClient } from '../generated/prisma/client';
import tags from './tags';
import users from './users';
import stores from './stores';
import reviews from './reviews';
import { assertSeedAllowed } from './seed-guard';

config({ path: './.env.development.local', quiet: true });
// Before connecting: this script deletes every row.
try {
  assertSeedAllowed(process.env);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

let createdTags: { id: string; name: string }[] = [];
let createdUsers: { id: string }[] = [];
let createdStores: { id: string }[] = [];

function getRandom<T>(array: T[]): T {
  const rand = Math.ceil(Math.random() * (array.length - 1));
  return array[rand];
}

function parseDateString(value: string) {
  return new Date(Date.parse(value));
}

/** Empties every table. The schema comes from the migrations. */
async function deleteAllData() {
  await prisma.$executeRaw`TRUNCATE "user", store, tag, review CASCADE`;

  console.log('all data has been deleted');
}

async function addTags() {
  createdTags = await prisma.tag.createManyAndReturn({
    data: tags.map((name) => ({ name })),
  });
  console.log('tags added');
}

async function addUsers() {
  createdUsers = await prisma.user.createManyAndReturn({
    data: users.map(({ email, name, password }) => ({ email, name, password })),
    select: { id: true },
  });
  console.log('users added');
}

async function addStores() {
  createdStores = await prisma.$transaction(
    stores.map((data) =>
      prisma.store.create({
        data: {
          slug: data.slug,
          name: data.name,
          description: data.description,
          tags: {
            connect: createdTags
              .filter((t) => data.tags.includes(t.name))
              .map(({ id }) => ({ id })),
          },
          author: { connect: getRandom(createdUsers) },
          address: data.location.address,
          lng: data.location.coordinates[0],
          lat: data.location.coordinates[1],
          created: parseDateString(data.created),
          // TODO resize, upload and add photo url
        },
        select: { id: true },
      }),
    ),
  );
  console.log('stores added');
}

async function addReviews() {
  await prisma.review.createMany({
    data: reviews.map((data) => ({
      authorId: getRandom(createdUsers).id,
      storeId: getRandom(createdStores).id,
      text: data.text,
      rating: data.rating,
      created: parseDateString(data.created),
    })),
  });
  console.log('reviews added');
}

deleteAllData()
  .then(() => addTags())
  .then(() => addUsers())
  .then(() => addStores())
  .then(() => addReviews())
  .catch((err) => {
    console.error('Seeding failed', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
