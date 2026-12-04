# learn-nest

A REST API for a store directory with user reviews, built with [NestJS](https://nestjs.com/) 10, Prisma and PostgreSQL. It's a NestJS rewrite of the earlier Express/MongoDB project `learn-node`.

## Tech stack

- NestJS 10 and TypeScript
- PostgreSQL with PostGIS, through [Prisma](https://www.prisma.io/) 7, with migrations
- Passport authentication: local (email and password) for login, then JWT bearer tokens
- `class-validator` for request validation
- Swagger (OpenAPI) documentation through `@nestjs/swagger`
- `jimp` to resize uploaded store photos

## Prerequisites

- Node.js 24.9 or later. The app itself runs on Node 20.19+, but Jest needs 24.9+ to load the ESM-only Nest 12 packages, and the Nest CLI's generators (`nest generate`) need 24.15+
- [pnpm](https://pnpm.io/)
- A running PostgreSQL instance with the [PostGIS](https://postgis.net/) extension available (see below).

### Required PostgreSQL extensions

| Extension | Used for |
| --------- | -------- |
| `postgis` | Store coordinates (a `geography(Point, 4326)` column with a spatial index) and the `GET /stores/near` distance search |
| `citext` | Tag names, which match and are unique regardless of case |

`citext` ships with PostgreSQL. PostGIS is a separate package: install it on the database server (for example `brew install postgis`, the `postgresql-16-postgis-3` apt package, or the [`postgis/postgis`](https://hub.docker.com/r/postgis/postgis) Docker image instead of `postgres`).

The first migration runs `CREATE EXTENSION IF NOT EXISTS` for both. That needs a superuser, or a user allowed to create them. If it fails, create them once as a superuser and run the migrations again:

```sql
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS citext;
```

For example, with Docker:

```bash
docker run -d --name learn-nest-db -p 5432:5432 \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=learn_nest \
  postgis/postgis:16-3.4
```

## Setup

```bash
pnpm install        # also generates the Prisma Client into src/generated/prisma
```

Create a `.env.development.local` file in the project root. The app also falls back to `.env`.

```dotenv
NODE_ENV=development
PORT=3000

# postgresql://USER:PASSWORD@HOST:PORT/DATABASE. Add ?sslmode=require for a
# database that requires TLS, as most managed databases do.
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/learn_nest

JWT_SECRET=change-me
JWT_EXPIRES_IN=1d

# Where resized store photos are written (served statically from public/)
UPLOADS_FOLDER=public/uploads

# SMTP server for outgoing email (password reset). Without MAIL_HOST, emails
# are written to the app log instead (only the subject when NODE_ENV=production).
MAIL_HOST=smtp.mailtrap.io
MAIL_PORT=2525
MAIL_USER=
MAIL_PASS=
MAIL_FROM="Learn Nest <noreply@example.com>"

# Base URL of the page that handles password reset links; the token is appended
# as the last path segment. Defaults to http://localhost:$PORT/api/auth/reset.
PASSWORD_RESET_URL=http://localhost:3000/api/auth/reset

# Optional. Origins allowed to call the API from another origin (CORS),
# comma-separated. Leave unset when the client is served from the same origin.
# CORS_ORIGINS=http://localhost:5173
```

The app checks these at startup and refuses to start if one is missing or invalid, listing every problem (see [src/config/env.validation.ts](src/config/env.validation.ts)). `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN` and `UPLOADS_FOLDER` are always required. With `NODE_ENV=production`, `MAIL_HOST`, `MAIL_FROM` and an https `PASSWORD_RESET_URL` are required too, and `JWT_SECRET` must be at least 32 characters (`openssl rand -base64 48`). `JWT_EXPIRES_IN` needs a unit (`1h`, `1d`): a bare number would mean milliseconds.

### Database schema and migrations

The schema is defined in [prisma/schema.prisma](prisma/schema.prisma), and the SQL migrations that create it are in [prisma/migrations](prisma/migrations). Create the tables with:

```bash
pnpm db:migrate     # prisma migrate dev: applies the migrations to the development database
```

To change the schema, edit `schema.prisma` and run `pnpm db:migrate --name <what-changed>`. That writes a new migration, applies it and regenerates the client. Commit the migration with the change. Check the generated SQL before committing it, because some changes (renames, new required columns) need editing by hand to keep the data.

In production, apply migrations with `pnpm db:deploy` (`prisma migrate deploy`) before starting the new version. It only runs migrations that haven't been applied yet, and never resets the database.

`store.coordinates` is a PostGIS column that Postgres generates from `lat` and `lng`, so the app only reads and writes those two numbers. Prisma can't read the column itself; the spatial queries use raw SQL.

A database created by the TypeORM version of this app (before migrations) can't be migrated in place: `pnpm db:migrate` reports drift and offers to reset it. That deletes all data, so run the seed script afterwards.

### Seed data

```bash
pnpm build
pnpm sample
```

This **deletes all data** and fills the database with the sample tags, users, stores and reviews from `src/sample/`. It reads `.env.development.local`, but variables already set in the environment win, so it refuses to run when `NODE_ENV=production`.

## Running

```bash
pnpm start:dev     # watch mode
pnpm start:debug   # watch mode with the debugger attached
pnpm build && pnpm start:prod
```

The app listens on `PORT` (default `3000`). The API is under `/api`, `GET /health` (database check for load balancers) is at the root, and files in `public/` are served from the root URL.

## API

Interactive Swagger docs are available at **`http://localhost:3000/api/docs`** (the OpenAPI JSON at `/api/docs-json`). They are not served when `NODE_ENV=production`.

Every response carries security headers from `helmet` (HSTS, a CSP, `X-Content-Type-Options` and so on). CORS is off unless `CORS_ORIGINS` lists the origins to allow.

Every path below is under `/api`: for example, log in with `POST /api/auth/login`. The paths outside `/api` are left to the web client, which is served from the same domain.

| Method | Path                         | Auth | Description |
| ------ | ---------------------------- | ---- | ----------- |
| POST   | `/auth/register`             |      | Register with `name`, `email`, `password` (min. 8 characters) and `passwordConfirm`; 409 if the email is taken |
| POST   | `/auth/login`                |      | Log in with `email` and `password`; returns `{ access_token, expiresIn, issued, user: { id, name, email, hearts } }` |
| POST   | `/auth/forgot`               |      | Email a password reset link valid for 1 hour; same response whether or not the email is registered |
| GET    | `/auth/reset/:token`         |      | Check that a password reset token is valid |
| POST   | `/auth/reset/:token`         |      | Set a new password with `password` and `passwordConfirm`; logs the user out of every other session and in with a new token, with the same response as `/auth/login` |
| GET    | `/user/account`              | JWT  | Get the current user |
| PATCH  | `/user/account`              | JWT  | Update the current user's `name` and/or `email`; 409 if the email is taken |
| GET    | `/user/hearts`               | JWT  | The stores the current user has hearted |
| GET    | `/stores?page=N`             |      | List stores, 4 per page; 400 if the page doesn't exist |
| GET    | `/stores/search?q=`          |      | Full-text search on name and description, up to 5 results; partial words match |
| GET    | `/stores/near?lat=&lng=`     |      | Up to 10 stores within 10 km, closest first |
| GET    | `/stores/top`                |      | Top 8 stores by average rating (stores with 2+ reviews) |
| GET    | `/stores/slug/:slug`         |      | Get a store by slug, with its tags, author and reviews |
| GET    | `/stores/:id`                |      | Get a store by UUID, with its tags, author and reviews |
| POST   | `/stores`                    | JWT  | Create a store (`multipart/form-data`, see below) |
| PATCH  | `/stores/:id`                | JWT  | Update a store; author only. Send only the fields to change |
| DELETE | `/stores/:id`                | JWT  | Delete a store and its reviews; author only |
| POST   | `/stores/:id/heart`          | JWT  | Heart a store, or unheart it if already hearted; returns `{ hearted, hearts }` |
| POST   | `/stores/:id/reviews`        | JWT  | Review a store: `{ text, rating }`, rating a whole number from 1 to 5 |
| GET    | `/tags`                      |      | All tags with store counts, and all stores |
| GET    | `/tags/:tag`                 |      | All tags with store counts, and the stores with that tag |

For routes marked JWT, send an `Authorization: Bearer <access_token>` header.

`POST /stores` takes these form fields: `name`, `description`, `address`, `lat` and `lng` (the store's coordinates), `tags` (a comma-separated list such as `coffee,wifi`) and `photo` (an image file). The photo is resized to 800px wide and saved to `UPLOADS_FOLDER`. `PATCH /stores/:id` takes the same fields, all optional; `lat` and `lng` must be sent together. Responses return the coordinates as `location.coordinates: [lng, lat]`.

Request bodies are validated: unknown fields are rejected, and invalid input returns `400 Bad Request`.

Requests are rate-limited per client IP and per route: 100 a minute by default, and less on the auth routes (5 login attempts a minute, then a 15-minute block; 5 registrations an hour; 3 reset emails per 15 minutes; 10 reset-link checks or resets per 15 minutes). Going over returns `429 Too Many Requests` with a `Retry-After` header in seconds. `GET /health` isn't limited. The limits are in `src/common/rate-limits.ts`. The counters are kept in memory, so they reset when the app restarts.

The app expects to run behind one reverse proxy (`trust proxy` is set to 1), which must set `X-Forwarded-For`; that header gives the client IP the limits use. Run without a proxy, the app would let clients choose their IP by sending the header themselves.

## Development

```bash
pnpm lint      # ESLint with --fix
pnpm format    # Prettier
pnpm test      # unit tests
pnpm test:e2e  # end-to-end tests
pnpm test:cov  # coverage
```

Most of the unit tests are still the default Nest scaffolding and currently fail. They don't mock the repositories, and Jest can't resolve the absolute `src/...` imports.

## License

UNLICENSED (private project).
