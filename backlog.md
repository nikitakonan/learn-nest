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

## Performance

- [ ] **6. Index store search**
  `GET /stores/search` builds `to_tsvector` for every store on every request. When the data grows, add a GIN index on the same weighted name and description expression. Alternatively, add a stored generated `tsvector` column with a GIN index and query that column.

## Tests

- [ ] **7. Fix the unit tests**
  Most `*.spec.ts` files are unchanged Nest scaffolding and fail. Jest can't resolve the absolute `src/...` imports (add a `moduleNameMapper`, or switch those imports to relative ones), and the specs don't provide mocked repositories or services. Then add real tests for the logic added during the port: store update and ownership, paging, search input handling, hearts, password reset, and duplicate-email handling.
