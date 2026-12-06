# Implementation Plan: Business Keywords and Instagram Tokens in the Dashboard

**Branch**: `005-dashboard-keywords-insta-token` | **Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `specs/005-dashboard-keywords-insta-token/spec.md`

## Summary

The backend already supports per-client business keywords and Instagram tokens (merged and
deployed on 2026-12-06). This feature lets administrators use both from the dashboard and closes
a data-loss bug the merge exposed.

This repository supplies two small changes:

- **Keep keywords on partial updates** (US2, research R2): `PATCH /clients/{id}` with a
  `commentReplyConfig` that omits `business_keywords` now keeps the stored list (`[]` clears it).
  The deployed dashboard rebuilds `commentReplyConfig` without keywords on every save, so today it
  deletes them. This fix protects it as soon as the backend deploys.
- **The matched keyword on each comment** (US5, R1): a nullable column
  `comment_replies.matched_keyword`, set by the classifier when a business keyword decides the
  category, backfilled from older reasons, and returned as `CommentRecord.matchedKeyword`. The
  dashboard never parses the English `reason`.

`fekra-dashboard` supplies the screens, built against
[contracts/dashboard-ui.md](./contracts/dashboard-ui.md):

- the client form passes stored keywords through (US2, R4);
- a **Keywords** tab with its own save, row editing and a `keyword -> category` paste box
  (US1, US3; R3, R5, R6);
- Instagram tokens: either token on create, an Instagram token requires the account ID,
  per-token status and Set/Replace on the details page (US4, R7);
- the matched keyword in the Comments list, in both languages (US5, R8).

## Technical Context

**Language/Version**: TypeScript 5 on Node.js 22 LTS (backend). React 19 + Vite (dashboard,
separate repository).
**Primary Dependencies**:
- **Backend**: NestJS 11, Prisma 7 (pg adapter), Zod 4 + nestjs-zod, ioredis. No new dependency.
- **Dashboard**: Mantine 9, TanStack Query 5, react-hook-form 7 + `@hookform/resolvers`, Zod 4,
  i18next, `openapi-fetch` with types from `openapi-typescript`. No new dependency.

**Storage**:
- **PostgreSQL**: one additive migration: `comment_replies.matched_keyword VARCHAR(100) NULL`,
  plus a one-time backfill `UPDATE` (data-model §1).
- Keywords stay in the existing `clients.comment_reply_config` JSON column.
- **Redis**: unchanged. Saving a client already clears its cached workflow data (feature
  `business-keywords`), so new keywords apply to the next comment (SC-004).

**Testing**:
- **Backend**: Jest unit tests with mocked repositories. supertest e2e against PostgreSQL and
  Redis.
- **Dashboard**: Vitest + MSW. Playwright + axe in English and Arabic, against the backend
  pinned in `backend-version.txt`.

**Target Platform**: the existing GCP VM (Docker Compose: api, dashboard, caddy, redis,
postgres). Desktop browsers.
**Project Type**: Web service plus a single-page app, in two repositories.
**Performance Goals**:
- A keyword change applies to the next comment, within 1 minute (SC-004). The existing
  cache clearing on save already provides this.
- The Keywords tab with 200 rows renders and validates without noticeable delay. A 50-line paste
  parses instantly (pure function, O(lines × existing)).
- The comment list adds one column read: no extra query, join or index.

**Constraints**:
- **Backend first, compatible with the deployed dashboard** (constitution, Frontend
  Integration). Both backend changes are additive or looser than before.
- **No `reason` parsing in the dashboard** (FR-020). No token value is ever shown or kept
  (FR-014, FR-017).
- **The CSV download is unchanged** (FR-021).
- **The matching rules stay in the backend**: the dashboard only explains them.

**Scale/Scope**:
- **Volume**: about 500 clients, up to 200 keywords each, tens of thousands of comment rows (the
  backfill scans them once).
- **API**: 0 new operations. 2 changed: `PATCH /clients/{id}` (keyword rule) and
  `GET /comment-replies` (new field). See
  [contracts/api-changes.openapi.yaml](./contracts/api-changes.openapi.yaml).
- **Dashboard**: 1 new route (Keywords tab) and 4 changed screens (details, create, edit,
  comments), plus the token dialog.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*
*Source: `.specify/memory/constitution.md` v1.0.0.*

| Gate | Pre-research | Post-design | Notes |
|---|---|---|---|
| **I. Feature modules** | ✅ | ✅ | Each change stays in the module that owns it. The keyword rule is in `ClientsService.update`, using the repository interface (`findById`), not Prisma. The matched keyword flows from the classifier (`inbox`) through `CommentsService.save` (exported), into `comments` (schema, repository, mapper). No new module and no cross-module repository access. |
| **II. Zod input contract** | ✅ | ✅ | No new HTTP input. `SaveCommentReplySchema` and `ReclassifyCommentSchema` gain `matchedKeyword` (`z.strictObject` kept, `max(100)` matches the column). `business_keywords` keeps `BusinessKeywordsSchema`. `comment_reply_config` is still parsed on read through the existing reader. |
| **III. HTTP contract** | ✅ | ✅ | Additive: `CommentRecord.matchedKeyword` (nullable). Looser: an omitted `business_keywords` is kept rather than removed (R2). No consumer relies on the old behavior, since the field reached production the same day. No status code, `errorCode` or route changes. `openapi/openapi.json` is regenerated, and the Postman requests "Update Client" and "List Classified Comments" are updated. |
| **IV. Security** | ✅ | ✅ | No new route. The token endpoints are the existing ADMIN-only ones; the dashboard only calls them. Token values stay write-only: never returned, logged or cached (the dashboard clears its inputs on close). Keywords are business vocabulary, not customer content. |
| **V. Tests** | ✅ | ✅ | Unit specs for every changed unit (research R10): classifier, priority inbox, comments schema, repository and mapper, `ClientsService.update`. e2e: comment list field, CSV header unchanged, PATCH keep/clear/conflict. Dashboard: Vitest for the parser, schemas and pages; Playwright + axe in en and ar. |
| **VI. Migrations** | ✅ | ✅ | One additive migration: a nullable bounded column, plus a one-time backfill limited to `decision_basis = 'RULES'` rows whose reason matches the keyword pattern. The running release neither reads nor writes the column (backward compatible). Rollback note in research R1. |
| **VII. Async reliability** | ✅ | ✅ | No new async work. Rules still run before the LLM; the classifier only reports which keyword matched. |
| **VIII. Observability & config** | ✅ | ✅ | No new environment variable or log line. `GET /health` is unchanged. |
| **Frontend integration** | ✅ | ✅ | Release order: backend first (R2 makes the deployed dashboard safe), then the dashboard with a bumped `backend-version.txt` and regenerated types. The dashboard branches on `errorCode` and status, never on `message` or `reason`. CORS and auth are unchanged. |
| **Delivery** | ✅ | ✅ | The migration runs through `prisma migrate deploy` in the pipeline. No VM step, and no new secret. |

**Result**: PASS before research and after design. No violation, so Complexity Tracking is
empty.

## Project Structure

### Documentation (this feature)

```text
specs/005-dashboard-keywords-insta-token/
├── spec.md
├── plan.md                               # this file
├── research.md                           # R1–R10 decisions
├── data-model.md                         # matched_keyword column + migration, keyword update rule, dashboard view models
├── quickstart.md                         # local checks, acceptance walk-through, release and rollback
├── contracts/
│   ├── api-changes.openapi.yaml          # changed operations; the generated OpenAPI must agree
│   └── dashboard-ui.md                   # routes, screens, states, errors → UI, i18n keys
├── checklists/requirements.md
└── tasks.md                              # created by /speckit-tasks
```

### Source Code: this repository (`fekra-backend`)

```text
src/
├── inbox/
│   ├── comment-classifier.service.ts (+ .spec.ts)   # Classification.keyword, set by findBusinessKeyword
│   └── priority-inbox.service.ts (+ .spec.ts)       # pass matchedKeyword to CommentsService.save (null off the rules path)
├── comments/
│   ├── schemas/comment-reply.schema.ts (+ .spec.ts) # matchedKeyword on Save/Reclassify; CommentRecordSchema field
│   ├── repositories/comments.repository.impl.ts (+ .spec.ts)  # upsert update branch writes matchedKeyword
│   ├── mappers/comment.mapper.ts (+ .spec.ts)       # matchedKeyword in CommentRecord
│   ├── types/comment.types.ts                       # CommentRecord.matchedKeyword
│   └── comment-export.csv.ts                        # unchanged (explicit columns): covered by the e2e header check
└── clients/
    └── clients.service.ts (+ .spec.ts)              # update(): keep stored business_keywords when omitted (version-matched)

prisma/
├── schema.prisma                                    # CommentReply.matchedKeyword
└── migrations/<ts>_comment_matched_keyword/         # ADD COLUMN + backfill (data-model §1)

test/
├── comment-replies.e2e-spec.ts                      # matchedKeyword in the list (set / null)
├── comments-export.e2e-spec.ts                      # CSV header unchanged
└── clients-admin.e2e-spec.ts                        # PATCH: omitted keeps, [] clears, stale version 409

openapi/openapi.json                                 # regenerated
postman/collections/Social Inbox Automation API/
├── Clients/Update Client.request.yaml               # business_keywords rule + examples
└── Comments/List Classified Comments.request.yaml   # matchedKeyword in the example
```

### Source Code: `fekra-dashboard` (separate repository)

```text
backend-version.txt                                  # → the backend merge commit containing 005
src/
├── api/schema.d.ts                                  # regenerated (npm run api:types)
├── app/router.tsx                                   # + clients/:id/keywords
├── features/client-data/
│   ├── keywords-page.tsx (+ .test.tsx)              # NEW Keywords tab (ClientTabLayout, useFieldArray, paste, save)
│   ├── keywords-schema.ts (+ .test.ts)              # NEW row rules, toKeywordsBody, punctuation hint
│   └── keyword-paste.ts (+ .test.ts)                # NEW parseKeywordLines (pure)
├── features/clients/
│   ├── client-tabs.tsx                              # + 'keywords' tab
│   ├── queries.ts                                   # CreateClientBody tokens optional + instaAccessToken; commentReplyConfig.business_keywords; useReplaceToken(id, kind) invalidates detail
│   ├── detail-page.tsx (+ .test.tsx)                # two token rows (Set/Replace, IG needs account); keyword count + link
│   ├── replace-token-dialog.tsx (+ .test.tsx)       # kind: page | instagram, mode: set | replace
│   ├── create-page.tsx (+ .test.tsx)                # Instagram-only create
│   ├── edit-page.tsx (+ .test.tsx)                  # "applies to next comment" note
│   └── client-form/
│       ├── schema.ts (+ .test.ts)                   # settingsBody keeps business_keywords; token refines; hasInstaToken
│       ├── profile-section.tsx                      # two token inputs on create
│       └── server-errors.ts (+ .test.ts)            # FIELD_MAP + instaAccessToken
├── features/comments/
│   └── comment-row.tsx (+ comments-page.test.tsx)   # matchedKeyword → localized reason
├── i18n/en.json, ar.json                            # keys in dashboard-ui.md
└── test/ handlers.ts, fixtures/clients.ts, fixtures/comments.ts   # keywords, token flags, matchedKeyword
e2e/
├── keywords.spec.ts                                 # NEW add, paste, save, reload; en + ar; axe
├── us2-create-client.spec.ts                        # + Instagram-only client
├── us4-replace-token.spec.ts                        # + Instagram token Set/Replace
└── comments-us3.spec.ts                             # + keyword-decided comment
```

**Structure Decision**: the backend changes stay in the modules that own the data: `clients` for
the update rule, `comments` for the stored field, and `inbox` for where the classifier decides. No
new module, route or table. The dashboard puts the Keywords tab next to the other client-data tabs
in `features/client-data/`, and extends the existing client screens in place. The two repositories
share the contract through `openapi/openapi.json` and `backend-version.txt`.

## Delivery Order

1. **Backend PR** (this branch):
   1. the migration and the Prisma field;
   2. the keyword-preservation rule with its unit and e2e tests (US2's backend half);
   3. the matched keyword: classifier → inbox → comments, with tests (US5's backend half);
   4. `openapi:export`, Postman, `npm run postman:export`.

   Merge and deploy. From here on, the deployed dashboard no longer deletes keywords.
2. **Dashboard PR**:
   1. bump `backend-version.txt` and run `api:types`;
   2. **US2** pass-through, which could ship on its own;
   3. **US1** Keywords tab;
   4. **US3** paste;
   5. **US4** tokens;
   6. **US5** comments reason;
   7. the i18n check, unit tests and e2e.

   Merge and deploy.
3. **Verify** in production (quickstart §5.3).

## Complexity Tracking

No constitution violations to justify.

| Violation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| (none) | — | — |
