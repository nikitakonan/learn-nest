# learn-nest

A REST API for a store directory with user reviews, built with [NestJS](https://nestjs.com/) 10, TypeORM and PostgreSQL. It's a NestJS rewrite of the earlier Express/MongoDB project `learn-node`. [backlog.md](backlog.md) lists the features that haven't been ported yet.

## Tech stack

- NestJS 10 and TypeScript
- PostgreSQL through TypeORM
- Passport authentication: local (email and password) for login, then JWT bearer tokens
- `class-validator` for request validation
- Swagger (OpenAPI) documentation through `@nestjs/swagger`
- `jimp` to resize uploaded store photos

## Prerequisites

- Node.js 20
- [pnpm](https://pnpm.io/)
- A running PostgreSQL instance. The TypeORM config doesn't pass a password, so the database user must be able to connect without one (for example, through `trust` auth locally).

## Setup

```bash
pnpm install
```

Create a `.env.development.local` file in the project root. The app also falls back to `.env`.

```dotenv
NODE_ENV=development
PORT=3000

DATABASE_HOST=localhost
DATABASE_PORT=5432
DATABASE_USER=postgres
DATABASE_NAME=learn_nest

# express-session secret and cookie name
SECRET=change-me
KEY=session

JWT_SECRET=change-me
JWT_EXPIRES_IN=1d

# Where resized store photos are written (served statically from public/)
UPLOADS_FOLDER=public/uploads
```

When `NODE_ENV=development`, TypeORM synchronizes the database schema with the entities on startup. The project has no migrations.

### Seed data

```bash
pnpm build
pnpm sample
```

This **drops all data** and fills the database with the sample tags, users, stores and reviews from `src/sample/`.

## Running

```bash
pnpm start:dev     # watch mode
pnpm start:debug   # watch mode with the debugger attached
pnpm build && pnpm start:prod
```

The API listens on `PORT` (default `3000`). Files in `public/` are served from the root URL.

## API

Interactive Swagger docs are available at **`http://localhost:3000/docs`**.

| Method | Path              | Auth | Description                                            |
| ------ | ----------------- | ---- | ------------------------------------------------------ |
| POST   | `/auth/register`  |      | Register with `name`, `email` and `password` (min. 8 characters) |
| POST   | `/auth/login`     |      | Log in with `email` and `password`; returns `{ access_token }` |
| GET    | `/user/account`   | JWT  | Get the current user                                   |
| GET    | `/stores?page=N`  |      | List stores, paginated                                 |
| GET    | `/stores/:id`     |      | Get a store by UUID                                    |
| POST   | `/stores`         | JWT  | Create a store (`multipart/form-data`, see below)      |
| PATCH  | `/stores/:id`     | JWT  | Update a store (not implemented yet, see the backlog)  |
| DELETE | `/stores/:id`     | JWT  | Delete a store                                         |

For routes marked JWT, send an `Authorization: Bearer <access_token>` header.

`POST /stores` takes these form fields: `name`, `description`, `address`, `tags` (a comma-separated list such as `coffee,wifi`) and `photo` (an image file). The photo is resized to 800px wide and saved to `UPLOADS_FOLDER`.

Request bodies are validated: unknown fields are rejected, and invalid input returns `400 Bad Request`.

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
