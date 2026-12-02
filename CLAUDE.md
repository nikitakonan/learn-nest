# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A NestJS 12 + TypeORM (PostgreSQL) REST API for a stores/reviews app. It is a rewrite of an earlier Express/Mongo project (`learn-node`).

## Commands

The package manager is **pnpm**. Ignore the `npm` commands in the boilerplate README.

```bash
pnpm install
pnpm start:dev                 # watch mode; Swagger UI at http://localhost:$PORT/docs
pnpm build                     # nest build -> dist/
pnpm lint                      # eslint --fix over src/ and test/
pnpm lint:check                # eslint without --fix, as CI runs it
pnpm typecheck                 # tsc --noEmit over src/ and test/
pnpm format                    # prettier (single quotes, trailing commas)
pnpm test                      # unit tests (*.spec.ts under src/)
pnpm test store/store.service   # run spec files whose path contains this filter (no `--`)
pnpm test -t "StoreService"     # run tests by name
pnpm test:e2e                  # test/*.e2e-spec.ts, against a PostGIS container (needs Docker)
pnpm build && pnpm sample      # wipe the DB and seed it from src/sample/ (runs dist/sample/index.js)
```

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs `typecheck`, `lint:check`, `test` and `test:e2e` on every push and pull request. Run the same commands before committing.

Tests run on Vitest ([vitest.config.mts](vitest.config.mts), with [vitest.config.e2e.mts](vitest.config.e2e.mts) for e2e) and use globals (`describe`, `it`, `vi`). TypeScript is compiled by SWC through `unplugin-swc`, because Vite's default esbuild doesn't emit the decorator metadata that Nest's constructor injection needs. Since SWC compiles each file in isolation:
- Import type-only packages with `import type` (e.g. `import type { Request } from 'express'`). Otherwise decorator metadata keeps a runtime import of a package that may not be installed.
- Don't use `import x = require('...')`; it fails when compiled as ESM. Use a default import.

`src/auth/auth.service.spec.ts` shows the pattern for service tests: `Test.createTestingModule` with `useValue` mocks for collaborators.

E2E tests use supertest against the real `AppModule` and a throwaway PostGIS database:
- [test/setup/global-setup.ts](test/setup/global-setup.ts) starts one `postgis/postgis` container per run with Testcontainers. The image is amd64-only and runs under emulation on Apple Silicon; set `E2E_POSTGIS_IMAGE` to use another one.
- [test/setup/env.ts](test/setup/env.ts) points `DATABASE_*` at the container before `ConfigModule` loads, so `.env.development.local` can't send the tests to the dev database. It also sets `NODE_ENV=development` so `synchronize` creates the schema.
- `createTestApp()` in [test/utils/test-app.ts](test/utils/test-app.ts) boots the app with `configureApp()` (the same pipes as `main.ts`) and replaces `MailService` with one that captures emails in `mails`. Call `reset()` in `beforeEach` to truncate all tables. Test files run one at a time because they share the database.
- [test/utils/fixtures.ts](test/utils/fixtures.ts) has helpers for users, stores (multipart with [test/fixtures/photo.png](test/fixtures/photo.png)), reviews and map points. `seedTags()` inserts tags directly; stores also create the tags they're sent.
- [test/access.e2e-spec.ts](test/access.e2e-spec.ts) has the permission table: the expected status of every protected route for an anonymous user, another user and the store's author. When you add or change a protected route, add it to `permissions` and to `send()` there. Routes planned but not built yet sit in `pendingPermissions`, marked `it.fails`.
- [test/limits.e2e-spec.ts](test/limits.e2e-spec.ts) checks the length and upload limits: a value at each limit is accepted and one just over it is rejected. Add new string fields there.
- [test/responses.e2e-spec.ts](test/responses.e2e-spec.ts) checks the error body shape and that no response contains a user's password or reset fields. Add new routes that return users or stores to its lists.
- Tests for known bugs are written before the fix and marked `it.fails` with the backlog item number; the fix removes `.fails`.
- App-wide setup such as global pipes belongs in [src/configure-app.ts](src/configure-app.ts), not `main.ts`, so the e2e tests get it too.

The Nest 12 packages are ESM-only. The CommonJS app loads them through Node's `require(esm)`; Vitest loads them natively.

## Environment

Config is loaded through `ConfigModule` (global) from `.env.development.local`, then `.env`. The variables used are:
- `PORT`, `NODE_ENV`
- `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_USER`, `DATABASE_NAME`
- `JWT_SECRET`, `JWT_EXPIRES_IN`
- `UPLOADS_FOLDER`: where resized store photos are written, normally inside `public/uploads`
- `MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASS`, `MAIL_FROM`: SMTP for `MailService`. Without `MAIL_HOST`, emails are logged instead of sent, and only the subject is logged in production
- `PASSWORD_RESET_URL`: the base URL for reset links; the token is appended as the last path segment

TypeORM `synchronize` is enabled only when `NODE_ENV=development`. There are no migrations, and the schema comes from the entities.

The database needs the `postgis`, `uuid-ossp` and `citext` extensions (`citext` makes tag names case-insensitive). TypeORM tries `CREATE EXTENSION IF NOT EXISTS` on startup, but that fails without superuser rights or if PostGIS isn't installed on the server. See the README for setup. Spatial queries fail without PostGIS, so don't replace them with plain-Postgres workarounds; ask instead.

## Architecture

- **Modules:** `store`, `review`, `user` and `auth` are feature modules. When you add an entity, also add it to the `entities` array in [src/app.module.ts](src/app.module.ts), and to [src/sample/index.ts](src/sample/index.ts) if the seed script needs it. Both lists are maintained by hand.
- **Auth is JWT-based:**
  - `POST /auth/login` uses `LocalAuthGuard` (passport-local, which validates the email and bcrypt password) and returns `{ access_token, expiresIn, issued, user }`, where `user.hearts` is the list of hearted store IDs. `POST /auth/reset/:token` returns the same thing.
  - Protected routes use `JwtAuthGuard` (bearer token). `JwtStrategy.validate` loads the full `User` entity into `req.user`.
  - There are no server-side sessions or cookies; auth is stateless.
- **Validation:** a global `ValidationPipe` is configured with `whitelist`, `forbidNonWhitelisted` and `transform`. DTOs use class-validator. Unknown body fields are rejected with 400.
- **Swagger:**
  - The `@nestjs/swagger` CLI plugin is enabled in `nest-cli.json` with `classValidatorShim` and `introspectComments`, so DTO properties are documented automatically.
  - Error responses are documented with the shared decorators in [src/common/decorators/api-errors.decorator.ts](src/common/decorators/api-errors.decorator.ts): `ApiAuth`, `ApiBadRequest`, `ApiNotFound` and `ApiServerError`, which all use `ErrorResponseDto`. Follow this pattern for new routes. Pair `@UseGuards(JwtAuthGuard)` with `@ApiAuth()`.
- **Stores:**
  - `POST /stores` takes `multipart/form-data`. `tags` arrives as a comma-separated string and is split by a `@Transform` in `CreateStoreDto`.
  - Tags that don't exist are created (`StoreService.findOrCreateTags()`). `Tag.name` is `citext` with a unique constraint, so names match and are unique regardless of case.
  - The `photo` file is resized with jimp by `PhotoService` and saved under `UPLOADS_FOLDER`.
  - `public/` is served statically by `ServeStaticModule`.
  - `Location` is an embedded column (`@Column(() => Location, { prefix: false })`), not a separate table.
  - `location.coordinates` is a PostGIS `geography(Point, 4326)` column with a spatial index. TypeORM reads and writes it as GeoJSON, and a transformer exposes it as `[lng, lat]`, the order learn-node used. In raw SQL, build points with `ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography`; geography distances are in meters.
- **Imports:** use relative imports. There is no `baseUrl` or `paths` alias, so absolute `src/...` imports don't resolve.
- **TypeScript 6:** `types` in `tsconfig.json` lists the global type packages explicitly (`node`, `vitest/globals`, `multer`), because TS 6 no longer loads every `@types/*` package automatically. Add new ambient types such as `Express.Multer` there. `esModuleInterop` is always on, so import callable CommonJS modules as default imports (`import request from 'supertest'`).
- **TypeScript strictness is relaxed:** `strictNullChecks` and `noImplicitAny` are off.
