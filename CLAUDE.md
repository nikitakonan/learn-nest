# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A NestJS 10 + TypeORM (PostgreSQL) REST API for a stores/reviews app. It is a rewrite of an earlier Express/Mongo project (`learn-node`). [backlog.md](backlog.md) lists the features from the original that are still missing here.

## Commands

The package manager is **pnpm**. Ignore the `npm` commands in the boilerplate README.

```bash
pnpm install
pnpm start:dev                 # watch mode; Swagger UI at http://localhost:$PORT/docs
pnpm build                     # nest build -> dist/
pnpm lint                      # eslint --fix over src/ and test/
pnpm format                    # prettier (single quotes, trailing commas)
pnpm test                      # unit tests (*.spec.ts under src/)
pnpm test -- store/store.service.spec.ts   # run one spec file (path is relative to rootDir=src)
pnpm test -- -t "StoreService"             # run tests by name
pnpm test:e2e                  # test/*.e2e-spec.ts
pnpm build && pnpm sample      # wipe the DB and seed it from src/sample/ (runs dist/sample/index.js)
```

The existing `*.spec.ts` files are unmodified Nest scaffolding, and most of them currently fail. They don't provide mocked repositories, and Jest can't resolve the `src/...` imports because there is no `moduleNameMapper`. Don't treat these failures as regressions.

## Environment

Config is loaded through `ConfigModule` (global) from `.env.development.local`, then `.env`. The variables used are:
- `PORT`, `NODE_ENV`
- `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_USER`, `DATABASE_NAME`
- `SECRET`, `KEY`: the express-session secret and cookie name
- `JWT_SECRET`, `JWT_EXPIRES_IN`
- `UPLOADS_FOLDER`: where resized store photos are written, normally inside `public/uploads`
- `MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASS`, `MAIL_FROM`: SMTP for `MailService`. Without `MAIL_HOST`, emails are logged instead of sent, and only the subject is logged in production
- `PASSWORD_RESET_URL`: the base URL for reset links; the token is appended as the last path segment

TypeORM `synchronize` is enabled only when `NODE_ENV=development`. There are no migrations, and the schema comes from the entities.

The database needs the `postgis` and `uuid-ossp` extensions. TypeORM tries `CREATE EXTENSION IF NOT EXISTS` on startup, but that fails without superuser rights or if PostGIS isn't installed on the server. See the README for setup. Spatial queries fail without PostGIS, so don't replace them with plain-Postgres workarounds; ask instead.

## Architecture

- **Modules:** `store`, `review`, `user` and `auth` are feature modules. `session` exists only to register the `Session` entity. When you add an entity, also add it to the `entities` array in [src/app.module.ts](src/app.module.ts), and to [src/sample/index.ts](src/sample/index.ts) if the seed script needs it. Both lists are maintained by hand.
- **Auth is JWT-based:**
  - `POST /auth/login` uses `LocalAuthGuard` (passport-local, which validates the email and bcrypt password) and returns `{ access_token, expiresIn, issued, user }`, where `user.hearts` is the list of hearted store IDs. `POST /auth/reset/:token` returns the same thing.
  - Protected routes use `JwtAuthGuard` (bearer token). `JwtStrategy.validate` loads the full `User` entity into `req.user`.
  - `AppModule.configure` also wires up express-session with a TypeORM-backed store, plus `passport.session()`. This is legacy, and the API itself does not rely on sessions.
- **Validation:** a global `ValidationPipe` is configured with `whitelist`, `forbidNonWhitelisted` and `transform`. DTOs use class-validator. Unknown body fields are rejected with 400.
- **Swagger:**
  - The `@nestjs/swagger` CLI plugin is enabled in `nest-cli.json` with `classValidatorShim` and `introspectComments`, so DTO properties are documented automatically.
  - Error responses are documented with the shared decorators in [src/common/decorators/api-errors.decorator.ts](src/common/decorators/api-errors.decorator.ts): `ApiAuth`, `ApiBadRequest`, `ApiNotFound` and `ApiServerError`, which all use `ErrorResponseDto`. Follow this pattern for new routes. Pair `@UseGuards(JwtAuthGuard)` with `@ApiAuth()`.
- **Stores:**
  - `POST /stores` takes `multipart/form-data`. `tags` arrives as a comma-separated string and is split by a `@Transform` in `CreateStoreDto`.
  - The `photo` file is resized with jimp by `PhotoService` and saved under `UPLOADS_FOLDER`.
  - `public/` is served statically by `ServeStaticModule`.
  - `Location` is an embedded column (`@Column(() => Location, { prefix: false })`), not a separate table.
  - `location.coordinates` is a PostGIS `geography(Point, 4326)` column with a spatial index. TypeORM reads and writes it as GeoJSON, and a transformer exposes it as `[lng, lat]`, the order learn-node used. In raw SQL, build points with `ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography`; geography distances are in meters.
- **Imports:** both relative imports and absolute `src/...` imports (resolved through `baseUrl: ./`) appear in the code. Prefer relative imports in new code, because Jest cannot resolve `src/...`.
- **TypeScript strictness is relaxed:** `strictNullChecks` and `noImplicitAny` are off.
