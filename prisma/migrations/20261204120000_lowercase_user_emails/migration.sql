-- The app now stores emails in lowercase and looks them up in lowercase
-- (normalizeEmail() in src/user/user.service.ts), so lowercase the emails
-- saved before that. Otherwise users who registered with capitals couldn't
-- log in.

-- Two accounts whose emails differ only in case would collide on the unique
-- email index. Stop with a clear message instead, without printing the emails:
-- such accounts have to be merged or one of them renamed by hand first. Find
-- them with:
--   SELECT lower(email), array_agg(id) FROM "user"
--   GROUP BY lower(email) HAVING count(*) > 1;
DO $$
DECLARE
  duplicates integer;
BEGIN
  SELECT count(*) INTO duplicates
  FROM (
    SELECT lower(email) FROM "user" GROUP BY lower(email) HAVING count(*) > 1
  ) AS d;
  IF duplicates > 0 THEN
    RAISE EXCEPTION '% email(s) belong to more than one account when case is ignored; merge those accounts before applying this migration', duplicates;
  END IF;
END $$;

UPDATE "user" SET email = lower(email) WHERE email <> lower(email);
