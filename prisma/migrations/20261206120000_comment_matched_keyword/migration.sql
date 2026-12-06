-- AlterTable
-- matched_keyword: the client's business keyword that decided a comment's category (feature 005).
-- Backward compatible: the running release neither reads nor writes the new column.
ALTER TABLE "comment_replies" ADD COLUMN     "matched_keyword" VARCHAR(100);

-- Backfill: comments classified by a business keyword before this column existed carry it only in
-- their reason, written as: business keyword "<keyword>". The keyword may itself contain quotes,
-- so the pattern is anchored at both ends. Only rule decisions qualify: an LLM explanation that
-- happens to look the same is not touched.
UPDATE "comment_replies"
SET "matched_keyword" = left(substring("reason" from '^business keyword "(.+)"$'), 100)
WHERE "decision_basis" = 'RULES'
  AND "reason" LIKE 'business keyword "%"';
