# Dashboard UI Contract: Business Keywords and Instagram Tokens

**Repository**: `fekra-dashboard` · **Spec**: [../spec.md](../spec.md) · **API**:
[api-changes.openapi.yaml](./api-changes.openapi.yaml)

This is what the dashboard builds and how it reacts to the API. All screens are ADMIN-only (they
sit under `RequireAdmin`), work in English and Arabic (RTL), and pass axe in both languages.

## Routes

| Route | Screen | Change |
|---|---|---|
| `/clients/:id/keywords` | **Keywords tab** (`features/client-data/keywords-page.tsx`) | NEW |
| `/clients/:id` | Client details | token rows; keyword count + link |
| `/clients/new` | Create client | two token inputs + rules |
| `/clients/:id/edit` | Edit client | keeps keywords; Instagram account ID rule |
| `/comments` | Comments list | the reason shows the matched keyword |

Client tabs: **Details · Business info · Services · Offers · Keywords · Posts**
(`ClientTab` gains `'keywords'`).

## 1. Keywords tab (US1, US3; FR-001 to FR-012)

```text
← Back to clients
<Client name>
Details · Business info · Services · Offers · [Keywords] · Posts

Business keywords                                         12 / 200
ⓘ Keywords add to the built-in list. Whole words only, case ignored, exact spelling:
  "فكره" does not match "فكرة", and "ال" counts. A keyword beats the built-in categories,
  but links and insults always win.

▸ Paste a list
  ┌───────────────────────────────────────────────┐
  │ فكره -> inquiry                                │
  │ منافس -> spam                                  │
  └───────────────────────────────────────────────┘
  One keyword per line: keyword -> category. Categories: inquiry, engagement, complaint,
  spam, insult (or استفسار، تفاعل، شكوى، رسائل مزعجة، إساءة)            [Add lines]
  ⚠ 1 line was not added: line 3: unknown category "inquery".

  Keyword                        Category
  [ X12                    ]     [ Inquiry   ▾ ]   🗑
  [ فكره                   ]     [ Inquiry   ▾ ]   🗑
  [ !!!                    ]     [ Spam      ▾ ]   🗑
    May not match when it touches a word with no space.
  [ + Add keyword ]

                                                     [ Save keywords ]
```

| State | Behavior |
|---|---|
| Loading / error / client not found | `ClientTabLayout` (same as the other tabs) |
| No keywords | Empty state: `keywords.empty.title` plus `keywords.empty.body` (says keywords add to the built-in list). The paste box and "Add keyword" are visible. |
| 200 rows | "Add keyword" is disabled, `keywords.errors.max` shows next to the counter, and the paste reports `overLimit` for each line that doesn't fit |
| Unsaved changes, leaving the tab | `useUnsavedChanges` confirmation |
| Save succeeded | Green notification `keywords.saved` ("Saved. It applies to the client's next comment."). The form resets to the returned record and the client details count updates from the cache. |

**Row**: a keyword `TextInput` (`dir="auto"`, label `keywords.columns.keyword` hidden visually
and kept for screen readers, `maxLength` unset so too-long input is reported rather than cut), a
category `Select` (options `comments.labels.<category>`), and a remove `ActionIcon` with an
`aria-label` that names the keyword. New rows get focus.

**Paste**: "Add lines" runs `parseKeywordLines` (data-model §5).

- Added rows are appended, unsaved.
- The report lists `keywords.paste.rejected` ("{{count}} line(s) not added") and then one line per
  rejection: `keywords.paste.reasons.<reason>` with `{{line}}`. For `unknownCategory`, the message
  repeats the allowed names.
- The box keeps only the rejected lines.
- Nothing is sent to the server until "Save keywords".

**Save**: `PATCH /clients/{id}` with the body in data-model §4.

## 2. Client details (US1, US4; FR-008, FR-014, FR-015, FR-016, FR-018)

The profile panel replaces the single "Access token: on file" row with two rows:

| Row | Badge | Action |
|---|---|---|
| Facebook Page token | `common.onFile` (teal) / `common.notSet` (gray) | `form.token.set` / `form.token.replace` |
| Instagram token | same | same. Without an Instagram account ID: text `clients.detail.instaNeedsAccount` and an `Anchor` to `/clients/:id/edit` instead of a button |

- The header's "Replace token" button is removed (each row has its own action).
- **Comment settings panel**: a new field `clients.detail.businessKeywords` with value
  `keywords.count` (plural: "No keywords" / "1 keyword" / "{{count}} keywords") and an anchor
  `keywords.manage` to `/clients/:id/keywords`.

## 3. Token dialog (FR-015, FR-017, FR-018)

`ReplaceTokenDialog` takes `kind: 'page' | 'instagram'` and `mode: 'set' | 'replace'`:

| | `set` | `replace` |
|---|---|---|
| Title | `form.token.<kind>.setTitle` | `form.token.<kind>.replaceTitle` |
| Body | `form.token.<kind>.setBody` | `form.token.<kind>.replaceBody` ("The current token stops being used.") |
| Confirm | `form.token.set` | `form.token.replace` |

- **Input**: a `PasswordInput` with a visibility toggle. The value is trimmed, and confirm stays
  disabled while it is empty.
- **Clearing**: the value is cleared whenever the dialog closes.
- **Success**: the notification `form.token.<kind>.saved` shows, and `clients/detail/:id` is
  invalidated so the badge updates without a page reload.
- **Errors**: `404` shows `errors.NOT_FOUND`, `422` shows `form.errors.invalid`, `5xx` shows the
  generic error. The dialog stays open with the input kept, until the dialog closes.

## 4. Create and edit forms (US2, US4; FR-007, FR-013, FR-016)

- **Create**: the profile section shows `clients.detail.accessToken` → renamed
  `form.token.page.label` ("Facebook Page token"), plus a new `form.token.instagram.label`
  ("Instagram token"). Both are `PasswordInput`s with the help text `form.token.help`.
- **Create validation**: `form.errors.needAToken` on the Page token input when both are empty.
  `form.errors.instaTokenNeedsAccount` on the Instagram token input when it is set without an
  Instagram account ID. A server `422` on `accessToken` maps to the same place (`FIELD_MAP`), and
  `instaAccessToken` is added to `FIELD_MAP`.
- **Edit**: no token inputs (unchanged). `form.errors.instaAccountNeededByToken` on the Instagram
  account ID input when it is cleared while the client has an Instagram token.
- **Edit save**: `toUpdateBody` keeps the stored `business_keywords` inside `commentReplyConfig`
  (research R4). When the saved body contains `commentReplyConfig`, the success notification
  adds `form.appliesToNextComment`.
- **Create** has no keywords section. A new client starts with none.

## 5. Comments list (US5; FR-020, FR-021)

| `matchedKeyword` | Reason cell |
|---|---|
| `null` | `comment.reason`, as today |
| `"X12"` | `<Trans i18nKey="comments.keywordReason">` → en: "Business keyword «X12»" · ar: "كلمة مفتاحية للعميل «X12»". The keyword sits in `<bdi dir="auto">`. |

- "Decided by" is unchanged (Rules).
- The CSV download is unchanged.

## Errors → UI

| API answer | Keywords tab | Edit form | Token dialog |
|---|---|---|---|
| `409 CLIENT_VERSION_CONFLICT` | `ConflictBanner`. Rows kept; "Load latest" resets them | `ConflictBanner` (unchanged) | n/a (no version) |
| `422 INPUT_VALIDATION_ERROR` | `keywords.errors.rejected` above the list. Rows kept | fields via `FIELD_MAP` (unchanged + `instaAccessToken`) | `form.errors.invalid` |
| `404 NOT_FOUND` | client-not-found state | unchanged | `errors.NOT_FOUND` |
| `5xx`, `503`, network | generic error notification. Rows kept | unchanged | generic error |

The dashboard branches on `errorCode` and `status` only, never on `message` (constitution,
Frontend Integration).

## i18n keys (new or changed; `en.json` and `ar.json`, checked by `npm run i18n:check`)

| Key | en | ar |
|---|---|---|
| `clients.tabs.keywords` | Keywords | الكلمات المفتاحية |
| `keywords.title` | Business keywords | الكلمات المفتاحية للعميل |
| `keywords.help` | Keywords add to the built-in list… | الكلمات دي بتتضاف على القائمة الأساسية… |
| `keywords.empty.title` / `.body` | No business keywords yet / … | لسه مفيش كلمات مفتاحية / … |
| `keywords.columns.keyword` / `.category` | Keyword / Category | الكلمة / التصنيف |
| `keywords.add` / `keywords.save` / `keywords.manage` | Add keyword / Save keywords / Manage keywords | إضافة كلمة / حفظ الكلمات / إدارة الكلمات |
| `keywords.count_one` / `_other` (+ `_zero`) | {{count}} keyword(s) | plural forms |
| `keywords.saved` | Saved. It applies to the client's next comment. | اتحفظت، وهتطبق على أول كومنت جاي. |
| `keywords.errors.tooLong` / `.duplicate` / `.max` / `.rejected` | … | … |
| `keywords.hints.punctuation` | May not match when it touches a word with no space. | ممكن متتطابقش لو لازقة في كلمة من غير مسافة. |
| `keywords.paste.title` / `.help` / `.add` / `.rejected` | … | … |
| `keywords.paste.reasons.{noArrow,emptyKeyword,tooLong,unknownCategory,duplicate,overLimit}` | Line {{line}}: … | السطر {{line}}: … |
| `clients.detail.businessKeywords` | Business keywords | الكلمات المفتاحية |
| `clients.detail.instaNeedsAccount` | Add the Instagram account ID first | ضيف رقم حساب انستجرام الأول |
| `common.onFile` / `common.notSet` | On file / Not set | محفوظ / مش متسجل |
| `form.token.{set,replace,help}` and `form.token.{page,instagram}.{label,setTitle,replaceTitle,setBody,replaceBody,saved}` | … | … |
| `form.errors.{needAToken,instaTokenNeedsAccount,instaAccountNeededByToken}` | … | … |
| `form.appliesToNextComment` | Comment changes apply to the next comment. | تعديلات الكومنتات هتطبق على أول كومنت جاي. |
| `comments.keywordReason` | Business keyword «<1>{{keyword}}</1>» | كلمة مفتاحية للعميل «<1>{{keyword}}</1>» |

The final wording is settled during implementation. The keys and placeholders above are the
contract.
