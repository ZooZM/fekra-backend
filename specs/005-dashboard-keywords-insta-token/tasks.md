---
description: "Task list for feature 005: business keywords and Instagram tokens in the dashboard"
---

# Tasks: Business Keywords and Instagram Tokens in the Dashboard

**Input**: Design documents from `specs/005-dashboard-keywords-insta-token/`
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md),
[data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: REQUIRED by Constitution Principle V (NON-NEGOTIABLE).

- Backend: every changed service, schema, repository and mapper gets co-located `*.spec.ts` tasks.
  API behavior gets e2e tasks in `test/`.
- Dashboard: Vitest + MSW (`fekra-dashboard/src/test/handlers.ts`) for units and pages, and
  Playwright + axe in English and Arabic for flows.
- Write each story's tests first and see them fail before implementing.

**Organization**: tasks are grouped by user story. Each story can be implemented and tested on its
own. US2 comes before US1 because the spec requires it to ship together with US1 or before it.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: the user story the task belongs to (US1–US5 in spec.md)

## Path Conventions

- **Backend (this repository)**: `src/<feature>/…`, unit specs co-located, e2e in `test/`,
  `prisma/`, `openapi/openapi.json`, Postman in `postman/collections/Social Inbox Automation API/`.
- **Dashboard**: the sibling repository `../fekra-dashboard`, written `fekra-dashboard/…`.
  `npm run api:types` there reads `../fekra-backend/openapi/openapi.json` (this working copy).
- Release order (research R9): the **backend PR** (US2 and US5 backend tasks) merges and deploys
  first. Then the **dashboard PR**.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: a known-green starting point in both repositories

- [X] T001 In this repository, on branch `005-dashboard-keywords-insta-token`, run `npx prisma generate`, `npm run lint:check`, `npm run build` and `npm test`. All must pass before any change (baseline: 0 lint errors, 75 suites). The scripts are in package.json.
- [X] T002 In fekra-dashboard: `git checkout main && git pull --ff-only` (it is 5 commits behind `origin/main`), then `git checkout -b 005-dashboard-keywords-insta-token`, `npm ci`, `npm run typecheck`, `npm test`. All must pass before any change.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: the dashboard learns the backend contract that is already on `main` (keywords, Instagram token flags). Every dashboard story depends on this.

**⚠️ CRITICAL**: no dashboard story work can begin until this phase is complete. Backend story tasks only need Phase 1.

- [X] T003 Set fekra-dashboard/backend-version.txt to `8ea54b72132441c3a322a793e125e5c0b8f8af2a` (backend `main` with both merged PRs), run `npm run api:types` and commit fekra-dashboard/src/api/schema.d.ts. Check that `components['schemas']['ClientRecordDto']` now has `hasAccessToken`, `hasInstaAccessToken` and `commentReplyConfig.business_keywords`, and that the create body has `instaAccessToken`.
- [X] T004 In fekra-dashboard/src/features/clients/queries.ts:
  - add `export const KEYWORD_CATEGORIES = ['inquiry', 'engagement', 'complaint', 'spam', 'insult'] as const`, `export type KeywordCategory` and `export type BusinessKeyword = { keyword: string; category: KeywordCategory }`;
  - add `business_keywords?: BusinessKeyword[]` to `CreateClientBody['commentReplyConfig']`;
  - make `CreateClientBody.accessToken` optional and add `instaAccessToken?: string`;
  - keep `hasAccessToken` and `hasInstaAccessToken` on `ClientRecord`; restate them like the other quirk fields only if the generated types mangle them.

  Run `npm run typecheck` and fix the fallout. No behavior change.
- [X] T005 [P] In fekra-dashboard/src/test/fixtures/clients.ts:
  - `makeClient` returns `hasAccessToken: true` and `hasInstaAccessToken: false` by default;
  - export `SAMPLE_KEYWORDS: BusinessKeyword[] = [{ keyword: 'X12', category: 'inquiry' }, { keyword: 'فكره', category: 'inquiry' }, { keyword: 'منافس', category: 'spam' }]`.

  In fekra-dashboard/src/test/handlers.ts:
  - add `http.put(`${BASE}/clients/:id/instagram-access-token`)` answering 200 with an empty body, like the access-token handler;
  - make the `PATCH /clients/:id` handler keep the stored `commentReplyConfig.business_keywords` when the body's `commentReplyConfig` omits them, mirroring backend research R2;
  - keep the existing version-conflict behavior.
- [X] T006 [P] In fekra-dashboard/e2e/mock-api.ts, extend `mockClients` so a mocked client can carry `commentReplyConfig.business_keywords`, `hasAccessToken` and `hasInstaAccessToken`. `PATCH /clients/:id` applies the body with the same keep-keywords rule as T005, and `PUT /clients/:id/instagram-access-token` answers 200 and flips `hasInstaAccessToken` in the mock's state.

**Checkpoint**: the dashboard compiles against the current backend contract, and the test doubles know keywords and both tokens.

---

## Phase 3: User Story 2 - Saving a client never erases its keywords (Priority: P1) 🎯 MVP (safety)

**Goal**: neither the backend nor the dashboard ever drops a client's keywords on an unrelated save (FR-007). The backend half alone protects the dashboard already deployed.

**Independent Test**: give a client keywords, change only its brand voice in the client form and save. The keyword list is identical (same keywords, categories, order). A `PATCH` without `business_keywords` keeps them; `[]` clears them.

### Tests for User Story 2 (REQUIRED - Constitution Principle V) ⚠️

- [X] T007 [P] [US2] In src/clients/clients.service.spec.ts, add `update()` cases, with `repo.findById` and `repo.update` mocked. Each must fail before T011:
  - (a) `commentReplyConfig` without `business_keywords`, stored keywords present, stored `version` equal to the submitted one → `repo.update` receives `commentReplyConfig.business_keywords` equal to the stored list, same order;
  - (b) `business_keywords: []` → passed through as `[]`;
  - (c) a new list → passed through unchanged;
  - (d) stored `version` ≠ submitted → no merge, and the repository's conflict result still becomes `ConflictException` with `errorCode: 'CLIENT_VERSION_CONFLICT'`;
  - (e) no `commentReplyConfig` in the input → `repo.findById` is not called;
  - (f) stored client without keywords → no `business_keywords` key is added;
  - (g) `findById` returns `null` → `repo.update` is still called and its `null` becomes `NotFoundException`.
- [X] T008 [P] [US2] In test/clients-admin.e2e-spec.ts, add a `business keywords on update` block. Create a client, then `PATCH` with `commentReplyConfig.business_keywords` of 3 items, then:
  - `PATCH` a `commentReplyConfig` without the field → `GET` returns the same 3 in order;
  - `PATCH` with `[]` → `GET` has none;
  - `PATCH` with a stale `version` → 409 `CLIENT_VERSION_CONFLICT`, and the keywords are unchanged.
- [X] T009 [P] [US2] In fekra-dashboard/src/features/clients/client-form/schema.test.ts, add cases. They must fail before T012:
  - original with `SAMPLE_KEYWORDS`, only `brandVoice` changed → `toUpdateBody` has no `commentReplyConfig`;
  - `cmLikes` toggled → `body.commentReplyConfig.business_keywords` equals the original list, in order;
  - original without keywords and `cmLikes` toggled → `commentReplyConfig` has no `business_keywords` key;
  - `toCreateBody` never sends `business_keywords`.
- [X] T010 [P] [US2] In fekra-dashboard/src/features/clients/edit-page.test.tsx, use a client with `SAMPLE_KEYWORDS`:
  - edit the brand voice and save → the captured `PATCH` body has no `commentReplyConfig`;
  - toggle comment likes and save → the body's `commentReplyConfig.business_keywords` equals `SAMPLE_KEYWORDS`.

### Implementation for User Story 2

- [X] T011 [US2] In src/clients/clients.service.ts, add `private async keepStoredKeywords(id, data, version)` and call it in `update()` before `this.repo.update(...)`:
  - when `data.commentReplyConfig` is present and its `business_keywords` is `undefined`, read `this.repo.findById(id)`;
  - if the record exists, `record.version === version` and `record.commentReplyConfig.business_keywords` is defined, return `data` with that list copied into `commentReplyConfig`;
  - otherwise return `data` unchanged.

  Add a comment explaining why this is race-free (the repository writes only when the row is still at `version`) and the omitted → kept / `[]` → cleared contract (research R2). T007 and T008 must pass.
- [X] T012 [US2] In fekra-dashboard/src/features/clients/client-form/schema.ts:
  - change `settingsBody(v, original?)` to take the original `ClientRecord` (still using `original.aiConfig` as now);
  - build `commentReplyConfig` as `{ ...original?.commentReplyConfig, enabled: v.cmEnabled, likes_enabled: v.cmLikes, inquiry_can_dm: unwrap(v.inquiryCanDm), inquiry_can_not_dm: unwrap(v.inquiryCanNotDm), engagement: unwrap(v.engagement) }`;
  - update `toUpdateBody` (pass `original`) and `toCreateBody` (no original, so no keywords).

  T009 and T010 must pass (research R4).
- [X] T013 [US2] Create fekra-dashboard/e2e/real-backend-005.spec.ts, modelled on e2e/real-backend-003.spec.ts (real API, nothing mocked): _(2026-12-07: passes in `en` and `ar` against the real backend and PostgreSQL 16.)_
  - create a client with `createClientViaUi`;
  - give it two keywords through the API (`page.request`: `POST /auth/login` as the e2e admin, then `PATCH /clients/:id` with `business_keywords`);
  - change only the brand voice in the edit form and save;
  - `GET /clients/:id` through the API → the same two keywords in order.

  Run in English and Arabic.

**Checkpoint**: no save through the dashboard or the API (without the field) can erase keywords.

---

## Phase 4: User Story 1 - Manage a client's business keywords in the Keywords tab (Priority: P1) 🎯 MVP

**Goal**: a Keywords tab, available as soon as a client exists, where administrators view, add, edit, remove and save keywords at any time (FR-001, FR-002, FR-005, FR-006, FR-008 to FR-012).

**Independent Test**: in a test client's Keywords tab, add three keywords with different categories and save. Reopen: they are listed, and the client details say "3 keywords" with a link to the tab.

### Tests for User Story 1 (REQUIRED - Constitution Principle V) ⚠️

- [X] T014 [P] [US1] Create fekra-dashboard/src/features/client-data/keywords-schema.test.ts:
  - a valid list passes;
  - a blank keyword → `form.errors.required` at `rows.N.keyword`;
  - 101 characters → `keywords.errors.tooLong`;
  - `"x12"` after `"X12"` → `keywords.errors.duplicate` on the later row only;
  - `" X12 "` is compared trimmed;
  - 201 rows → `keywords.errors.max` at `rows`;
  - `hasPunctuationEdge` is true for `"!!!"`, `"C++"` and `"#sale"`, and false for `"X12"` and `"فكره"`;
  - `toKeywordsBody(values, client)` returns `{ version: client.version, commentReplyConfig: { ...client.commentReplyConfig, business_keywords: [trimmed rows] } }`, and `[]` for no rows.
- [X] T015 [P] [US1] Create fekra-dashboard/src/features/client-data/keywords-page.test.tsx (MSW):
  - empty state (`keywords.empty.title`, and the body mentions the built-in list);
  - stored rows render in order with their categories;
  - add a row, save → the `PATCH` body matches data-model §4, and the `keywords.saved` notification shows;
  - a duplicate row blocks saving (no request);
  - at 200 rows "Add keyword" is disabled and `keywords.errors.max` shows;
  - 409 → `ConflictBanner`, rows kept, and "Load latest" resets them;
  - 422 → `keywords.errors.rejected` above the list;
  - leaving with unsaved rows opens the unsaved-changes dialog;
  - the punctuation hint shows and saving is still allowed;
  - keyword inputs have `dir="auto"`;
  - no axe violations in `en` and `ar`.
- [X] T016 [P] [US1] In fekra-dashboard/src/features/clients/detail-page.test.tsx, the comment-settings panel shows `keywords.count` ("No keywords", or "3 keywords" with `SAMPLE_KEYWORDS`) and a `keywords.manage` link to `/clients/:id/keywords`.

### Implementation for User Story 1

- [X] T017 [US1] Create fekra-dashboard/src/features/client-data/keywords-schema.ts (data-model §4):
  - constants `MAX_KEYWORDS = 200` and `MAX_KEYWORD_LENGTH = 100`;
  - `keywordsFormSchema` (Zod: `rows` array of `{ keyword, category }`; trim; required; max length; a `superRefine` that marks case-insensitive duplicates on the later row; max 200 rows);
  - `toKeywordsFormValues(client)` (rows from `commentReplyConfig.business_keywords ?? []`);
  - `toKeywordsBody(values, client)`;
  - `hasPunctuationEdge(keyword)` using `/^[^\p{L}\p{N}]|[^\p{L}\p{N}\p{M}]$/u` on the trimmed value.

  T014 must pass.
- [X] T018 [US1] Create fekra-dashboard/src/features/client-data/keywords-page.tsx:
  - `KeywordsPage` renders `ClientTabLayout current="keywords" title={t('keywords.title')}`;
  - an inner form is keyed on `client.version`, using `useForm` with `zodResolver(keywordsFormSchema)` and `useFieldArray('rows')`;
  - above the list: the help `Alert` (`keywords.help`, FR-009) and the counter `N / 200`;
  - each row has a keyword `TextInput dir="auto"`, a category `Select` (options `comments.labels.<category>`), a remove `ActionIcon` with an `aria-label` naming the keyword, and the punctuation hint as `description`;
  - "Add keyword" appends a row and focuses it, and is disabled at 200;
  - "Save keywords" calls `useUpdateClient(client.id).mutateAsync(toKeywordsBody(...))`;
  - errors as in the contracts/dashboard-ui.md table (409 `ConflictBanner` with load-latest, 422 `keywords.errors.rejected`, 404 handled by the layout, otherwise `errorMessageKey`);
  - `useUnsavedChanges(formState.isDirty)`;
  - leave a placeholder where the US3 paste panel will go.

  T015 must pass.
- [X] T019 [US1] In fekra-dashboard/src/features/clients/client-tabs.tsx, add `'keywords'` to `ClientTab` and a tab `{ tab: 'keywords', to: `${base}/keywords`, label: t('clients.tabs.keywords') }` between Offers and Posts. In fekra-dashboard/src/app/router.tsx, add `{ path: 'clients/:id/keywords', element: <KeywordsPage /> }` under `RequireAdmin`.
- [X] T020 [US1] In fekra-dashboard/src/features/clients/detail-page.tsx, add a `Field` `clients.detail.businessKeywords` to the comment-settings panel, with `t('keywords.count', { count })` and an `Anchor component={Link}` `keywords.manage` to `/clients/${client.id}/keywords` (FR-008). T016 must pass.
- [X] T021 [US1] Add the US1 keys from contracts/dashboard-ui.md to fekra-dashboard/src/i18n/en.json and ar.json:
  - `clients.tabs.keywords`;
  - `keywords.title`, `.help`, `.empty.title`, `.empty.body`, `.columns.keyword`, `.columns.category`, `.add`, `.save`, `.manage`, `.count_zero`, `.count_one`, `.count_other` (plus Arabic plural forms), `.saved`;
  - `keywords.errors.tooLong`, `.duplicate`, `.max`, `.rejected`, and `keywords.hints.punctuation`;
  - `clients.detail.businessKeywords`.

  Run `npm run i18n:check`.
- [X] T022 [US1] Create fekra-dashboard/e2e/keywords.spec.ts (mocked API, e2e/mock-api.ts):
  - open a client, go to the Keywords tab, add `X12`/Inquiry and `فكره`/Inquiry, save, reload → both are listed, and the details show "2 keywords";
  - a duplicate `x12` blocks the save;
  - run in `en` and `ar` with `expectNoA11yViolations`.

**Checkpoint**: US1 and US2 together are the MVP. Keywords can be managed and are never lost.

---

## Phase 5: User Story 3 - Paste a list of keywords (Priority: P2)

**Goal**: paste many `keyword -> category` lines at once. Valid lines are added unsaved, and bad lines are reported by line number and kept for fixing (FR-003, FR-004).

**Independent Test**: paste three valid lines and one with a misspelled category. Three rows are added unsaved, the bad line is reported as "line N" and stays in the box, and saving stores exactly three keywords.

### Tests for User Story 3 (REQUIRED - Constitution Principle V) ⚠️

- [X] T023 [P] [US3] Create fekra-dashboard/src/features/client-data/keyword-paste.test.ts for `parseKeywordLines`:
  - `فكره -> inquiry` / `فكرة -> inquiry` / `منافس -> spam` → 3 added, in order;
  - `سعر -> inquery` on line 1 → `unknownCategory` at line 1, other lines still added;
  - existing `X12` plus a pasted `x12 -> spam` → `duplicate`, and nothing changes;
  - the same keyword twice in one paste → the second is `duplicate`;
  - 198 existing plus 5 valid → 2 added, 3 `overLimit`;
  - `فكره -> استفسار` → inquiry;
  - `منافس -> رسائل  مزعجة` (double inner space) → spam;
  - `X12 → inquiry` (Unicode arrow) is accepted;
  - `a->b -> spam` → keyword `a->b` (last arrow);
  - `hello` → `noArrow`; `-> spam` → `emptyKeyword`; 101 characters → `tooLong`;
  - blank lines are skipped but counted in line numbers;
  - `\r\n` line endings work;
  - ` Inquiry ` matches (case ignored).
- [X] T024 [P] [US3] In fekra-dashboard/src/features/client-data/keywords-page.test.tsx, add a paste section:
  - "Add lines" appends the valid rows with no request sent;
  - the report lists "line N" for each rejected line;
  - the textarea then holds only the rejected lines;
  - "Save keywords" sends the old and the pasted rows.

### Implementation for User Story 3

- [X] T025 [US3] Create fekra-dashboard/src/features/client-data/keyword-paste.ts (data-model §5):
  - `parseKeywordLines(text, { existing, max, categoryNames })` with checks in the order `noArrow`, `emptyKeyword`, `tooLong`, `unknownCategory`, `duplicate`, `overLimit`, splitting on the last `->` or `→`;
  - `categoryNamesFrom(i18n)`, which builds the map from the English values plus `i18n.getFixedT('en')` and `i18n.getFixedT('ar')` of `comments.labels.<category>`, lower-cased, trimmed and with inner whitespace collapsed (no letter normalization).

  T023 must pass.
- [X] T026 [US3] In fekra-dashboard/src/features/client-data/keywords-page.tsx, add the "Paste a list" panel (Mantine `Accordion` or `Collapse`):
  - a `Textarea dir="auto"` with `keywords.paste.help`, which lists the allowed English and Arabic names;
  - "Add lines" runs `parseKeywordLines` with `existing = getValues('rows')`, `max = MAX_KEYWORDS` and `categoryNamesFrom(i18n)`, appends `added`, sets the textarea to the rejected lines' text, and shows an `Alert` with `keywords.paste.rejected` and one `keywords.paste.reasons.<reason>` line each (`{{line}}`);
  - nothing is sent until Save.

  T024 must pass.
- [X] T027 [US3] Add `keywords.paste.title`, `.help`, `.add`, `.rejected` (plural) and `keywords.paste.reasons.noArrow`, `.emptyKeyword`, `.tooLong`, `.unknownCategory`, `.duplicate`, `.overLimit` to fekra-dashboard/src/i18n/en.json and ar.json. Run `npm run i18n:check`.
- [X] T028 [US3] In fekra-dashboard/e2e/keywords.spec.ts, add a paste flow: three valid lines and `سعر -> inquery` → 3 rows, report "line 4", the box keeps that line; save and reload → 3 keywords. Run in `en` and `ar`.

**Checkpoint**: long lists can be set up in one paste.

---

## Phase 6: User Story 4 - Give a client an Instagram token (Priority: P2)

**Goal**: either token on create, an Instagram token always with an Instagram account ID, per-token status and Set/Replace on the details page (FR-013 to FR-018).

**Independent Test**: create a client with only an Instagram token and its account ID. The details show the Instagram token "On file" and the Page token "Not set". Set a Page token, and both show "On file".

### Tests for User Story 4 (REQUIRED - Constitution Principle V) ⚠️

- [X] T029 [P] [US4] In fekra-dashboard/src/features/clients/client-form/schema.test.ts, add token cases:
  - create with neither token → `form.errors.needAToken` on `accessToken`;
  - Instagram token plus `instaAccountId` only → valid, and `toCreateBody` has `instaAccessToken` and no `accessToken`;
  - Instagram token without an account ID → `form.errors.instaTokenNeedsAccount` on `instaAccessToken`;
  - tokens are trimmed;
  - edit with `hasInstaToken: true` and `instaAccountId: ''` → `form.errors.instaAccountNeededByToken`; with `false` → valid;
  - `toUpdateBody` never sends tokens or `hasInstaToken`.
- [X] T030 [P] [US4] In fekra-dashboard/src/features/clients/client-form/server-errors.test.ts, a 422 with `fieldErrors.instaAccessToken` is placed on the `instaAccessToken` field.
- [X] T031 [P] [US4] In fekra-dashboard/src/features/clients/replace-token-dialog.test.tsx, cover:
  - `kind` page and instagram × `mode` set and replace → titles, bodies and confirm labels from contracts/dashboard-ui.md §3;
  - each kind calls its own endpoint (assert the MSW request URL);
  - the token is trimmed;
  - confirm is disabled while empty;
  - the input is cleared after close and reopen;
  - success → the `form.token.<kind>.saved` notification and a refetch of `GET /clients/:id`;
  - 404 → `errors.NOT_FOUND`, and the input is kept.
- [X] T032 [P] [US4] In fekra-dashboard/src/features/clients/detail-page.test.tsx, cover:
  - the badges `common.onFile` / `common.notSet` from `hasAccessToken` and `hasInstaAccessToken`;
  - the buttons read Set / Replace accordingly;
  - with no `instaAccountId`, the Instagram row shows `clients.detail.instaNeedsAccount` with a link to `/clients/:id/edit` and no button;
  - the old header "Replace token" button is gone.
- [X] T033 [P] [US4] In fekra-dashboard/src/features/clients/create-page.test.tsx:
  - an Instagram-only create → the `POST /clients` body has `instaAccessToken` and `instaAccountId`, and no `accessToken`;
  - neither token → the error shows and no request is sent.

### Implementation for User Story 4

- [X] T034 [US4] In fekra-dashboard/src/features/clients/client-form/schema.ts (data-model §6):
  - add `instaAccessToken` (string, trimmed) and `hasInstaToken` (boolean) to the form values;
  - `createFormSchema`: `accessToken` becomes optional (it may be `''`), plus a refine "at least one token" (`path: ['accessToken']`, `form.errors.needAToken`) and a refine "an Instagram token needs `instaAccountId`" (`path: ['instaAccessToken']`, `form.errors.instaTokenNeedsAccount`);
  - `editFormSchema`: a refine `!hasInstaToken || instaAccountId.trim() !== ''` (`path: ['instaAccountId']`, `form.errors.instaAccountNeededByToken`);
  - `toFormValues` sets `hasInstaToken: c.hasInstaAccessToken` and `instaAccessToken: ''`, and the empty values use `false` and `''`;
  - `toCreateBody` sends only non-empty, trimmed tokens.

  T029 must pass.
- [X] T035 [US4] In fekra-dashboard/src/features/clients/client-form/profile-section.tsx, `withToken` renders two `PasswordInput`s, `form.token.page.label` (`accessToken`) and `form.token.instagram.label` (`instaAccessToken`), each with the `form.token.help` description and the visibility toggle. In fekra-dashboard/src/features/clients/client-form/server-errors.ts, add `instaAccessToken: 'instaAccessToken'` to `FIELD_MAP`. T030 and T033 must pass.
- [X] T036 [P] [US4] In fekra-dashboard/src/features/clients/queries.ts, change `useReplaceToken(id, kind: 'page' | 'instagram')` to `PUT /clients/{id}/access-token` or `/clients/{id}/instagram-access-token`, with `onSuccess` invalidating `clientKeys.detail(id)` (FR-018). The token is never put in a query cache.
- [X] T037 [US4] In fekra-dashboard/src/features/clients/replace-token-dialog.tsx, add props `kind` and `mode`, the texts from contracts/dashboard-ui.md §3, `useReplaceToken(clientId, kind)`, trimming, and clearing the input on every close (FR-017). T031 must pass.
- [X] T038 [US4] In fekra-dashboard/src/features/clients/detail-page.tsx:
  - replace the single "Access token" row with two rows (Facebook Page token, Instagram token), each with a badge and a Set/Replace button that opens `ReplaceTokenDialog` with `{ kind, mode }`;
  - without `instaAccountId`, the Instagram row shows `clients.detail.instaNeedsAccount` and an edit link instead;
  - remove the header "Replace token" button.

  T032 must pass.
- [X] T039 [US4] Add to fekra-dashboard/src/i18n/en.json and ar.json:
  - `common.onFile` and `common.notSet`;
  - `clients.detail.instaNeedsAccount`;
  - `form.token.set`, `.replace`, `.help`;
  - `form.token.page.*` and `form.token.instagram.*` (`label`, `setTitle`, `replaceTitle`, `setBody`, `replaceBody`, `saved`);
  - `form.errors.needAToken`, `.instaTokenNeedsAccount`, `.instaAccountNeededByToken`.

  Remove keys no longer used (`form.replaceToken.*`, `clients.detail.tokenOnFile`) if nothing references them. Run `npm run i18n:check`.
- [X] T040 [US4] Extend fekra-dashboard/e2e/us2-create-client.spec.ts with an Instagram-only create, plus the blocked "Instagram token without account ID" case. Extend fekra-dashboard/e2e/us4-replace-token.spec.ts with setting and then replacing the Instagram token (the badge changes without a reload) and the "add the Instagram account ID first" state. Run in `en` and `ar` with axe. _(2026-12-07: both specs pass in `en` and `ar` against the real backend and PostgreSQL 16.)_

**Checkpoint**: Instagram-only clients are fully managed from the dashboard.

---

## Phase 7: User Story 5 - See which comments a business keyword decided (Priority: P3)

**Goal**: each comment reports its matched business keyword as data (backend), and the Comments list shows it in the interface language (FR-019 to FR-021).

**Independent Test**: with `X12 → Inquiry`, a comment containing "X12" shows "Business keyword «X12»" (en) / "كلمة مفتاحية للعميل «X12»" (ar), and Decided by: Rules. Other comments are unchanged, and the CSV header is unchanged.

### Tests for User Story 5 (REQUIRED - Constitution Principle V) ⚠️

- [X] T041 [P] [US5] In src/inbox/comment-classifier.service.spec.ts:
  - a business-keyword hit returns `keyword` exactly as stored (stored `X12`, comment `the x12 is here` → `keyword: 'X12'`);
  - results from every other rule have no `keyword`;
  - a link or a built-in insult that beats a business keyword → no `keyword`.
- [X] T042 [P] [US5] In src/inbox/priority-inbox.service.spec.ts, `comments.save` is called with `matchedKeyword: 'X12'` on the business-keyword rules path, and with `matchedKeyword: null` for other rules, `AI_MODEL` and `SAFE_FALLBACK`.
- [X] T043 [P] [US5] In src/comments/schemas/comment-reply.schema.spec.ts:
  - `SaveCommentReplySchema` accepts `matchedKeyword` (trimmed), `null` and absent;
  - it rejects `''` and 101 characters;
  - `ReclassifyCommentSchema` includes `matchedKeyword`.
- [X] T044 [P] [US5] In src/comments/repositories/comments.repository.impl.spec.ts, the upsert's `create` gets `matchedKeyword`, and its `update` sets `matchedKeyword` to the value, or `null` when absent.
- [X] T045 [P] [US5] In src/comments/mappers/comment.mapper.spec.ts, `toCommentRecord` maps `matchedKeyword` (a value, or `null`).
- [X] T046 [P] [US5] In test/comment-replies.e2e-spec.ts, insert rows with `matchedKeyword` set and `null` → `GET /comment-replies` returns them. In test/comments-export.e2e-spec.ts, the CSV header line is exactly `CSV_COLUMNS` (no `matchedKeyword`).

### Implementation for User Story 5

- [X] T047 [US5] In prisma/schema.prisma, add `matchedKeyword String? @map("matched_keyword") @db.VarChar(100)` to `model CommentReply`, with the comment from data-model §1.
- [X] T048 [US5] Run `npx prisma migrate dev --create-only --name comment_matched_keyword`. Append the commented backfill `UPDATE` from data-model §1 to the new prisma/migrations/<ts>_comment_matched_keyword/migration.sql, then run `npx prisma migrate dev` and `npx prisma generate`. Check with the quickstart §2 SQL (expect 0 missed rows). _(Hand-written from data-model §1 as `20261206120000_comment_matched_keyword`, as no database was reachable at first. Verified on 2026-12-07 against PostgreSQL 16: applied after all earlier migrations, quickstart §2 check = 0 missed rows, and `prisma migrate diff` against schema.prisma is empty.)_
- [X] T049 [P] [US5] In src/comments/schemas/comment-reply.schema.ts:
  - add `matchedKeyword: z.string().trim().min(1).max(100).nullish()` to `SaveCommentReplySchema`;
  - add `matchedKeyword: true` to `ReclassifyCommentSchema`'s pick;
  - add `matchedKeyword: z.string().nullable()` to `CommentRecordSchema`.

  T043 must pass.
- [X] T050 [US5] In src/comments/types/comment.types.ts, add `matchedKeyword: string | null` to `CommentRecord`. In src/comments/mappers/comment.mapper.ts, map `row.matchedKeyword`. In src/comments/repositories/comments.repository.impl.ts, add `matchedKeyword: data.matchedKeyword ?? null` to the upsert's `update` branch. T044 and T045 must pass.
- [X] T051 [P] [US5] In src/inbox/comment-classifier.service.ts, add `keyword?: string` to `Classification`, with a doc comment ("only on a business-keyword match: the keyword as the client stored it"), and return `keyword: hit.keyword` from `findBusinessKeyword`. T041 must pass.
- [X] T052 [US5] In src/inbox/priority-inbox.service.ts:
  - take `keyword` from the rules result;
  - keep `matchedKeyword = keyword ?? null`, and reset it to `null` when the LLM path or the safe fallback decides;
  - pass `matchedKeyword` to `this.comments.save(...)`.

  T042 and T046 must pass.
- [X] T053 [US5] Run `npm run openapi:export` and commit openapi/openapi.json. Check that `CommentRecordDto.matchedKeyword` is nullable, as in contracts/api-changes.openapi.yaml.
- [X] T054 [US5] In fekra-dashboard, run `npm run api:types` (reads this repository's openapi.json from T053) and commit src/api/schema.d.ts. In fekra-dashboard/src/test/fixtures/comments.ts, `makeComments` sets `matchedKeyword: null`, plus one keyword-decided fixture (`classification: 'INQUIRY'`, `decisionBasis: 'RULES'`, `reason: 'business keyword "X12"'`, `matchedKeyword: 'X12'`).
- [X] T055 [P] [US5] In fekra-dashboard/src/features/comments/comments-page.test.tsx, cover:
  - the keyword row shows "Business keyword «X12»" in `en` and the Arabic text in `ar`, with "Decided by" = Rules;
  - a row whose `reason` looks like `business keyword "Y"` but whose `matchedKeyword` is `null` shows the raw reason (the dashboard never parses `reason`);
  - other rows are unchanged.
- [X] T056 [US5] In fekra-dashboard/src/features/comments/comment-row.tsx, when `comment.matchedKeyword` is set, render `<Trans i18nKey="comments.keywordReason" values={{ keyword }} components={{ 1: <bdi dir="auto" /> }} />` in the reason cell; otherwise render `comment.reason` as now. T055 must pass.
- [X] T057 [US5] Add `comments.keywordReason` to fekra-dashboard/src/i18n/en.json ("Business keyword «<1>{{keyword}}</1>»") and ar.json ("كلمة مفتاحية للعميل «<1>{{keyword}}</1>»"). Run `npm run i18n:check`.
- [X] T058 [US5] In fekra-dashboard/e2e/comments-us3.spec.ts, add a keyword-decided row to `mockComments` and assert its reason in `en` and `ar`, with axe.

**Checkpoint**: all five stories work on their own.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: contract, gates and the two-step release

- [X] T059 [P] Update postman/collections/Social Inbox Automation API/Clients/Update Client.request.yaml (describe the `business_keywords` rule: omitted keeps, `[]` clears, a list replaces; add the `keywordsTabSave` and `clientFormSave` examples from contracts/api-changes.openapi.yaml) and postman/collections/Social Inbox Automation API/Comments/List Classified Comments.request.yaml (`matchedKeyword` in the example response). Run `npm run postman:export` (Principle III).
- [X] T060 Backend gate, as CI runs it: `npm run lint:check`, `npm run build`, `npm test`, `npm run test:e2e -- --forceExit`, `npm run openapi:export && git diff --exit-code openapi/openapi.json`. Confirm the migration is committed and additive (Principle VI) and that no environment variable was added (Principle VIII). _(2026-12-07: lint 0 errors, build OK, 75 unit suites / 1235 tests, 16 e2e suites / 339 tests, OpenAPI export stable. The migration is additive and no environment variable was added; it is committed with T062.)_
- [X] T061 [P] Dashboard security review: grep fekra-dashboard/src for any logging, `localStorage` or `sessionStorage` use, or query-cache write of a token value. The token dialog and create form must clear their inputs on close and on unmount (FR-017, Principle IV).
- [ ] T062 Backend release (once the maintainer approves): commit with Conventional Commits (`feat(clients): keep stored business keywords on partial updates`, `feat(comments): report the matched business keyword`, `docs(specs): 005 ...`), push `005-dashboard-keywords-insta-token`, and open the PR to `main`, noting the R2 behavior change. After CI is green, merge it (merge commit) and confirm that .github/workflows/deploy.yml succeeds (quickstart §5.1). The PR includes specs/005-dashboard-keywords-insta-token/.
- [ ] T063 Dashboard gate: set fekra-dashboard/backend-version.txt to the backend merge commit from T062, then run `npm run api:types` (expect no diff after T054), `npm run typecheck`, `npm run lint`, `npm run i18n:check`, `npm test`, `npm run build` and `npm run e2e` (en + ar, axe). _(2026-12-07, against the backend working copy: typecheck, lint (0 errors), i18n check (524 keys), 625 unit tests, build, and the full Playwright suite in `en` and `ar` pass. Still open: `backend-version.txt` must name the T062 merge commit, then `api:types` is re-run.)_
- [ ] T064 Dashboard release (once the maintainer approves): commit, push `005-dashboard-keywords-insta-token` in fekra-dashboard, and open the PR. After CI (check + e2e against the pinned backend) is green, merge it and confirm the dashboard deploy (quickstart §5.2). CI is fekra-dashboard/.github/workflows/ci.yml.
- [ ] T065 Production verification (specs/005-dashboard-keywords-insta-token/quickstart.md §5.3): run the §2 SQL checks, and the US1, US2 and US5 rows of §4 on one real client, in English and Arabic.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: none.
- **Foundational (Phase 2)**: needs T002. It blocks every **dashboard** task. Backend tasks need only T001.
- **US2 (Phase 3)**: backend T007/T008 → T011. Dashboard T009/T010 → T012 → T013.
- **US1 (Phase 4)**: needs Phase 2. Ships with or after US2's dashboard part (T012).
- **US3 (Phase 5)**: needs US1 (it extends `keywords-page.tsx`).
- **US4 (Phase 6)**: needs Phase 2 only. It is independent of US1–US3, but T038 touches detail-page.tsx after T020, so it goes in order.
- **US5 (Phase 7)**: backend T041–T053 need only T001. Dashboard T054–T058 need T053.
- **Polish (Phase 8)**: T059–T060 after the backend tasks of US2 and US5. T062 before T063. T063 after all dashboard tasks. T064 → T065.

### Two tracks (the release order)

```text
Backend track:   T001 → [T007 T008] → T011 → [T041–T046] → T047 → T048 → [T049 T051] → T050 → T052 → T053 → T059 → T060 → T062 (merge + deploy)
Dashboard track: T002 → T003 → T004 → [T005 T006] → US2 (T009 T010 → T012 → T013) → US1 (T014–T022) → US3 (T023–T028)
                 → US4 (T029–T040) → US5 (T054–T058, needs T053) → T061 → T063 (needs T062) → T064 → T065
```

The backend track can run fully before or alongside the dashboard track. The dashboard PR merges only after the backend PR is deployed.

### Within each story

- Tests first, and they must fail. Then implementation until they pass.
- Backend: Prisma schema → migration → Zod schema → types, mapper, repository → service → OpenAPI export.
- Dashboard: types and fixtures → pure modules (schema, parser) → pages → i18n → e2e.

## Parallel Examples

### User Story 2

```bash
# backend and dashboard tests can be written together:
Task: "T007 clients.service.spec.ts update() keyword cases"
Task: "T008 clients-admin.e2e-spec.ts business keywords on update"
Task: "T009 dashboard client-form/schema.test.ts pass-through cases"
Task: "T010 dashboard edit-page.test.tsx PATCH body cases"
```

### User Story 4

```bash
Task: "T029 client-form/schema.test.ts token rules"
Task: "T030 server-errors.test.ts instaAccessToken mapping"
Task: "T031 replace-token-dialog.test.tsx kinds and modes"
Task: "T032 detail-page.test.tsx token rows"
Task: "T033 create-page.test.tsx Instagram-only create"
# then implementation: T034 and T036 in parallel; T035 after T034; T037 after T036; T038 after T037
```

### User Story 5 (backend)

```bash
Task: "T041 comment-classifier.service.spec.ts keyword on hit"
Task: "T042 priority-inbox.service.spec.ts matchedKeyword passed"
Task: "T043 comment-reply.schema.spec.ts matchedKeyword rules"
Task: "T044 comments.repository.impl.spec.ts upsert branches"
Task: "T045 comment.mapper.spec.ts mapping"
Task: "T046 comment-replies / comments-export e2e"
# after T047–T048: T049 and T051 in parallel
```

## Implementation Strategy

### MVP first (US2 + US1)

1. Phases 1–2.
2. **US2**: the backend rule (T011) can be released on its own right away. It protects the dashboard already deployed.
3. **US1**: the Keywords tab.
4. **Stop and validate**: the US1 and US2 independent tests, then quickstart §4 rows US1 and US2.

### Incremental delivery

1. The backend PR (US2 backend + US5 backend), deployed → no more keyword loss, and `matchedKeyword` is live.
2. The dashboard PR with US2 + US1 (MVP) → add US3 (paste) → US4 (tokens) → US5 (reason). Each is testable on its own. They can ship in one dashboard PR or several, each bumping `backend-version.txt` only if needed.

## Notes

- `[P]` means different files and no dependency on an unfinished task.
- Never merge a PR or push without the maintainer's go-ahead (T062, T064).
- Keep the CSV export unchanged: `CSV_COLUMNS` must not gain `matchedKeyword` (FR-021).
- The dashboard never reads `reason` to find a keyword (FR-020), and never shows or stores a token value (FR-014, FR-017).
