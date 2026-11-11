# Backlog

Features from `learn-node` that are still missing or incomplete in the NestJS rewrite.

## Stores

- [x] **1. Implement store update**
  `PATCH /stores/:id` is a stub: `StoreService.update` has a `TODO` and returns a placeholder string. Persist the changes from `UpdateStoreDto`: name, description, address/location, and tags (map tag names to `Tag` entities, as `create` does). Support an optional photo upload with resizing, as the original `/add/:id` route did with `upload` and `resize`. Return the updated store.

- [x] **2. Restrict store update/delete to the author**
  Any authenticated user can currently update or delete any store. Check that `req.user` is the store's `author` and return `403 Forbidden` otherwise.

- [x] **3. Get store by slug**
  The original `getStore` looked stores up by slug (`/stores/:slug`) and populated `author` and `reviews`. `GET /stores/:id` currently looks up by UUID with no relations. Add a slug lookup (e.g. `GET /stores/slug/:slug`, or accept either form) and load the `author`, `tags` and `reviews` relations.

- [ ] **4. Reject out-of-range pages**
  `GET /stores?page=N` should return `400 Bad Request` ("No such page N") when the page is past the end, as the original did. The check is commented out in `StoreService.findAll`. Also reject `page < 1`.

- [ ] **5. Top stores**
  Add `GET /stores/top` (original: `GET /top`). Return stores ranked by average review rating, with their review count and average rating. Port the Mongo `getTopStores` aggregation, which only included stores with at least 2 reviews and returned the top 10.

- [ ] **6. Tags list and stores by tag**
  Add `GET /tags` and `GET /tags/:tag` (original: `getStoresByTag`). Return the list of tags with how many stores use each (port of `getTagsList`), plus the stores for the selected tag (all stores if no tag is given).

- [ ] **7. Store search**
  Add `GET /stores/search?q=` (original: `GET /search`). Search store name and description, return at most 5 results ordered by relevance. Use `ILIKE` or Postgres full-text search in place of Mongo's `$text`.

- [ ] **8. Store coordinates**
  `Location.coordinates` exists as a `point` column but is never set. Accept `lat`/`lng` in `CreateStoreDto`/`UpdateStoreDto` (or geocode the address) and store them, so that geo search (task 9) has data to query.

- [ ] **9. Stores near a location**
  Add `GET /stores/near?lat=&lng=` (original: `mapStores`). Return up to 10 stores within 10 km of the given point, with only `slug`, `name`, `description`, `location` and `photo`. Depends on task 8.

## Hearts

- [ ] **10. Heart / unheart a store**
  Add `POST /stores/:id/heart` (authenticated). Return `404` if the store doesn't exist; otherwise remove the store from the user's `hearts` if it is already there, or add it if not. Return the updated hearts list. The `User.hearts` many-to-many relation already exists.

- [ ] **11. List hearted stores**
  Add `GET /user/hearts` (authenticated, original: `GET /hearts`). Return the stores the current user has hearted.

## Reviews

- [ ] **12. Add a review**
  `ReviewController` and `ReviewService` are empty. Add `POST /stores/:id/reviews` (authenticated, original: `POST /reviews/:id`) with a `CreateReviewDto` (`text`: required string, `rating`: integer 1–5). Set `author` from the current user and `store` from the route param, and return `404` if the store doesn't exist.

- [ ] **13. Return reviews with a store**
  Add a `reviews` one-to-many relation on `Store` (inverse of `Review.store`) so that a store's reviews can be loaded with it (task 3) and used for top stores (task 5).

## User account

- [ ] **14. Update account**
  Add `PATCH /user/account` (authenticated, original: `POST /account`) to update the current user's `name` and `email`. Validate the email and return `400` (or `409`) if it is already taken.

- [ ] **15. Forgot password**
  Add `POST /auth/forgot` with `{ email }`. Generate a random `resetPasswordToken`, set `resetPasswordExpires` to one hour from now, and email a reset link. Needs a mail service (the original used `handlers/mail.ts`). Return the same response whether or not the email exists, so that the endpoint can't be used to find out which emails are registered.

- [ ] **16. Reset password**
  Add `GET /auth/reset/:token` (check that the token is valid and not expired) and `POST /auth/reset/:token` with `{ password, passwordConfirm }`. Check that the passwords match, hash the new password, clear the reset fields, and return a login token. Depends on task 15.

## Auth fixes

- [ ] **17. Handle unknown email on login**
  `AuthService.validateUser` reads `user.password` when `user` is `null`, so an unknown email gives `500` instead of `401`. Return `null` early when no user is found.

- [ ] **18. Match the original login response**
  The original v2 login returned `expiresIn`, `issued` and `user { id, name, email, hearts }` along with the token. Nest returns only `access_token`. Add the user info (and expiry) to the response if the frontend uses it.

- [ ] **19. Confirm password on register**
  The original registration required `password-confirm` to equal `password`. Add a `passwordConfirm` field to `RegisterUserDto` and check that it matches. Also return `400` with a clear message when the email is already registered, instead of a database error.

- [ ] **20. Remove the unique constraint on `User.password`**
  `User.password` is marked `unique: true`, which is a mistake. Remove it (and add a migration if migrations are used).
