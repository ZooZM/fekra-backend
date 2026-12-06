# Data Model: Business Keywords and Instagram Tokens in the Dashboard

**Feature**: [spec.md](./spec.md) · **Research**: [research.md](./research.md)

One additive migration (§1), one changed update rule (§2) and the dashboard's view models (§4–§6).
No new table, enum, environment variable or dependency.

## 1. `CommentReply` (`comment_replies`): new `matchedKeyword`

| Field | Column | Type | Null | Notes |
|---|---|---|---|---|
| `matchedKeyword` | `matched_keyword` | `VARCHAR(100)` | yes | The business keyword that decided the category, exactly as the client stored it. `NULL` when no business keyword decided it: other rules, AI model, safe fallback, and rows from before the business-keywords feature that the backfill doesn't match. |

**Rules**

- It is set only when `decisionBasis = RULES` and the business-keyword rule matched. Every other
  path writes `NULL`.
- A reclassification (the upsert's update branch) always writes it, so a stale value is cleared.
- The length matches `BusinessKeywordSchema` (`text(100)`) and the Zod `max(100)` on the write
  schema (Principle VI: columns bounded like their Zod schema).
- It gets no index: nothing filters on it in this feature (filtering is out of scope).

**Prisma**

```prisma
model CommentReply {
  // ...existing fields...
  // The client's business keyword that decided the label (feature 005); null otherwise
  matchedKeyword String?               @map("matched_keyword") @db.VarChar(100)
  // ...
}
```

**Migration** `prisma/migrations/<ts>_comment_matched_keyword/migration.sql` (created with
`prisma migrate dev --name comment_matched_keyword`, then the backfill appended):

```sql
-- AlterTable
-- matched_keyword: the client's business keyword that decided a comment's category (feature 005).
-- Backward compatible: the running release neither reads nor writes the new column.
ALTER TABLE "comment_replies" ADD COLUMN "matched_keyword" VARCHAR(100);

-- Backfill: comments classified by a business keyword before this column existed carry it only in
-- their reason, written as: business keyword "<keyword>". The keyword may itself contain quotes,
-- so the pattern is anchored at both ends. Only rule decisions qualify: an LLM explanation that
-- happens to look the same is not touched.
UPDATE "comment_replies"
SET "matched_keyword" = left(substring("reason" from '^business keyword "(.+)"$'), 100)
WHERE "decision_basis" = 'RULES'
  AND "reason" LIKE 'business keyword "%"';
```

The business-keywords feature reached production on 2026-12-06, so the `UPDATE` touches few or no
rows. It scans `comment_replies` once at deploy time.

## 2. `Client.commentReplyConfig.business_keywords`: update rule (existing JSON field)

The shape is unchanged (`BusinessKeywordsSchema` in `src/common/zod/json-columns.schema.ts`):

| Field | Type | Rules |
|---|---|---|
| `keyword` | string | trimmed, 1–100 characters |
| `category` | `inquiry` \| `engagement` \| `complaint` \| `spam` \| `insult` | — |
| (list) | array | at most 200 items; keywords unique, case ignored; order kept as given |

**New rule** in `ClientsService.update` (research R2):

| `PATCH /clients/{id}` body | Stored `business_keywords` after a successful save |
|---|---|
| no `commentReplyConfig` | unchanged (as before) |
| `commentReplyConfig` **without** `business_keywords` | **unchanged** (before: removed) |
| `commentReplyConfig.business_keywords: []` | removed: the client has none |
| `commentReplyConfig.business_keywords: [ ... ]` | replaced by the given list, in the given order |

The merge happens only when the stored row's `version` equals the submitted `version`. Otherwise
the save fails with `409 CLIENT_VERSION_CONFLICT`, as before. Setting a token never changes
`version`.

## 3. `CommentRecord` (API response): new field

| Field | Type | Notes |
|---|---|---|
| `matchedKeyword` | `string \| null` | From §1. Additive: older dashboards ignore it. |

`CSV_COLUMNS` (the comments download) does **not** gain this field (FR-021).

## 4. Dashboard: Keywords tab form values

```ts
type KeywordCategory = 'inquiry' | 'engagement' | 'complaint' | 'spam' | 'insult'

type KeywordRow = { keyword: string; category: KeywordCategory }

type KeywordsFormValues = { rows: KeywordRow[] }   // react-hook-form + useFieldArray
```

| Check (`keywords-schema.ts`) | Where shown | Message key |
|---|---|---|
| blank after trim | the row's keyword input | `form.errors.required` |
| longer than 100 after trim | the row's keyword input | `keywords.errors.tooLong` |
| same as an earlier row (trim, case ignored) | the later row's keyword input | `keywords.errors.duplicate` |
| more than 200 rows | the list (and "Add" is disabled at 200) | `keywords.errors.max` |
| starts or ends with a non-letter/digit | the row, as a hint (not an error) | `keywords.hints.punctuation` |

Saving sends `toKeywordsBody(values, client)`:

```ts
{
  version: client.version,
  commentReplyConfig: {
    ...client.commentReplyConfig,
    business_keywords: values.rows.map((r) => ({ keyword: r.keyword.trim(), category: r.category })),
  },
}
```

## 5. Dashboard: paste result (`keyword-paste.ts`)

```ts
type PasteRejection = {
  line: number      // 1-based, counting every line of the paste, blank lines included
  text: string      // the original line, put back in the paste box
  reason: 'noArrow' | 'emptyKeyword' | 'tooLong' | 'unknownCategory' | 'duplicate' | 'overLimit'
}

type PasteResult = { added: KeywordRow[]; rejected: PasteRejection[] }

function parseKeywordLines(
  text: string,
  opts: {
    existing: readonly KeywordRow[]                    // rows already in the form, saved or not
    max: number                                        // 200
    categoryNames: ReadonlyMap<string, KeywordCategory> // English values + Arabic labels, normalized
  },
): PasteResult
```

The checks run in the order of `reason` above. A line takes the first reason that applies.

## 6. Dashboard: client form and token view models

**`ClientFormValues`** gains:

| Field | Create | Edit | Rules |
|---|---|---|---|
| `accessToken` | optional | unused | trimmed |
| `instaAccessToken` | optional | unused | trimmed |
| `hasInstaToken` | `false` | `original.hasInstaAccessToken` | not sent; drives the edit refine |

| Refine | Applies to | Path | Message key |
|---|---|---|---|
| at least one token | create | `accessToken` | `form.errors.needAToken` |
| an Instagram token needs `instaAccountId` | create | `instaAccessToken` | `form.errors.instaTokenNeedsAccount` |
| `instaAccountId` can't be cleared while `hasInstaToken` | edit | `instaAccountId` | `form.errors.instaAccountNeededByToken` |

**Token rows on the details page** (from `ClientRecord`):

| Row | Status from | Action |
|---|---|---|
| Facebook Page token | `hasAccessToken` | "Set" if false, "Replace" if true → `PUT /clients/{id}/access-token` |
| Instagram token | `hasInstaAccessToken` | without `instaAccountId`: none, with the text "Add the Instagram account ID first" and an edit link. Otherwise "Set" or "Replace" → `PUT /clients/{id}/instagram-access-token` |

`CreateClientBody` becomes
`{ ..., accessToken?: string; instaAccessToken?: string }`, with at least one of them present.
