# Tech debt

Design problems that make features touch more files than they should. The rules these break are in the "Design principles" section of [CLAUDE.md](CLAUDE.md). Product follow-ups and bugs are in [backlog.md](backlog.md).

Fix an item in its own `refactor:` commit, with no change in behaviour: the unit and e2e tests must pass unchanged, apart from specs that move with the code. When you're about to change code that one of these items covers, do the item first. Tick it off when it's done and say what was done, as in the backlog.

Items are listed in the suggested order: small, self-contained fixes first.

## Duplication

- [ ] **1. Read the current user in one place**
  Ten handlers in `StoreController`, `ReviewController` and `UserController` cast `req.user as User` themselves, and each takes `@Req() req: Request` only for that. If the type of `req.user` changes (for example to the `RequestUser` that `JwtStrategy` could return instead of the full row), every handler changes.
  Fix: add a `@CurrentUser()` parameter decorator in `src/common/decorators/` built with `createParamDecorator`, and replace the casts.

- [ ] **2. Describe the store form once in Swagger**
  `POST /stores` and `PATCH /stores/:id` each have a hand-written `@ApiBody` schema listing every field of `CreateStoreDto` again. A new store field means editing the DTO and both schemas, and nothing fails if one is missed.
  Fix: build the schema once, in a constant or a `ApiStoreForm(required: boolean)` decorator next to the controller, and use it on both routes.

- [ ] **3. Stop hardcoding paths in e2e tests**
  `'/api/...'` paths are written out in 11 files under `test/`. Serving the API under `/api` (`b8e3471`) changed 17 files, 10 of them tests, only to update these strings.
  Fix: add request helpers to `test/utils/fixtures.ts` for the routes tests call often, or a shared `api(path)` that adds the prefix, and use them in new tests. Move existing tests over when they're edited for another reason; a mass rewrite isn't worth it.

## Responsibilities

- [ ] **4. Handle the store photo in one class**
  The photo flow is split between the controller and the service. On create, `StoreController.create` uploads the photo, calls `StoreService.create` with the file name, and deletes the photo if the save fails. On update, `StoreService.update` uploads, rolls back and deletes the old photo itself. Each photo fix (`ee9f218`, `9386c32`) had to edit both classes and both kinds of spec.
  Fix: give `StoreService.create` the `Express.Multer.File`, as `update` already gets, and move the upload and rollback into it. The controller then only passes the file. Unit-test the rollback in `store.service.spec.ts`.

- [ ] **5. Give hearts their own provider**
  Hearts are split across modules. `StoreController` (`POST /stores/:id/heart`) calls `StoreService.ensureExists` and then `UserService.toggleHeart`, which is why `StoreModule` imports `UserModule`. `UserService` queries the `store` table (`findHeartedStores`, `findHeartIds`, `toggleHeart`) and imports `storeInclude` and `toStoreDto` from the store module. `AuthService.login` uses `UserService.findHeartIds` too.
  Fix: move the three methods into a `HeartService` that owns the `_Hearts` relation and checks that the store exists itself. Put it in the store module (hearts are a relation on stores) and export it for `UserController` and `AuthService`. `UserService` then only handles users. Backlog items 5 and 20 change `toggleHeart()`, so doing this first gives them one place to change.

- [ ] **6. Split `StoreService`**
  `StoreService` is about 370 lines with a 675-line spec. Besides store CRUD it owns:
  - tags: `findOrCreateTags`, `getTagsList`, `findByTag`
  - slugs: `generateSlug`, `saveWithUniqueSlug`
  - full-text search: `search`
  - map queries: `findNear`
  - ratings: `findTop`, which groups the `review` table
  - ownership checks: `findOwnedStore`
  - photo cleanup (see item 4)

  Any change to one of these edits the same class and spec, and the spec's Prisma mock has to cover every model method all of them use.
  Fix: extract one provider per concern within the store module, one commit each, each with its own spec: `TagService`, `StoreSlugService`, `StoreSearchService` (search and near), and ratings (`findTop`). `StoreService` keeps CRUD and calls them. Do item 4 first, so photo handling is already in one place.

## Dependencies

- [ ] **7. Query each model only from the module that owns it**
  Services query other modules' tables through the shared `PrismaService`: `UserService` reads `store` (item 5), and `StoreService.findTop` groups `review`. A schema change to one model then reaches into other modules' services and specs. This is also why replacing TypeORM with Prisma (`8e4ee7c`) touched 61 files.
  Fix: after items 5 and 6, move the ratings query behind a method of the review module, or keep it in a store provider that is documented as reading reviews on purpose. Don't add a repository layer over every model: swapping the ORM again is unlikely, and owning each model in one module limits a schema change just as well.

- [ ] **8. Test behaviour, not query shapes, in unit specs**
  Unit specs mock `PrismaService` and assert on the exact arguments of Prisma calls: `toHaveBeenCalledWith` appears 13 times in `store.service.spec.ts` and 9 in `user.service.spec.ts`. Rewriting a query without changing what it returns breaks these specs, so refactors touch tests that shouldn't care.
  Fix: when you edit a spec, assert on the returned DTOs, thrown exceptions and side effects (a photo deleted, an email sent). Keep argument assertions only where the query is the behaviour, such as a filter, sort order or `skipDuplicates`. Behaviour that depends on SQL (search, map queries, races) belongs in the e2e tests, which run against PostGIS.
