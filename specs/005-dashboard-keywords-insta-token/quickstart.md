# Quickstart: Business Keywords and Instagram Tokens in the Dashboard

How to build, check and release feature 005. Two repositories, released in order: backend first,
then the dashboard (research R9).

## 1. Backend (this repository, branch `005-dashboard-keywords-insta-token`)

```bash
# schema + migration (then append the backfill UPDATE from data-model.md §1 to migration.sql)
npx prisma migrate dev --name comment_matched_keyword
npx prisma generate

npm run lint:check && npm run build
npm test                                  # unit
npm run test:e2e -- --forceExit           # needs PostgreSQL + Redis (compose.yml)
npm run openapi:export                    # then commit openapi/openapi.json
git diff --exit-code openapi/openapi.json # CI runs the same check
npm run postman:export                    # after editing the two Postman requests
```

The Postman requests to update:

- `Clients/Update Client.request.yaml`: the `business_keywords` rule (omitted keeps, `[]`
  clears), with the two examples from the contract.
- `Comments/List Classified Comments.request.yaml`: `matchedKeyword` in the example response.

## 2. Backend checks by hand

```sql
-- after `prisma migrate dev`: the backfill touched only rule decisions by a business keyword
SELECT matched_keyword, reason, decision_basis
FROM comment_replies
WHERE matched_keyword IS NOT NULL
ORDER BY created_at DESC
LIMIT 20;

-- nothing that looks like a keyword reason was missed
SELECT count(*) FROM comment_replies
WHERE decision_basis = 'RULES' AND reason LIKE 'business keyword "%"' AND matched_keyword IS NULL;  -- expect 0
```

```bash
# PATCH without business_keywords keeps them (R2). $C = client id, $V = its current version
curl -s -X PATCH "$API/clients/$C" -H "Authorization: Bearer $ADMIN" -H 'Content-Type: application/json' \
  -d '{"version":'$V',"commentReplyConfig":{"enabled":true,"likes_enabled":true,"inquiry_can_dm":[],"inquiry_can_not_dm":[],"engagement":[]}}' \
  | jq '.commentReplyConfig.business_keywords'      # → the stored list, unchanged

# a comment containing a keyword reports it
curl -s "$API/comment-replies?clientId=$C&limit=5" -H "Authorization: Bearer $ADMIN" \
  | jq '.data[] | {comment, reason, matchedKeyword}'
```

## 3. Dashboard (`../fekra-dashboard`, its own branch)

```bash
# point the dashboard at the backend commit that contains 005 (the merge commit on main)
git -C ../fekra-backend rev-parse origin/main > backend-version.txt
npm run api:types            # regenerates src/api/schema.d.ts from ../fekra-backend/openapi/openapi.json

npm run typecheck && npm run lint && npm run i18n:check
npm test                     # Vitest + MSW
npm run e2e                  # Playwright (en + ar, axe) against the pinned backend
```

Build order inside the dashboard: **US2** (the keyword pass-through in `settingsBody`) →
**US1** (Keywords tab) → **US3** (paste) → **US4** (tokens) → **US5** (comments). US2 can be
released alone.

## 4. Acceptance walk-through (staging or local)

| Story | Do | Expect |
|---|---|---|
| US1 | Client → Keywords → add `فكره` / Inquiry → Save | "Saved… next comment". The details show "1 keyword" |
| US1 | Add `x12` while `X12` exists | The row is marked duplicate; Save is blocked |
| US2 | Edit the client's brand voice → Save | The Keywords tab still shows the same list |
| US2 | Two tabs: save the Keywords tab in one, then the edit form in the other | The second save shows the conflict banner; nothing is overwritten |
| US3 | Paste `فكره -> inquiry`, `سعر -> inquery`, `منافس -> spam` → Add lines | 2 added; "line 2: unknown category" with the allowed names; the box keeps line 2 |
| US3 | Paste `فكره -> استفسار` | Added as Inquiry |
| US4 | New client with only an Instagram token and its account ID | Created; details: Page token "Not set", Instagram "On file" |
| US4 | New client with an Instagram token but no account ID | Blocked: "needs the Instagram account ID" |
| US4 | Details of a client with no Instagram account ID | Instagram row: "Add the Instagram account ID first" + edit link |
| US5 | Post a comment containing a keyword on the client's page → Comments | Reason "Business keyword «فكره»" (en) / "كلمة مفتاحية للعميل «فكره»" (ar). Decided by: Rules |
| SC-004 | Add a keyword, then comment within a minute | Classified by the keyword (the cache is cleared on save) |

## 5. Release

1. **Backend**: open the PR → CI (lint, build, unit, e2e, `openapi.json` check) → merge to `main`.
   The pipeline runs `prisma migrate deploy` (the column and the backfill), starts the new image
   and polls `/health`. From this deploy on, the dashboard already in production no longer
   deletes keywords (R2).
2. **Dashboard**: open the PR with the new `backend-version.txt` → CI (check + e2e against that
   commit) → merge → the dashboard workflow deploys.
3. **Verify in production**: run the §2 `SELECT` checks against production through the usual
   access path, and do the US1 and US5 rows of §4 on one real client.

**Rollback**: backend: redeploy the previous image. The new column is ignored, and rows the old
release reclassifies may keep a stale `matched_keyword` until they are classified again
(research R1). Dashboard: redeploy the previous build. With the backend rule (R2) in place, it no
longer deletes keywords.
