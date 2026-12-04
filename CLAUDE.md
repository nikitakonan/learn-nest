# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A NestJS 12 + Prisma 7 (PostgreSQL) REST API for a stores/reviews app. It is a rewrite of an earlier Express/Mongo project (`learn-node`).

## Commands

The package manager is **pnpm**. Ignore the `npm` commands in the boilerplate README.

```bash
pnpm install                   # also runs `prisma generate`
pnpm start:dev                 # watch mode; Swagger UI at http://localhost:$PORT/api/docs (not in production)
pnpm build                     # nest build -> dist/
pnpm lint                      # eslint --fix over src/ and test/
pnpm lint:check                # eslint without --fix, as CI runs it
pnpm typecheck                 # tsc --noEmit over src/ and test/
pnpm format                    # prettier (single quotes, trailing commas)
pnpm test                      # unit tests (*.spec.ts under src/)
pnpm test store/store.service   # run spec files whose path contains this filter (no `--`)
pnpm test -t "StoreService"     # run tests by name
pnpm test:e2e                  # test/*.e2e-spec.ts, against a PostGIS container (needs Docker)
pnpm build && pnpm sample      # empty the DB and seed it from src/sample/ (runs dist/sample/index.js; refuses when NODE_ENV=production)
pnpm db:migrate                # prisma migrate dev: apply migrations; with --name <x>, create one from schema changes
pnpm db:deploy                 # prisma migrate deploy: apply pending migrations (production)
pnpm db:generate               # regenerate the client after editing prisma/schema.prisma
```

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs `typecheck`, `lint:check`, `test` and `test:e2e` on every push and pull request. Run the same commands before committing.

Tests run on Vitest ([vitest.config.mts](vitest.config.mts), with [vitest.config.e2e.mts](vitest.config.e2e.mts) for e2e) and use globals (`describe`, `it`, `vi`). TypeScript is compiled by SWC through `unplugin-swc`, because Vite's default esbuild doesn't emit the decorator metadata that Nest's constructor injection needs. Since SWC compiles each file in isolation:
- Import type-only packages with `import type` (e.g. `import type { Request } from 'express'`). Otherwise decorator metadata keeps a runtime import of a package that may not be installed.
- Don't use `import x = require('...')`; it fails when compiled as ESM. Use a default import.

`src/auth/auth.service.spec.ts` shows the pattern for service tests: `Test.createTestingModule` with `useValue` mocks for collaborators. Services that use the database get a `PrismaService` mock with only the model methods they call (see `src/store/store.service.spec.ts`).

E2E tests use supertest against the real `AppModule` and a throwaway PostGIS database:
- [test/setup/global-setup.ts](test/setup/global-setup.ts) starts one `postgis/postgis` container per run with Testcontainers and runs `prisma migrate deploy` against it, so the tests run on the schema the migrations build. The image is amd64-only and runs under emulation on Apple Silicon; set `E2E_POSTGIS_IMAGE` to use another one.
- [test/setup/env.ts](test/setup/env.ts) points `DATABASE_URL` at the container before `ConfigModule` loads, so `.env.development.local` can't send the tests to the dev database.
- `createTestApp()` in [test/utils/test-app.ts](test/utils/test-app.ts) boots the app with `configureApp()` (the same pipes as `main.ts`) and replaces `MailService` with one that captures emails in `mails`. It turns the rate limits off, since every test request comes from 127.0.0.1; pass `{ rateLimits: true }` to keep them. Call `reset()` in `beforeEach` to truncate all tables. `testApp.prisma` is the app's Prisma client, for setting up or checking data directly. Test files run one at a time because they share the database.
- [test/utils/fixtures.ts](test/utils/fixtures.ts) has helpers for users, stores (multipart with [test/fixtures/photo.png](test/fixtures/photo.png)), reviews and map points. `seedTags()` inserts tags directly; stores also create the tags they're sent.
- [test/access.e2e-spec.ts](test/access.e2e-spec.ts) has the permission table: the expected status of every protected route for an anonymous user, another user and the store's author. When you add or change a protected route, add it to `permissions` and to `send()` there.
- [test/limits.e2e-spec.ts](test/limits.e2e-spec.ts) checks the length and upload limits: a value at each limit is accepted and one just over it is rejected. Add new string fields there.
- [test/rate-limits.e2e-spec.ts](test/rate-limits.e2e-spec.ts) checks each route's rate limit. It sends `X-Forwarded-For` to give every test its own client IP. Add routes with their own `@Throttle` to its `routes`.
- [test/responses.e2e-spec.ts](test/responses.e2e-spec.ts) checks the error body shape and that no response contains a user's password or reset fields. Add new routes that return users or stores to its lists.
- Tests for known bugs are written before the fix and marked `it.fails` with the backlog item number; the fix removes `.fails`.
- App-wide setup such as global pipes belongs in [src/configure-app.ts](src/configure-app.ts), not `main.ts`, so the e2e tests get it too.

The Nest 12 packages are ESM-only. The CommonJS app loads them through Node's `require(esm)`; Vitest loads them natively.

## Environment

Config is loaded through `ConfigModule` (global) from `.env.development.local`, then `.env`, and checked at startup by `validateEnv()` in [src/config/env.validation.ts](src/config/env.validation.ts): the app refuses to start if a variable is missing or invalid. When you add a variable, add it to `EnvironmentVariables` there and to its spec. Rules that apply only in production go in `validateEnv()` itself, because `@ValidateIf` turns off every rule on a property. The variables used are:
- `PORT`, `NODE_ENV` (`development`, `production` or `test`)
- `DATABASE_URL`: `postgresql://user:password@host:port/database`, plus `?sslmode=require` for TLS. Read by the app and by the Prisma CLI ([prisma.config.ts](prisma.config.ts) loads the same env files)
- `JWT_SECRET` (at least 32 characters in production), `JWT_EXPIRES_IN` (a number with a unit, such as `1d`)
- `UPLOADS_FOLDER`: where resized store photos are written, normally inside `public/uploads`
- `MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASS`, `MAIL_FROM`: SMTP for `MailService`. Without `MAIL_HOST`, emails are logged instead of sent, and only the subject is logged in production. `MAIL_HOST` and `MAIL_FROM` are required in production
- `PASSWORD_RESET_URL`: the base URL for reset links; the token is appended as the last path segment. Required in production, and must use https there
- `CORS_ORIGINS`: optional, comma-separated origins allowed to call the API cross-origin (for a client in local development). Unset means no CORS, since the client is served from the same origin

## Database

- The schema is [prisma/schema.prisma](prisma/schema.prisma). Changes go through migrations in [prisma/migrations](prisma/migrations): edit the schema, run `pnpm db:migrate --name <change>`, check the generated SQL and commit it with the change. Never edit a migration that has been applied anywhere else; add a new one.
- The client is generated into `src/generated/prisma` (gitignored, CommonJS). Import from `../generated/prisma/client`, and import model types with `import type { User } from ...`.
- The database needs the `postgis` and `citext` extensions (`citext` makes tag names case-insensitive). The init migration creates them, which needs a superuser or the right to create extensions. See the README. Spatial queries fail without PostGIS, so don't replace them with plain-Postgres workarounds; ask instead.
- `store.coordinates` is a `geography(Point, 4326)` column with a GiST index, **generated by Postgres** from `lng` and `lat` (see the init migration). Prisma reads and writes only `lat`/`lng`; it sees `coordinates` as `Unsupported` and skips it. Its `@default(dbgenerated(...))` in the schema only mirrors the generation expression so `migrate dev` doesn't try to drop it. Spatial queries use `$queryRaw` and return IDs; build points with `ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography`, and distances are in meters.
- Unique violations are Prisma errors with code `P2002`; check them with `isUniqueViolation()` from [src/common/database/is-unique-violation.ts](src/common/database/is-unique-violation.ts).

## Architecture

- **Routes:** every controller route is under the global `/api` prefix (set in [src/configure-app.ts](src/configure-app.ts)), except `GET /health`. Controllers declare paths without it (`@Controller('stores')`), but tests and docs use the full path (`/api/stores`). The rest of the URL space belongs to the web client, served from the same domain.
- **Modules:** `store`, `review`, `user` and `auth` are feature modules. `PrismaModule` is global, so services inject `PrismaService` without importing it. When you add a model, add it to [src/sample/index.ts](src/sample/index.ts) if the seed script needs it, and to the `TRUNCATE` in `reset()` in [test/utils/test-app.ts](test/utils/test-app.ts).
- **Emails** are stored and compared in lowercase. `UserService` applies `normalizeEmail()` to every email it saves or looks up, so callers pass emails as typed. Don't lowercase them in DTOs as well.
- **Shutdown:** `main.ts` enables shutdown hooks, so SIGTERM lets requests in progress finish. Release resources that requests use (such as the database pool) in `onApplicationShutdown`, which runs after the HTTP server has closed, not in `onModuleDestroy`, which runs before.
- **Responses:** Prisma returns plain objects, so nothing is hidden automatically. Services return DTOs built by mappers ([src/store/store.mapper.ts](src/store/store.mapper.ts), [src/review/review.mapper.ts](src/review/review.mapper.ts)), and authors are loaded with `authorSelect` (`id` and `name` only). Never return a `User` row: it has the password hash and reset token.
- **Auth is JWT-based:**
  - `POST /auth/login` uses `LocalAuthGuard` (passport-local, which validates the email and bcrypt password) and returns `{ access_token, expiresIn, issued, user }`, where `user.hearts` is the list of hearted store IDs. `POST /auth/reset/:token` returns the same thing.
  - Protected routes use `JwtAuthGuard` (bearer token). `JwtStrategy.validate` loads the full `User` row into `req.user`.
  - Tokens carry the user's `tokenVersion` as `ver` (the payload is `JwtPayload` in [src/auth/entities/jwt-payload.ts](src/auth/entities/jwt-payload.ts)). `JwtStrategy` rejects a token whose `ver` differs from the user's, and `UserService.setPassword()` increments it, so a password reset revokes every older token. To revoke a user's tokens for another reason, increment `tokenVersion` too.
  - There are no server-side sessions or cookies; auth is stateless.
- **Rate limits:** `ThrottlerGuard` from `@nestjs/throttler` is a global guard (in [src/app.module.ts](src/app.module.ts)). It counts requests per client IP and per route, in memory, so it assumes one instance. The limits are in [src/common/rate-limits.ts](src/common/rate-limits.ts): `default` applies everywhere, and the auth routes override it with `@Throttle({ default: RATE_LIMITS.<route> })`. `GET /health` has `@SkipThrottle()`. `configureApp()` sets Express's `trust proxy` to 1, because production runs behind one nginx, so `req.ip` is the client's address from `X-Forwarded-For`. Controllers document the 429 with `@ApiTooManyRequests()`.
- **Validation:** a global `ValidationPipe` is configured with `whitelist`, `forbidNonWhitelisted` and `transform`. DTOs use class-validator. Unknown body fields are rejected with 400.
- **Security headers and CORS:** `configureApp()` adds `helmet` with its defaults, except `Cross-Origin-Resource-Policy: same-site` so a dev client on another port can load photos. CORS is enabled only for the origins in `CORS_ORIGINS`.
- **Swagger:**
  - `setupSwagger()` in [src/swagger.ts](src/swagger.ts) serves it at `/api/docs`. `configureApp()` calls it except when `NODE_ENV=production`, so the e2e tests can reach it.
  - The `@nestjs/swagger` CLI plugin is enabled in `nest-cli.json` with `classValidatorShim` and `introspectComments`, so DTO properties are documented automatically.
  - Error responses are documented with the shared decorators in [src/common/decorators/api-errors.decorator.ts](src/common/decorators/api-errors.decorator.ts): `ApiAuth`, `ApiBadRequest`, `ApiNotFound` and `ApiServerError`, which all use `ErrorResponseDto`. Follow this pattern for new routes. Pair `@UseGuards(JwtAuthGuard)` with `@ApiAuth()`.
- **Stores:**
  - `POST /stores` takes `multipart/form-data`. `tags` arrives as a comma-separated string and is split by a `@Transform` in `CreateStoreDto`.
  - Tags that don't exist are created (`StoreService.findOrCreateTags()`). `Tag.name` is `citext` with a unique constraint, so names match and are unique regardless of case.
  - The `photo` file is resized with jimp by `PhotoService` and saved under `UPLOADS_FOLDER`.
  - `public/` is served statically by `ServeStaticModule`.
  - Responses show the location as `{ address, coordinates: [lng, lat] }`, the order learn-node used; `toStoreDto()` builds it from the `address`, `lng` and `lat` columns.
- **Imports:** use relative imports. There is no `baseUrl` or `paths` alias, so absolute `src/...` imports don't resolve.
- **TypeScript 6:** `types` in `tsconfig.json` lists the global type packages explicitly (`node`, `vitest/globals`, `multer`), because TS 6 no longer loads every `@types/*` package automatically. Add new ambient types such as `Express.Multer` there. `esModuleInterop` is always on, so import callable CommonJS modules as default imports (`import request from 'supertest'`).
- **TypeScript strictness is relaxed:** `strictNullChecks` and `noImplicitAny` are off.

## Design principles

Changes follow SOLID. If a feature has to edit many files, the usual cause is that one responsibility is spread across several classes, or that callers depend on another module's details. Fix the cause before you add to it: move the responsibility to one place in a separate `refactor:` commit, then make the feature change in a small commit. If that extraction is large, propose it instead of doing it unasked.

**What a normal change touches.** A feature normally touches its DTO, service, controller, the service spec, its e2e spec, the registry tests and the docs (`CLAUDE.md`, `backlog.md`). The registry tests (`access`, `limits`, `responses`) are shared on purpose, because one table per concern is easier to audit than checks spread over each feature's spec. Editing them is not a design smell. Editing other modules' services, or other features' tests, is.

**Rules:**
- **Single responsibility:** a service owns one concern. New store concerns go in their own provider in the store module (for example `TagService`, `StoreSlugService`, `StoreSearchService`), not in `StoreService`.
- **One owner per model:** a module queries only its own Prisma models. Other modules call its service. A schema change should then stay inside one module.
- **One place per flow:** a resource such as an uploaded photo is created, rolled back and deleted by one class, not partly in the controller and partly in the service.
- **No cyclic module dependencies:** if two modules need each other, move the shared concern into a third provider that both use.
- **Unit tests check behaviour:** assert on returned DTOs, thrown exceptions and side effects. Don't assert on the exact Prisma call arguments unless the query is the behaviour (for example a filter or sort order). Otherwise every query refactor breaks the spec.
- **Don't repeat knowledge:** a value or shape that more than one file needs (a route path, a request schema, how to read the current user) goes in one shared place.

**Known problems.** The places where the code breaks these rules today, and the fix for each, are tracked in [tech-debt.md](tech-debt.md). When a change touches code that an open item there covers, do that item first. When you find a new problem of this kind, add it there.
