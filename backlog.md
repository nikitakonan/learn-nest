# Backlog

Follow-ups found while porting `learn-node`. All features from the original are ported; these are improvements on top.

## Security

- [ ] **1. Rate-limit auth endpoints**
  `POST /auth/forgot` can be called repeatedly to flood a user's inbox with reset emails, and `POST /auth/login` allows unlimited password guesses. Add `@nestjs/throttler` with tight limits on these routes, for example a few requests per minute per IP, and per email for `forgot`.

- [ ] **2. Revoke existing logins after a password reset**
  Access tokens issued before a password reset stay valid until they expire (`JWT_EXPIRES_IN`). Add a `passwordChangedAt` column to `User`, set it in `UserService.setPassword()`, and in `JwtStrategy.validate()` reject tokens whose `iat` is earlier than it.

- [ ] **3. Hide the author's email in public store responses**
  `GET /stores`, `/stores/:id`, `/tags` and the other public routes return each store's `author.email` (and each review author's). Only `password` and the reset fields are excluded today. Add `@Exclude()` to `User.email` and check that `GET /user/account` and the login response still return it. They build their responses from DTOs, so they should.

## Data consistency

- [ ] **4. Lowercase emails**
  Emails are compared exactly as typed, so `Me@x.com` and `me@x.com` can register as two accounts. The original lowercased emails (`normalizeEmail`). Normalize the email in `RegisterUserDto`, `UpdateAccountDto`, `LoginDto` and `ForgotPasswordDto` (for example with a `@Transform`), and lowercase existing rows once.

- [ ] **5. Make hearting safe against double requests**
  If two `POST /stores/:id/heart` requests for the same store arrive at the same moment, both can see "not hearted" and try to add it. The second then fails with a 500 on the `user_hearts_store` primary key. In `UserService.toggleHeart()`, insert with `ON CONFLICT DO NOTHING`, or catch the unique violation (`isUniqueViolation`) and treat the store as hearted.

- [ ] **9. Generate store slugs that can't collide**
  `StoreService.generateSlug()` counts the stores whose slug contains the new one (`LIKE %slug%`) and appends count + 1. That number can already be taken: if `coffee-corner` and `coffee-corner-2` exist and `coffee-corner` is deleted, the next "Coffee Corner" gets `coffee-corner-2` again and the save fails with a 500 on the unique `slug` constraint. The substring match also counts unrelated slugs (`tea` matches `green-tea-house`). Match only `slug` and `slug-<n>` and use the highest `n` + 1, and retry on a unique violation (`isUniqueViolation`) to cover concurrent creates.

## API behaviour

- [ ] **11. Return 400 for a non-numeric `page`**
  `GET /stores?page=abc` returns page 1 with 200, although Swagger documents a 400. The global `ValidationPipe` (`transform: true`) converts `'abc'` to `NaN`, and `DefaultValuePipe` then treats `NaN` as missing and substitutes 1. Put the paging parameter in a query DTO (`@Type(() => Number)`, `@IsInt()`, `@Min(1)`, default 1) instead of `DefaultValuePipe` + `ParseIntPipe`, and change the "treats a non-numeric page as page 1" test in `stores.e2e-spec.ts` to expect 400.

## Performance

- [ ] **6. Index store search**
  `GET /stores/search` builds `to_tsvector` for every store on every request. When the data grows, add a GIN index on the same weighted name and description expression. Alternatively, add a stored generated `tsvector` column with a GIN index and query that column.

## Uploads

- [ ] **10. Don't enlarge small store photos**
  `PhotoService.resizeAndUpload()` resizes every photo to 800px wide, so a 400px upload is scaled up to 800px: a bigger file with no extra detail. Decide whether that's wanted. If not, resize only photos wider than 800px and save smaller ones as they are. Update the "enlarges a photo narrower than 800px" test in `photo.service.spec.ts` to match.

## Tests

- [x] **7. Fix the unit tests**
  Done. The scaffold specs were replaced with unit tests on Vitest (services, DTO transforms, helpers) and e2e tests against a PostGIS container (auth and password reset, stores, search, near, top, tags, reviews, hearts and account updates). See CLAUDE.md for how they run.

## Database

- [ ] **8. Replace or harden TypeORM**
  TypeORM is the weakest part of the stack: it's slow-moving, PostGIS needs a hand-written transformer, and the schema comes from `synchronize` with no migrations. Decide between two paths:
  - Keep TypeORM, add migrations (`typeorm migration:generate`) and turn `synchronize` off everywhere.
  - Move to Drizzle or Prisma. Compare how each handles PostGIS `geography` columns, full-text search and the raw spatial queries in `StoreService` before choosing.
