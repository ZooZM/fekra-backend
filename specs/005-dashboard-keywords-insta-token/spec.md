# Feature Specification: Business Keywords and Instagram Tokens in the Dashboard

**Feature Branch**: `005-dashboard-keywords-insta-token`
**Created**: 2026-12-06
**Status**: Draft
**Input**: User description: "merge this 2 brunch to main and add new logic to frontend"

*(Context: the two branches are `feature/answer-old-messages` (PR #3) and
`feature/business-keywords` (PR #2). Both were merged and deployed on 2026-12-06, outside this
spec. This spec covers the second half of the request: the dashboard work needed so
administrators can use what those branches added.)*

**What the merged work added, and what of it the dashboard needs**:

| Added by the merge | Seen by administrators? | Dashboard work |
|--------------------|-------------------------|----------------|
| Per-client business keywords that classify comments without the AI model | Yes | A Keywords tab to view, edit and paste keywords, and client edits that never erase them (User Stories 1–3) |
| A client can have an Instagram token, alone or with its Facebook Page token | Yes | Enter, set and see tokens (User Story 4) |
| A comment's reason says when a business keyword decided its category | Yes | The backend reports the matched keyword as its own field, and the dashboard shows it clearly (User Story 5) |
| Client edits take effect on the next comment instead of up to 30 minutes later | Indirectly | Tell the administrator after saving (FR-011) |
| Stale leads are replayed, voice replies are routed, chat history size is configurable | No | None |

## Clarifications

### Session 2026-12-06

- Q: How do a client's business keywords relate to the built-in keyword list the backend
  already uses? → A: The built-in list stays exactly as it is. Each client can add its own
  keywords on top of it, as needed (e.g. "فكره" → Inquiry). The dashboard edits only the
  client's own keywords, never the built-in list.
- Q: How does the dashboard know which business keyword decided a comment? → A: The backend
  reports the matched keyword as its own field on each comment (empty when no business keyword
  decided it). The dashboard shows that field translated, and never reads the English reason
  text. This adds a small backend change to this feature.
- Q: Where does the administrator edit a client's business keywords? → A: In a dedicated
  "Keywords" tab on the client, with its own save, so the list can be updated at any time.
  Keywords are added after the client is created. The client details show only how many
  keywords the client has, with a link to the tab.
- Q: Can many keywords be added at once? → A: Yes. A whole list can be pasted, one keyword and
  its category per line (e.g. `فكره -> inquiry`), so keywords with different categories go in
  one paste.
- Q: Does an Instagram token require an Instagram account ID? → A: Yes. The create form refuses
  an Instagram token without an Instagram account ID. On the details page, setting an Instagram
  token is offered only once the client has an account ID; until then the page says to add the
  ID first.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Manage a client's business keywords in the Keywords tab (Priority: P1)

The backend already classifies comments with a built-in keyword list that is the same for every
client. That list stays as it is. On top of it, an administrator opens a client's Keywords tab
and adds words that belong to that business (product codes, service names, competitor names,
local slang), with the comment category each word should give. For example, "فكره" means
*inquiry*, "X12" means *inquiry*, and a competitor's name means *spam*. From then on, a comment
containing one of those words gets that category straight away, without waiting for the AI model
and without the model guessing wrong. The administrator can come back to the tab and update the
list at any time.

**Why this priority**: This is the main new capability of the merge. Today keywords can only be
set by calling the backend directly, which administrators cannot do.

**Independent Test**: In a test client's Keywords tab, add three keywords with different
categories and save. Reopen the tab: the three keywords and categories are shown, and the
client details say "3 keywords". Post a comment containing one keyword on that client's page: it
gets the keyword's category, and its reason names the keyword.

**Acceptance Scenarios**:

1. **Given** a client with no keywords, **When** the administrator opens its Keywords tab,
   **Then** the tab says that no business keywords are set, explains what they are for, and
   says that they add to the built-in list.
2. **Given** the Keywords tab, **When** the administrator adds "فكره" with category *Inquiry*
   and saves, **Then** the save succeeds, the tab lists "فكره → Inquiry", the client details
   show 1 keyword, and a confirmation says the change applies to the next comment.
3. **Given** a client with keywords, **When** the administrator changes one keyword's category,
   deletes another and saves, **Then** the tab shows exactly the remaining keywords with their
   new categories.
4. **Given** the Keywords tab, **When** the administrator enters "x12" while "X12" is already in
   the list, **Then** the new row is marked as a duplicate and the list cannot be saved until it
   is fixed.
5. **Given** the Keywords tab, **When** the administrator enters a keyword longer than 100
   characters or leaves a keyword blank, **Then** that row shows the problem and the list cannot
   be saved.
6. **Given** a client with 200 keywords, **When** the administrator tries to add another,
   **Then** adding is not possible and the tab says 200 is the maximum.
7. **Given** a client that was just created, **When** the administrator opens its Keywords tab,
   **Then** keywords can be added straight away.
8. **Given** unsaved changes in the Keywords tab, **When** the administrator tries to leave the
   tab, **Then** the dashboard asks for confirmation before discarding them.

---

### User Story 2 - Saving a client never erases its keywords (Priority: P1)

An administrator changes something unrelated in the client form, such as the brand voice, a
reply message or the chat endpoint, and saves. The client's business keywords must stay exactly
as they were. In the same way, saving the Keywords tab must not change any other client setting.

**Why this priority**: Today the dashboard saves a client's comment settings as one block. The
new keywords are part of that block, and the current dashboard does not know they exist, so
saving any edit would silently delete them. That would quietly switch the client's comments
back to the generic rules and the AI model. This must ship together with, or before, User
Story 1.

**Independent Test**: Give a client keywords, change only its brand voice in the client form
and save. The keyword list is unchanged: same keywords, same categories, same order. Then change
a keyword in the Keywords tab and save. The brand voice and every other comment setting are
unchanged.

**Acceptance Scenarios**:

1. **Given** a client with 5 keywords, **When** the administrator edits only the brand voice in
   the client form and saves, **Then** the client still has the same 5 keywords with the same
   categories.
2. **Given** a client with keywords, **When** the administrator turns comment replies off in the
   client form and saves, **Then** the keywords are kept and are used again when replies are
   turned back on.
3. **Given** a client that has never had keywords, **When** the administrator saves any edit in
   the client form, **Then** the client still has no keywords, and no empty or placeholder
   keyword is created.
4. **Given** a client, **When** the administrator saves the Keywords tab, **Then** the client's
   other comment settings (replies on or off, likes, reply messages) are unchanged.
5. **Given** one administrator has the Keywords tab open and another saves the client form (or
   the other way round), **When** the first one saves, **Then** the save is refused with the
   existing "someone else changed this client" message, nothing is overwritten, and the first
   administrator's unsaved input stays on screen.

---

### User Story 3 - Paste a list of keywords (Priority: P2)

Setting up a client often means dozens of keywords, including every spelling variant ("فكره"
and "فكرة"). The administrator pastes a list into the Keywords tab, one keyword and its
category per line, reviews what was added, and saves.

**Why this priority**: Adding one row at a time works (User Story 1) but is slow for a long list.
Pasting makes setting up a new client fast. It depends on User Story 1.

**Independent Test**: Paste three valid lines and one line with a misspelled category into the
Keywords tab. The three valid keywords are added as unsaved rows. The bad line is reported by
its line number and left in the paste box. Saving stores exactly the three keywords.

**Acceptance Scenarios**:

1. **Given** the Keywords tab, **When** the administrator pastes
   `فكره -> inquiry`, `فكرة -> inquiry` and `منافس -> spam` on three lines and adds them,
   **Then** three rows are added to the list, not yet saved, and saving stores all three.
2. **Given** a paste whose first line is `سعر -> inquery` (misspelled category), **When** it is
   added, **Then** that line is not added, is reported as "line 1: unknown category" with the
   five allowed names, and stays in the paste box. The other valid lines are added.
3. **Given** "X12 → Inquiry" is already in the list, **When** the administrator pastes
   `x12 -> spam`, **Then** the line is not added and is reported as a duplicate, and "X12" keeps
   its category.
4. **Given** a client with 198 keywords, **When** the administrator pastes 5 valid lines,
   **Then** the first 2 are added and the last 3 are reported as over the 200 limit.
5. **Given** the Arabic category names shown in the interface, **When** the administrator
   pastes `فكره -> استفسار`, **Then** it is added exactly as `فكره -> inquiry` would be.

---

### User Story 4 - Give a client an Instagram token (Priority: P2)

Some clients are answered through Instagram's own login rather than through a Facebook Page.
The administrator can create such a client with only an Instagram token, or with both tokens.
The administrator can also set or replace either token later, and can always see which tokens a
client has.

**Why this priority**: The backend already supports Instagram tokens, but the dashboard requires
a Facebook Page token to create a client and has no way to enter an Instagram token. Instagram-only
clients must therefore be set up outside the dashboard. This is important but not urgent: existing
clients keep working.

**Independent Test**: Create a client with only an Instagram token and its Instagram account ID.
Its details show "Instagram token: on file" and "Facebook Page token: not set". Then set a
Facebook Page token from the details page: both now show "on file".

**Acceptance Scenarios**:

1. **Given** the create-client form, **When** the administrator enters only an Instagram token
   and an Instagram account ID and saves, **Then** the client is created.
2. **Given** the create-client form, **When** the administrator enters neither token and saves,
   **Then** the form says that a Facebook Page token or an Instagram token is required, and
   nothing is created.
3. **Given** the create-client form, **When** the administrator enters an Instagram token but no
   Instagram account ID, **Then** the form says the Instagram token needs the Instagram account
   ID, and nothing is created.
4. **Given** a client's details, **When** the page loads, **Then** it shows, separately for the
   Facebook Page token and the Instagram token, whether each is on file or not set. A token's
   value is never shown.
5. **Given** a client with an Instagram account ID but no Instagram token, **When** the
   administrator sets one from the details page, **Then** a confirmation appears and the details
   show the Instagram token as on file without a page reload.
6. **Given** a client with no Instagram account ID, **When** the administrator looks at the
   Instagram token on the details page, **Then** no set action is offered, and the page says to
   add the Instagram account ID first, with a link to edit the client.
7. **Given** a client with an Instagram token, **When** the administrator replaces it, **Then**
   the dialog says that the current token will be replaced, and after confirming the new token
   is used from then on.
8. **Given** an Instagram-only client, **When** the administrator looks at the Facebook Page
   token, **Then** the action reads "Set" rather than "Replace".
9. **Given** a client with an Instagram token on file, **When** the administrator clears its
   Instagram account ID in the client form and saves, **Then** the save is refused, and the form
   says that the Instagram token needs the account ID.

---

### User Story 5 - See which comments a business keyword decided (Priority: P3)

When reviewing classified comments, the administrator can tell at a glance which comments got
their category from one of the client's business keywords, and which keyword did it. This shows
whether the keywords are helping or catching the wrong comments.

**Why this priority**: Comments are already classified and listed with a reason. Today a keyword
decision appears only as raw English text in the reason. Clearer display helps tune keywords but
blocks nothing. It needs a small backend change: each comment must report the business keyword
that decided it as its own piece of data, so the dashboard never reads the English reason text.

**Independent Test**: With the business keyword "X12 → Inquiry", post a comment containing
"X12". In the Comments list, in both Arabic and English, it reads as a business-keyword decision
naming "X12", and "Decided by" says Rules.

**Acceptance Scenarios**:

1. **Given** a comment classified by the business keyword "X12", **When** the administrator
   views the Comments list in English or Arabic, **Then** it is shown in that language as a
   business-keyword decision and names "X12" exactly as the client typed it.
2. **Given** a comment classified by any other rule or by the AI model, **When** it is listed,
   **Then** its reason is shown as it is today.
3. **Given** a keyword that was later deleted from the client, **When** older comments it
   classified are listed, **Then** they still name that keyword.
4. **Given** comments that a business keyword classified before the backend started reporting
   the keyword separately, **When** they are listed, **Then** they also name their keyword.
5. **Given** the backend changes the wording of its English reason text, **When** the Comments
   list is shown, **Then** keyword-classified comments still show their keyword correctly.
6. **Given** a comments download, **When** it includes keyword-classified comments, **Then** the
   reason column holds the same text as today's downloads: the download format does not change.

---

### Edge Cases

- **Spaces around a keyword**: " X12 " is saved as "X12", and that trimmed value is what the
  duplicate and length checks use. The same applies to pasted lines.
- **Arabic letter forms and prefixes**: "فكره" and "فكرة", "أحمد" and "احمد", or "حسام" and
  "الحسام" are different keywords. Matching does not normalize Arabic, so a client that wants to
  catch both spellings adds both, and neither counts as a duplicate of the other. The help text
  says this, using one of these examples.
- **Punctuation at the start or end** (e.g. "!!!", "C++"): the keyword is accepted, but the tab
  warns that it may not match when it touches a word with no space (e.g. "much!!!").
- **A keyword inside a longer word**: "X12" does not match "X123". The help text says that
  keywords match whole words only.
- **A keyword that is also an insult, or a comment containing a link**: links and built-in
  insults always win over a business keyword. The help text says that keywords cannot make an
  insult or a link look harmless.
- **Several keywords in one comment**: the backend picks the category in this order: insult,
  spam, complaint, inquiry, engagement. The dashboard only shows the result.
- **Pasted line without an arrow, or with nothing before it**: the line is not added and is
  reported with its line number. Blank lines are ignored.
- **Pasted keyword that itself contains "->"**: the last arrow on the line separates the keyword
  from the category.
- **Pasted keyword already in the list with a different category**: it is reported as a
  duplicate and the existing keyword is kept. To change its category, the administrator edits
  that row.
- **The same keyword twice in one paste**: the first is added and the second is reported as a
  duplicate.
- **The backend rejects the keyword list** (a rule it enforces that the tab missed): the message
  is shown on the affected row or on the list, not as a generic failure, and the
  administrator's input is kept.
- **Long keyword lists**: a list near 200 entries stays easy to read and edit in the Keywords tab.
- **A token pasted with spaces or line breaks around it**: they are removed. A token that is
  empty after that is refused.
- **Clearing the Instagram account ID of a client that has an Instagram token**: the client form
  refuses it, because without the ID the client's Instagram comments could never be answered.
- **A Facebook Page token with an Instagram account ID but no Instagram token**: allowed as
  today. The Page token serves the linked Instagram account.
- **Mixed text direction**: Latin keywords such as "X12" display correctly in the Arabic
  (right-to-left) interface, and Arabic keywords display correctly in English.
- **A client whose comment replies are off**: its keywords can still be viewed and edited in the
  Keywords tab. They take effect when replies are turned on.

## Requirements *(mandatory)*

### Functional Requirements

**Business keywords: the Keywords tab**

- **FR-001**: Each client MUST have a "Keywords" tab next to its other data tabs, available as
  soon as the client exists. It MUST list the client's business keywords, each with its
  category, in the order they were entered. When there are none, it MUST show an empty state
  that explains what keywords do and that they add to the built-in list.
- **FR-002**: In the Keywords tab, administrators MUST be able to add, edit and remove keywords
  one at a time. They choose each keyword's category from Inquiry, Engagement, Complaint, Spam
  and Insult, named in the interface language, and save the list with the tab's own save action.
  Leaving the tab with unsaved changes MUST ask for confirmation.
- **FR-003**: The Keywords tab MUST accept a pasted list, one keyword per line, written as
  `keyword -> category` (the arrow `→` also works). The category may be given by its English
  name (case ignored) or by the Arabic name shown in the interface. Blank lines are ignored. The
  valid lines MUST be added to the list as unsaved rows, so the administrator can review them
  before saving.
- **FR-004**: A pasted line MUST NOT be added if it has no arrow, has an unknown category, has a
  blank keyword or one longer than 100 characters, duplicates a keyword already in the list or
  earlier in the paste (case ignored), or would take the list past 200. Each such line MUST be
  reported with its line number and the reason, and MUST stay in the paste box to be fixed. An
  existing keyword is never changed by a paste.
- **FR-005**: Before saving, the tab MUST trim each keyword and refuse, at the offending row, a
  keyword that is blank, longer than 100 characters, or a duplicate of another keyword when case
  is ignored. It MUST NOT allow more than 200 keywords per client.
- **FR-006**: When the backend rejects keywords, the tab MUST show the reason at the affected
  row, or on the list when no single row is at fault, and keep everything the administrator
  entered.
- **FR-007**: Saving the Keywords tab MUST change only the keyword list. Saving the client form
  MUST keep the keyword list unchanged (keywords, categories and order), and a client with no
  keywords MUST still have none after it. Either save MUST be refused with the existing "someone
  else changed this client" message when the client changed since the page was opened, and the
  administrator's unsaved input MUST stay on screen.
- **FR-008**: The client details MUST show how many business keywords the client has, with a
  link to its Keywords tab. The create-client form has no keywords: a new client starts with
  none.
- **FR-009**: The Keywords tab MUST explain, in both languages, how matching works: whole words
  only, case ignored, spelling must match exactly (e.g. "فكره" does not match "فكرة", and the
  "ال" prefix counts), the built-in list still applies, a business keyword takes priority over
  the built-in categories, and links and built-in insults always take priority over a business
  keyword.
- **FR-010**: The tab MUST warn, without blocking the save, when a keyword begins or ends with
  punctuation, because it may not match when it touches a word with no space.
- **FR-011**: After a successful save of the Keywords tab or of the client's comment settings,
  the dashboard MUST confirm that the changes apply to the client's next comment.
- **FR-012**: Keywords MUST display in their own writing direction in both the Arabic and the
  English interface.

**Instagram tokens**

- **FR-013**: The create-client form MUST accept a Facebook Page token, an Instagram token, or
  both, and MUST require at least one of them. If neither is given, the message MUST say that
  either token will do.
- **FR-014**: The client details MUST show, separately for the Facebook Page token and the
  Instagram token, whether each is on file or not set. A token's value MUST never be shown.
- **FR-015**: From the client details, administrators MUST be able to set or replace each token
  on its own. The action MUST read "Set" when no token of that kind is on file and "Replace" when
  one is. Replacing MUST ask for confirmation and state that the current token will stop being
  used.
- **FR-016**: An Instagram token MUST always go with an Instagram account ID. The create form
  MUST refuse an Instagram token without one. The details page MUST NOT offer to set an
  Instagram token while the client has no Instagram account ID, and MUST instead say to add the
  ID first, with a link to edit the client. The client form MUST refuse to clear the Instagram
  account ID while an Instagram token is on file.
- **FR-017**: A token MUST be trimmed before it is sent, MUST be cleared from the screen when its
  dialog or form closes, and MUST NOT be kept anywhere by the dashboard after the request.
- **FR-018**: After a token is set or replaced, the client details MUST show the new status
  without a page reload.

**Comments**

- **FR-019**: Each comment the backend lists MUST report, as its own piece of data, the business
  keyword that decided its category, exactly as the client typed it, or nothing when no business
  keyword decided it. This MUST also hold for comments classified by a business keyword before
  this change.
- **FR-020**: A comment with a reported business keyword MUST show, in the interface language,
  that a business keyword decided it, and MUST name that keyword. "Decided by" stays "Rules".
  The dashboard MUST get the keyword only from the reported data, never from the reason text.
- **FR-021**: Reasons of all other comments, and the contents of comment downloads, MUST stay
  as they are today.

### Key Entities *(include if feature involves data)*

- **Business keyword**: a word or short phrase chosen for one client (1–100 characters after
  trimming) and the comment category it gives: inquiry, engagement, complaint, spam or insult.
  It is unique within the client when case is ignored. It adds to the built-in list, which stays
  the same for every client.
- **Keyword list**: the ordered set of a client's business keywords, at most 200. It is part of
  the client's comment settings, but it is edited and saved on its own in the Keywords tab. It is
  protected by the same "someone else changed this client" check as the client form.
- **Pasted line**: one line of a pasted list, `keyword -> category`. It is added to the list if
  valid, or reported with its line number and reason.
- **Client tokens**: each client may hold a Facebook Page token, an Instagram token, or both,
  and must hold at least one. An Instagram token always goes with the client's Instagram account
  ID. Administrators only ever see whether each token is on file, never its value.
- **Classified comment**: an existing record with its category, its reason and how the category
  was decided (rules, AI model, safe fallback). It gains the matched business keyword: the
  keyword as the client typed it when a business keyword decided the category, otherwise empty.
  A business-keyword decision is still a rules decision.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An administrator can add a business keyword to an existing client and save it in
  under 1 minute, without help and without any tool outside the dashboard.
- **SC-002**: An administrator can paste a list of 50 keywords with mixed categories, review it
  and save it in under 2 minutes. 100% of invalid lines are reported with their line number, and
  none is added silently.
- **SC-003**: In testing, 100% of client-form saves leave the keyword list identical (same
  keywords, categories and order), and 100% of Keywords-tab saves leave every other client
  setting identical. No keywords are ever lost through the dashboard.
- **SC-004**: A comment posted after a keyword is saved is classified by that keyword. The new
  keyword takes effect within 1 minute of saving, not after the old 30-minute delay.
- **SC-005**: 100% of keyword lists that break a rule (blank, too long, duplicate, more than 200)
  are stopped before saving, and the message points to the row at fault.
- **SC-006**: An Instagram-only client can be created and later given a Facebook Page token from
  the dashboard alone. Setting up a client never requires a direct backend call.
- **SC-007**: On any client's details page, an administrator can tell within 5 seconds which of
  the two tokens are on file.
- **SC-008**: In both Arabic and English, an administrator can pick out keyword-classified
  comments in the Comments list and name the keyword responsible, without reading raw English
  text.

## Assumptions

- **Scope**: the dashboard needs only the changes that administrators see: business keywords,
  Instagram tokens and the matched keyword on comments. The feature makes two backend changes:
  reporting the matched keyword on each comment (FR-019), and keeping a client's stored keywords
  when an update leaves them out, so that no caller (including the dashboard already deployed)
  can erase them by accident (FR-007; plan research R2). Lead recovery, voice-reply routing,
  the chat-history size setting and cache clearing work entirely between the backend and the
  automation workflows. They need no dashboard changes, apart from the "applies to the next
  comment" message (FR-011).
- **Deleting services and offers**: the merge changed only the wording of the "not found" message
  for these deletions, not the error code. The dashboard already acts on the code, so nothing
  changes.
- **Who can do this**: only administrators manage keywords and tokens, as with all other client
  settings today. Client users get no new screens.
- **Where keywords are edited**: in a dedicated Keywords tab with its own save (confirmed in
  Clarifications). The client form does not edit keywords, and the client details show only the
  number of keywords and a link.
- **The built-in keyword list**: it stays as it is in the backend and is the same for every
  client. The dashboard does not show or edit it. A client's business keywords are added on
  top of it.
- **Paste format**: one `keyword -> category` per line, the arrow `→` also accepted, and category
  names in English or as shown in the Arabic interface (استفسار، تفاعل، شكوى، رسائل مزعجة،
  إساءة). Misspelled category names are reported, never guessed.
- **Out of scope for this version**: copying or exporting a client's keywords out as a list;
  testing a sample comment against the keywords before saving; filtering the Comments list by
  keyword; removing a token so that none of that kind is on file (the backend offers no way to
  do this).
- **Instagram token needs an account ID**: the dashboard enforces this rule (FR-016). The backend
  does not, and this feature does not change the backend for it. A client given an Instagram
  token directly through the backend without an ID shows the token as on file, but its details
  still say to add the ID.
- **Matching rules belong to the backend**: the dashboard explains them (FR-009, FR-010) but does
  not apply or preview them.
- **Release order**: the merged backend, with the keyword field published in its API contract,
  is already deployed. The two backend changes deploy next. From then on, the dashboard already
  deployed can no longer erase keywords. After that, the dashboard updates to that backend
  version.
- **Where the work happens**: the two backend changes are built in this repository.
  Everything else is in the dashboard, a separate repository (`fekra-dashboard`). This spec lives
  here, alongside the backend work it builds on, as `003-chat-frontend-comment-analysis` did.
