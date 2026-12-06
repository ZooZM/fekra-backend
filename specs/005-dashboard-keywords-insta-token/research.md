# Research: Business Keywords and Instagram Tokens in the Dashboard

**Feature**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Date**: 2026-12-06

The Technical Context had no open `NEEDS CLARIFICATION`. The decisions below settle how each part
is built. They come from reading both repositories at `main` (backend `8ea54b7`, dashboard
`origin/main`).

## Findings that shaped the design

- **The deployed dashboard deletes keywords today.** `toUpdateBody`
  (`fekra-dashboard/src/features/clients/client-form/schema.ts`) sends `commentReplyConfig` when
  it differs from the stored one. The form rebuilds that object from its five fields, without
  `business_keywords`. So for a client with keywords, every save sends the config and wipes the
  keywords, even an edit that only changes the brand voice. `ClientsRepository.update` writes
  `data` as is (`data: { ...data, version: { increment: 1 } }`).
- **The classifier knows the keyword only as text.** `CommentClassifierService.findBusinessKeyword`
  returns `{ type, reason: 'business keyword "<kw>"' }`. `PriorityInboxService` saves `reason` to
  `comment_replies.reason` (TEXT). No structured field exists.
- **Validation errors are flattened.** `ZodValidationPipe` uses `z.flattenError`, so a bad
  keyword comes back as `fieldErrors.commentReplyConfig: [...]`, with no index. The server cannot
  point at a row.
- **Token setters return no body.** `PUT /clients/:id/access-token` and
  `PUT /clients/:id/instagram-access-token` return `void` (200, empty). Setting a token does not
  change the client's `version`. The client record exposes `hasAccessToken` and
  `hasInstaAccessToken`.
- **The dashboard takes its types from the backend.** `npm run api:types` reads
  `../fekra-backend/openapi/openapi.json`. Dashboard CI runs the real API at the commit in
  `backend-version.txt` (now `9b616f9`, which predates Instagram tokens and keywords).

---

## R1. Reporting the matched keyword on each comment (FR-019)

- **Decision**: store it. New nullable column `comment_replies.matched_keyword VARCHAR(100)`,
  filled when the comment is classified:
  - `Classification` gains `keyword?: string`, set only by `findBusinessKeyword`.
  - `PriorityInboxService` passes `matchedKeyword: keyword ?? null` to `CommentsService.save`.
    The LLM and safe-fallback paths always pass `null`.
  - `SaveCommentReplySchema` and `ReclassifyCommentSchema` gain
    `matchedKeyword: z.string().trim().min(1).max(100).nullish()`.
  - The upsert's `update` branch sets `matchedKeyword: data.matchedKeyword ?? null`, so a
    reclassification clears a stale value.
  - `CommentRecord`, `toCommentRecord` and `CommentRecordSchema` gain
    `matchedKeyword: string | null`.
  - The same migration backfills older rows once (data-model §1), so comments classified before
    this change name their keyword too (spec US5-4).
- **Rationale**: the classifier is the only place that knows which keyword matched. Recording it
  there makes the API carry a fact, not a parsed sentence, and keeps the reason's wording free to
  change (US5-5). The backfill parses the old text once, in SQL, for legacy rows only. The column
  also leaves room for a later "filter by keyword" without touching the classifier.
- **Alternatives considered**:
  - *Derive it in `toCommentRecord` from `reason` on every read*: no migration, but it ties the
    API forever to the wording of an English sentence. That is the coupling FR-020 forbids the
    dashboard, moved one layer down.
  - *Have the dashboard parse `reason`*: rejected in Clarifications (Q1).
  - *A JSON "decision details" column*: more general than needed. The category is already
    `classification`.
- **Rollback note**: the previous release ignores the column. If it reclassified a comment after
  a rollback, that row would keep a stale `matched_keyword`. This is acceptable: rollbacks are
  rare, and the next classification by this release corrects the row.

## R2. A client update that omits `business_keywords` keeps the stored ones (FR-007, US2)

- **Decision**: in `ClientsService.update`, when `commentReplyConfig` is present without
  `business_keywords`, read the current client (`repo.findById`). If its `version` equals the
  submitted `version`, copy the stored `business_keywords` into the update. If the versions
  differ, skip the merge: the repository's compare-and-swap refuses the save anyway
  (`CLIENT_VERSION_CONFLICT`). The resulting contract:
  - field **omitted** → stored keywords kept;
  - `business_keywords: []` → cleared;
  - a list → replaces the stored list.
- **Rationale**: this fixes the data loss for the dashboard that is already deployed, the moment
  the backend deploys, before any dashboard release. That is the constitution's release order:
  backend first, compatible with the deployed frontend. It also protects every other caller
  (Postman, scripts). The merge is race-free: the repository writes only if the row is still at
  `version`, so the row that was read is exactly the row being replaced. The rule is a business
  rule, so it lives in the service, which talks to the repository interface only (Principle I).
- **Alternatives considered**:
  - *Fix only the dashboard*: the deployed dashboard would keep wiping keywords until its next
    release, and any other caller could still do it. The dashboard fix is still made (R4), as
    defense in depth and so it stops sending unchanged settings.
  - *Deep-merge all of `commentReplyConfig`*: changes the meaning of the reply arrays, which a
    form must be able to replace whole.
  - *A sub-resource `PUT /clients/:id/business-keywords`*: more surface for no gain. `PATCH` with
    `version` already gives the Keywords tab its own save and the conflict check.
- **Compatibility**: this is a looser rule than before. Omitting the field used to clear it.
  `business_keywords` only reached production on 2026-12-06, and no caller relies on omission
  clearing it. The change is documented in the contract and in the Postman "Update Client"
  request.

## R3. How the Keywords tab saves (FR-002, FR-006, FR-007)

- **Decision**: `PATCH /clients/{id}` with
  `{ version, commentReplyConfig: { ...client.commentReplyConfig, business_keywords: rows } }`,
  where `client` is the record the tab loaded. The tab reuses `useUpdateClient`.
  - Saving an empty list sends `business_keywords: []`.
  - `409 CLIENT_VERSION_CONFLICT` shows the existing `ConflictBanner`. The typed rows stay, and
    "Load latest" resets the rows from the fresh record.
  - `422 INPUT_VALIDATION_ERROR` shows one list-level message (`keywords.errors.rejected`),
    because the server's errors are flattened. Row-level messages come from the tab's own Zod
    schema, which mirrors the server's rules, so a server rejection is a rare fallback (spec
    FR-006 allows "on the list when no single row is at fault").
  - `404` shows the client-not-found state of `ClientTabLayout`.
- **Rationale**: no new endpoint, one conflict mechanism for both editors, and
  `useUpdateClient` already writes the returned record to the detail cache. The client details
  then show the new count without a refetch.
- **Alternatives considered**: a dedicated endpoint (see R2); returning indexed paths from the
  validation pipe (a global error-format change for one form).

## R4. The client form stops touching keywords (FR-007, US2)

- **Decision**: `settingsBody(v, original)` builds `commentReplyConfig` as
  `{ ...original.commentReplyConfig, enabled, likes_enabled, inquiry_can_dm, inquiry_can_not_dm, engagement }`.
  This is the same merge already used for `aiConfig`. Stored `business_keywords` pass through
  unchanged, so `toUpdateBody`'s comparison sees no change unless a form field changed.
  `toCreateBody` sends no `business_keywords`: a new client starts with none (FR-008).
- **Rationale**: with R2 the backend is already safe. This fix stops the form from sending
  unchanged settings, and keeps the dashboard correct against any backend.

## R5. Paste format and parser (FR-003, FR-004)

- **Decision**: a pure function in `keyword-paste.ts`:
  `parseKeywordLines(text, { existing, max, categoryNames }) → { added, rejected }`.
  - Lines are split on `\r?\n` and trimmed. Blank lines are skipped, but line numbers count every
    line of the paste.
  - The separator is the **last** `->` or `→` on the line: keyword before it, category after it.
  - A category matches its English value (`inquiry`, ..., case ignored) or its Arabic label as
    shown in the interface. Both come from the i18n files (`comments.labels.*` in `en.json` and
    `ar.json`) and are passed in as `categoryNames`, so the accepted names always match the
    screen. Arabic names are compared after trimming and collapsing inner spaces, with no letter
    normalization: misspellings are reported, never guessed (spec Assumptions).
  - Rejection reasons, in check order: `noArrow`, `emptyKeyword`, `tooLong` (> 100 after trim),
    `unknownCategory`, `duplicate` (case-insensitive, against the existing rows and earlier lines
    of the paste), `overLimit` (no room left under 200).
  - Valid lines are appended in paste order. Rejected lines are reported as "line N: reason" and
    their original text replaces the paste box's content, so they can be fixed and added again.
- **Rationale**: a pure function covers every spec scenario (US3-1..5 and the paste edge cases)
  in unit tests without rendering. Taking the category names from the i18n files avoids a second
  copy of the Arabic labels.
- **Alternatives considered**: CSV (`keyword,category`): commas appear in keywords and Arabic
  keyboards make them awkward. Accepting hamza-less Arabic names (`اساءة`): that is guessing,
  which the spec rules out. The error message lists the exact names instead.

## R6. Keywords tab UI (FR-001, FR-002, FR-005, FR-009, FR-010, FR-012)

- **Decision**:
  - Route `clients/:id/keywords` → `KeywordsPage` in `src/features/client-data/`. It is framed by
    `ClientTabLayout`, like Business info, Services and Offers.
  - `ClientTab` gains `'keywords'`. The tab order is Details · Business info · Services · Offers ·
    Keywords · Posts.
  - The editor is a `react-hook-form` `useFieldArray` with a `zodResolver` schema
    (`keywords-schema.ts`). Each row has a keyword `TextInput` (`dir="auto"`), a category
    `Select`, and a remove button.
  - Above the list: "Add keyword", a "Paste a list" disclosure (a `Textarea` and an "Add lines"
    button), the counter "N / 200", and the matching help (an `Alert`, both languages).
  - Below the list, a save button. `useUnsavedChanges(isDirty)` handles leaving the tab.
  - The punctuation warning (FR-010) is computed per row: the first or last character is not a
    letter or digit (`/^[^\p{L}\p{N}]|[^\p{L}\p{N}\p{M}]$/u`). It shows as an inline description,
    not an error, and does not block the save.
  - Duplicate checks compare `trim().toLowerCase()`, like the server's refine. The second
    occurrence is the row marked.
- **Rationale**: it matches the existing tab pages (business info) and the message-list editor,
  so it uses no new components or dependencies. Two hundred rows of two inputs render quickly
  with `useFieldArray`.

## R7. Instagram tokens in the dashboard (FR-013 to FR-018)

- **Decision**:
  - **Create form**: `ProfileSection withToken` shows two password inputs, "Facebook Page token"
    and "Instagram token". In `createFormSchema` both are optional strings, with two refines:
    1. at least one token is set, on path `accessToken`, message `form.errors.needAToken`;
    2. an Instagram token requires `instaAccountId`, on path `instaAccessToken`, message
       `form.errors.instaTokenNeedsAccount`.

    `toCreateBody` sends only non-empty, trimmed tokens. `FIELD_MAP` gains `instaAccessToken`.
    `CreateClientBody.accessToken` becomes optional, with `instaAccessToken?` added.
  - **Edit form**: the form values gain a hidden `hasInstaToken` boolean, taken from
    `original.hasInstaAccessToken`. A refine rejects an empty `instaAccountId` while it is true
    (`form.errors.instaAccountNeededByToken`, FR-016).
  - **Details**: the profile panel shows two rows, the Facebook Page token and the Instagram
    token. Each has an "On file" / "Not set" badge and a "Set" / "Replace" button. When there is
    no `instaAccountId`, the Instagram row shows `clients.detail.instaNeedsAccount` with a link
    to edit the client instead of a button. The header's "Replace token" button moves into these
    rows.
  - **Dialog**: `ReplaceTokenDialog` gains `kind: 'page' | 'instagram'` and `mode: 'set' |
    'replace'`, which choose the endpoint and the texts. Replacing says the current token stops
    being used. The input is cleared on close, and the token is never cached or logged (FR-017).
  - **Status after saving**: `useReplaceToken(id, kind)` invalidates `clientKeys.detail(id)` on
    success, so the badge updates without a page reload (FR-018). The setters return no body.
- **Rationale**: the backend already enforces "at least one token" (with a field error on
  `accessToken`) and stores the Instagram token. The Instagram-account rule is dashboard-only,
  as the spec states (Assumptions).

## R8. Showing the matched keyword on comments (FR-020, FR-021)

- **Decision**: in `comment-row.tsx`, when `comment.matchedKeyword` is set, the reason cell
  renders `t('comments.keywordReason', { keyword })` through `<Trans>`, with the keyword in a
  `<bdi dir="auto">` element (FR-012). Otherwise it renders `comment.reason` as today. "Decided
  by" is unchanged (Rules). The CSV is untouched: `CSV_COLUMNS` in the backend is an explicit
  list, so the new record field never reaches the file (FR-021).
- **Rationale**: the keyword's direction is isolated, so "X12" reads correctly inside Arabic
  text, and the dashboard never reads `reason` for this case.

## R9. Release order and contract flow

- **Decision**: two pull requests, in order.
  1. **Backend** (this branch): the migration with its backfill (R1), the keyword-preservation
     rule (R2), the regenerated `openapi/openapi.json`, Postman updates and tests. Merge →
     CI → automatic deploy. From then on, the deployed dashboard no longer wipes keywords.
  2. **Dashboard** (`fekra-dashboard`): bump `backend-version.txt` to the backend merge commit,
     run `npm run api:types`, then build US2 → US1 → US3 → US4 → US5. US2 can ship alone.
- **Rationale**: this is the constitution's release order. Dashboard e2e runs against the pinned
  backend, so the pin must include R1 and R2.

## R10. Test strategy

- **Backend** (Principle V):
  - **Unit**: classifier (`keyword` on a business hit, absent otherwise); priority inbox
    (`matchedKeyword` on the rules path, `null` on the LLM and fallback paths); comments schema,
    repository and mapper (save and reclassify set and clear the field); `ClientsService.update`
    (omitted → kept; `[]` → cleared; a list → replaced; a version mismatch → no merge and the
    conflict surfaces; no `commentReplyConfig` → no read).
  - **e2e**: `comment-replies.e2e-spec.ts` (the field in the list, `null` for others);
    `comments-export.e2e-spec.ts` (CSV header unchanged); `clients-admin.e2e-spec.ts` (PATCH
    without keywords keeps them, `[]` clears, a stale version → 409).
  - **Backfill**: checked once with the SQL in quickstart §2. It is too small and one-shot for an
    automated test.
- **Dashboard** (Vitest + MSW, Playwright + axe in English and Arabic):
  - **Unit**: `keyword-paste.test.ts` (every rejection reason, the last arrow, Arabic names, line
    numbers, the 198 + 5 case); `keywords-schema.test.ts`; `keywords-page.test.tsx` (empty state,
    add, duplicate, limit, save body, conflict banner, 422 message, unsaved prompt, punctuation
    hint); `client-form/schema.test.ts` (keywords pass through `toUpdateBody`, token refines);
    `detail-page.test.tsx` (badges, Set/Replace, "add the account ID first", keyword count link);
    `replace-token-dialog.test.tsx` (both kinds); `create-page.test.tsx` (Instagram-only create);
    `comments-page.test.tsx` (keyword reason in both languages).
  - **e2e**: a new `keywords.spec.ts` (add, paste, save, reload, Arabic, axe); `us2-create-client`
    (Instagram-only); `us4-replace-token` (Instagram token); `comments-us3` (a keyword-decided
    row).
