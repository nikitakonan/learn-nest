# Backlog

Follow-ups found while porting `learn-node`. All features from the original are ported; these are improvements on top.

## Security

- [x] **1. Rate-limit auth endpoints**
  Done: `@nestjs/throttler` is a global guard that counts per client IP and per route, with the limits in `src/common/rate-limits.ts`. Login allows 5 attempts a minute and then blocks for 15 minutes, `forgot` allows 3 per 15 minutes, and `register` and `reset` have their own limits. `test/rate-limits.e2e-spec.ts` checks them. Not done: a per-email limit on `forgot`, so many IPs can still flood one inbox.
  `POST /auth/forgot` can be called repeatedly to flood a user's inbox with reset emails, and `POST /auth/login` allows unlimited password guesses. Add `@nestjs/throttler` with tight limits on these routes, for example a few requests per minute per IP, and per email for `forgot`.

- [x] **2. Revoke existing logins after a password reset**
  Done: `User.tokenVersion` goes into each access token as `ver`. `UserService.setPassword()` increments it and `JwtStrategy.validate()` rejects tokens with another version, so a reset revokes every older token; the reset response has a token with the new version. A version counter instead of `passwordChangedAt`, because `iat` has only whole seconds: the token issued by the reset would share its second with the change.
  Access tokens issued before a password reset stay valid until they expire (`JWT_EXPIRES_IN`). Add a `passwordChangedAt` column to `User`, set it in `UserService.setPassword()`, and in `JwtStrategy.validate()` reject tokens whose `iat` is earlier than it.

- [x] **3. Hide the author's email in public store responses**
  Done: `User.email` has `@Exclude()`. Since the move to Prisma (item 8), authors are loaded with only `id` and `name` instead.
  `GET /stores`, `/stores/:id`, `/tags` and the other public routes return each store's `author.email` (and each review author's). Only `password` and the reset fields are excluded today. Add `@Exclude()` to `User.email` and check that `GET /user/account` and the login response still return it. They build their responses from DTOs, so they should.
  The tests exist: `responses.e2e-spec.ts` has "hides the authors' emails" for every route that returns an author, marked `it.fails`, and checks that the account and login still return the user's own email. 

- [ ] **19. Make a password reset link single-use when it's sent twice at once**
  `AuthService.resetPassword()` checks the token (`checkResetToken()`) and then sets the password (`UserService.setPassword()`) in a separate query, with a bcrypt hash in between. Two requests with the same link sent at the same moment both pass the check, both return 200 with a login, and the password of whichever finishes last wins. Replace the check and the update with one conditional statement: hash the new password first, then `UPDATE "user" SET password = :hash, "resetPasswordToken" = NULL, "resetPasswordExpires" = NULL WHERE "resetPasswordToken" = :tokenHash AND "resetPasswordExpires" > now() RETURNING id, name, email`, and return 400 when no row comes back. When item 2 is done, set `passwordChangedAt` in the same statement. A transaction alone wouldn't fix it: under READ COMMITTED both requests still read the token before either clears it.
  The test exists and is marked `it.fails` in `auth.e2e-spec.ts` ("accepts a link only once when it is used twice at the same moment"). The bcrypt hash between the check and the update makes the race happen every time.

## Data consistency

- [x] **4. Lowercase emails**
  Done: `UserService` lowercases every email it saves or looks up (`normalizeEmail()`), which covers register, login, forgot password and account changes in one place. The migration `lowercase_user_emails` lowercases existing rows, and stops if two accounts differ only in case, so they can be merged by hand first.
  Emails are compared exactly as typed, so `Me@x.com` and `me@x.com` can register as two accounts. The original lowercased emails (`normalizeEmail`). Normalize the email in `RegisterUserDto`, `UpdateAccountDto`, `LoginDto` and `ForgotPasswordDto` (for example with a `@Transform`), and lowercase existing rows once.

- [ ] **5. Make hearting safe against double requests**
  If two `POST /stores/:id/heart` requests for the same store arrive at the same moment, both can see "not hearted" and try to add it. The second then fails with a 500 on the `_Hearts` primary key. In `UserService.toggleHeart()`, insert with `ON CONFLICT DO NOTHING`, or catch the unique violation (`isUniqueViolation`) and treat the store as hearted.

- [ ] **20. Return 404 when a store is deleted during a review or heart**
  `POST /stores/:id/reviews` and `POST /stores/:id/heart` check that the store exists (`StoreService.ensureExists()`) and then insert. If the store is deleted in between, the insert breaks the foreign key and the request fails with a 500. The data stays consistent; only the status is wrong. With Prisma, the `connect` to a missing store fails with code `P2025` (and a plain foreign key violation with `P2003`). Add a helper next to `isUniqueViolation()` for these, and turn the error into a `NotFoundException` in `ReviewService.create()` and `UserService.toggleHeart()`. Item 5 changes `toggleHeart()` too, so doing them together is easiest. A transaction wouldn't help: under READ COMMITTED the delete can still commit between the check and the insert.
  The tests exist and are marked `it.fails` in `reviews.e2e-spec.ts` ("returns 404 when the store is deleted while the review is saved") and `user.e2e-spec.ts` ("returns 404 when the store is deleted while it is hearted"). They delete the store from inside a spy on `ensureExists()`, so the race happens every time.

- [x] **9. Generate store slugs that can't collide**
  Done: `generateSlug()` takes the highest number + 1, and `saveWithUniqueSlug()` retries up to 3 times on a unique violation.
  `StoreService.generateSlug()` counts the stores whose slug contains the new one (`LIKE %slug%`) and appends count + 1. That number can already be taken: if `coffee-corner` and `coffee-corner-2` exist and `coffee-corner` is deleted, the next "Coffee Corner" gets `coffee-corner-2` again and the save fails with a 500 on the unique `slug` constraint. The substring match also counts unrelated slugs (`tea` matches `green-tea-house`). Match only `slug` and `slug-<n>` and use the highest `n` + 1, and retry on a unique violation (`isUniqueViolation`) to cover concurrent creates.
  The tests exist and are marked `it.fails` in `stores.e2e-spec.ts` ("does not reuse a number that is still taken after a delete" and "ignores other slugs that merely contain the new one"). The concurrent case is covered by unit tests of the retry, and by an e2e test that creates three stores with the same name at once (which may or may not race).

## API behaviour

- [x] **11. Return 400 for a non-numeric `page`**
  Done: `PageQueryDto` validates `page`.
  `GET /stores?page=abc` returns page 1 with 200, although Swagger documents a 400. The global `ValidationPipe` (`transform: true`) converts `'abc'` to `NaN`, and `DefaultValuePipe` then treats `NaN` as missing and substitutes 1. Put the paging parameter in a query DTO (`@Type(() => Number)`, `@IsInt()`, `@Min(1)`, default 1) instead of `DefaultValuePipe` + `ParseIntPipe`. The test exists and is marked `it.fails` in `stores.e2e-spec.ts` ("rejects page=abc / page=2abc with 400"). `page=1.5` already returns 400, but the message ("numeric string is expected") doesn't name the parameter.

- [x] **12. Let review authors edit and delete their reviews**
  Done: `PATCH` and `DELETE /stores/:storeId/reviews/:id`.
  Reviews can only be created today (`POST /stores/:storeId/reviews`). Add `PATCH /stores/:storeId/reviews/:id` (partial `text` and/or `rating`, same validation as `CreateReviewDto`) and `DELETE /stores/:storeId/reviews/:id`, both behind `JwtAuthGuard` and allowed only for the review's author (403 for anyone else, including the store's author; 404 if the review doesn't exist or belongs to another store). Users may post several reviews of the same store, and store authors may review their own stores, so neither is restricted. Write the e2e tests first: author edits and deletes, other user gets 403 with the review unchanged, anonymous gets 401, wrong store id gets 404, and `/stores/top` averages change after an edit or delete.

- [x] **13. Create missing tags, matching names case-insensitively**
  Done: `Tag.name` is a unique `citext` column, and `StoreService.findOrCreateTags()` inserts with `ON CONFLICT DO NOTHING` and reads the tags back. Existing databases need the one-time `ALTER` in the README.
  `POST /stores` and `PATCH /stores/:id` link only tags that already exist and silently drop the rest (`StoreService.findTags()`), and only the seed script creates tags. A store sent with only unknown tags is therefore saved with none, although `CreateStoreDto` requires at least one. Matching is also case-sensitive, so `wifi` doesn't find `Wifi`. Create the tags that don't exist, match names case-insensitively, and keep the casing of whichever spelling was created first. Add a case-insensitive unique index on the tag name (for example on `lower(name)`), insert with `ON CONFLICT DO NOTHING` and read the tags back, so two requests at once can't create the same tag twice. Make `GET /tags/:tag` case-insensitive too. The tests exist and are marked `it.fails` in `stores.e2e-spec.ts` (the `tags` block under `POST /stores`, and "matches the tag whatever its case" under `GET /tags`): unknown tags are created on POST and PATCH, `wifi` reuses `Wifi`, a tag repeated in one request is linked once, two stores adding the same new tag at once create it once, and `/tags/wifi` lists the `Wifi` stores.

- [x] **14. Limit field lengths and upload size**
  Done, in the DTOs (`MaxLength`, `ArrayMaxSize` and the new `MaxBytes` for passwords) and, for photos, with item 18. The database columns are still unbounded `varchar`: changing them needs a migration (item 8).
  No string field has a maximum length (the columns are unbounded `varchar`), and `FileInterceptor` has no `limits`, so a photo of any size is buffered in memory. Add these limits:
  - Store `name` 1–100 characters, `address` 1–200, `description` up to 2000.
  - Tag names 1–30 characters, at most 10 tags per store.
  - Review `text` 1–1000 characters.
  - User `name` 1–100 characters, `email` up to 254.
  - `password` 8–72 bytes. bcrypt ignores everything after 72 bytes, so two longer passwords that share their first 72 bytes both work. Check the byte length (`Buffer.byteLength`), because non-ASCII characters take more than one byte.
  - Search `q` up to 100 characters.
  - Photos up to 5 MB (multer `limits.fileSize`, which Nest turns into a 413), JPEG or PNG only (jimp 0.22 can't read WebP or HEIC), and at most 25 megapixels. jimp decodes the whole image into memory, so a small, highly compressed image with huge dimensions can use gigabytes. Read the dimensions from the header before decoding.

  The tests exist in `limits.e2e-spec.ts`: a value at each limit is accepted, and one just over it is rejected without saving anything. The rejections are marked `it.fails`, except the 255-character email, which `@IsEmail()` already rejects.

## Performance

- [ ] **6. Index store search**
  `GET /stores/search` builds `to_tsvector` for every store on every request. When the data grows, add a GIN index on the same weighted name and description expression. Alternatively, add a stored generated `tsvector` column with a GIN index and query that column.

## Uploads

- [ ] **10. Don't enlarge small store photos**
  `PhotoService.resizeAndUpload()` resizes every photo to 800px wide, so a 400px upload is scaled up to 800px: a bigger file with no extra detail. Decide whether that's wanted. If not, resize only photos wider than 800px and save smaller ones as they are. Update the "enlarges a photo narrower than 800px" test in `photo.service.spec.ts` to match.

- [x] **15. Delete photos that are no longer used**
  Done: `PhotoService.delete()`. A new photo is also deleted when saving its store fails.
  Deleting a store, or replacing its photo through `PATCH /stores/:id`, leaves the old file in `UPLOADS_FOLDER`. Delete the old file once the database change has succeeded. If deleting the file fails, log the error and don't fail the request. The tests exist and are marked `it.fails` in `stores.e2e-spec.ts` ("deletes the store's photo" and "deletes the old photo when a new one replaces it"). "deletes the store even when its photo file is already gone" passes today and must keep passing.

- [x] **18. Reject photos jimp can't read, and name files by their real type**
  Done, with the photo limits of item 14: only JPEG and PNG are accepted (detected from the content), a decoding error is a 400, and `PhotoService` names the file after the type in its header.
  `FileTypeValidator` checks the file's magic bytes and accepts any `image/*` type, so two kinds of upload get past it and fail later:
  - Images that jimp can't decode return a 500: a truncated PNG (pngjs throws) or a WebP or HEIC image ("Unsupported MIME type"). Accept only the types jimp reads (JPEG and PNG, see item 14), and turn a decoding error in `PhotoService.resizeAndUpload()` into a 400.
  - `PhotoService` takes the extension from the MIME type the client declared (`file.mimetype`), not the detected one. A PNG sent as `image/x-anything` is saved as `<uuid>.x-anything`, and `ServeStaticModule` then serves it with the wrong content type. Set `overrideMimeType: true` on the validator, or take the extension from the decoded image.

  The e2e tests exist and are marked `it.fails` in `stores.e2e-spec.ts` ("rejects a truncated PNG / a WebP image with 400" and "saves a PNG as .png whatever type the client declares"). Remove `.fails` with the fix.

## Tests

- [x] **7. Fix the unit tests**
  Done. The scaffold specs were replaced with unit tests on Vitest (services, DTO transforms, helpers) and e2e tests against a PostGIS container (auth and password reset, stores, search, near, top, tags, reviews, hearts and account updates). See CLAUDE.md for how they run.

- [x] **16. Run the checks in CI**
  Nothing runs the tests automatically. `pnpm lint` always runs with `--fix`, so it can't be used as a check, and it currently fails on `src/sample/index.ts`. Add a `lint:check` script without `--fix`. Add a GitHub Actions workflow for every push and pull request that runs `pnpm install --frozen-lockfile`, `tsc --noEmit`, `lint:check`, `pnpm test` and `pnpm test:e2e` (Ubuntu runners have Docker). Also fix two problems in the e2e setup:
  - `test/setup/global-setup.ts` always requests `linux/amd64`, even when `E2E_POSTGIS_IMAGE` names another image. Only force the platform for the default image.
  - `test/setup/env.ts` creates a temporary uploads folder for each test file and never deletes it.

- [x] **17. Fill the gaps in the e2e tests**
  Done, in `access`, `responses` and the existing e2e specs. The `email` check waits for item 3, and the photo cases that return 500 became item 18. These were gaps in the tests, not known bugs:
  - **Permissions:** a table of every protected route against an anonymous user (401), another user (403 where it applies) and the author. `DELETE /stores/:id` has no 401 test today.
  - **Body fields:** `author` and `id` in the body of `POST /stores`, `PATCH /stores/:id` and `POST /stores/:id/reviews` are rejected with 400.
  - **Tokens:** expired tokens, `alg: none` tokens and non-Bearer `Authorization` headers are rejected with 401.
  - **Error format:** error bodies have the `statusCode`, `message` and `error` shape that `ErrorResponseDto` documents.
  - **Rejected requests change nothing:** invalid reviews, store PATCHes, account PATCHes, and `POST /stores` without a photo or with a non-image all leave the data and the uploads folder unchanged. Also assert the error message, not only the status.
  - **Cascade:** deleting a store deletes its rows in the `review` table.
  - **Smaller gaps:**
    - `/stores/top` returns at most 8 stores.
    - `POST /auth/reset/:token` rejects a password that is too short.
    - `POST /auth/forgot` rejects an invalid email.
    - A file sent as `image/png` that isn't an image gets a 400, not a 500.
  - **Intended behaviour:** state it directly in tests. A user may post several reviews of the same store, and a store's author may review it.
  - **Sensitive fields:** no public response contains `password`, the reset fields or, once item 3 is done, `email`.

## Database

- [x] **8. Replace or harden TypeORM**
  Done: moved to Prisma 7 with migrations in `prisma/migrations`. `store.coordinates` is a PostGIS column generated by Postgres from `lat` and `lng`; search and `/stores/near` use raw SQL. The e2e tests run on the migrated schema.
  TypeORM is the weakest part of the stack: it's slow-moving, PostGIS needs a hand-written transformer, and the schema comes from `synchronize` with no migrations. Decide between two paths:
  - Keep TypeORM, add migrations (`typeorm migration:generate`) and turn `synchronize` off everywhere.
  - Move to Drizzle or Prisma. Compare how each handles PostGIS `geography` columns, full-text search and the raw spatial queries in `StoreService` before choosing.
