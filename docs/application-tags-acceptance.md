# Custom application tags

## Behavior

Create or edit an application to add and remove free-text tags. The web editor supports Add tag or Enter, removable chips and saving any pending input with the application. The bilingual iPhone editor supports the same actions. Tags are visible on web cards, native rows and native detail. User text, including Chinese and markup-like strings, is displayed literally and is never translated or rendered as HTML.

Each application supports up to 10 tags. Each normalized label has 1–30 UTF-16 code units, matching browser/JavaScript and native validation. Both clients and the server normalize Unicode to NFC, trim surrounding ECMAScript whitespace, collapse repeated ASCII spaces and reject internal control characters. Duplicate labels ignore case and retain the first spelling. Accent distinctions are preserved. Emoji use their actual UTF-16 length. Empty arrays clear all tags; old records have no tags. Invalid types or over-limit values are rejected without coercion.

The application list has one exact tag filter that combines with existing archive/status/search controls. Tag choices come only from the current user's loaded applications, including archives. Pins retain their priority within the filtered set. Changing a filter clears bulk selection. A selected tag remains a valid filter option if its last use is removed or another spelling becomes the representative label; the empty state offers a way to clear it. Filter state is local to the current view. Saved tags appear on the other client after refreshing or reopening the list.

Tags belong to each application. Removing a tag here does not rename or remove the same text on other applications. There is no separate global tag catalog, migration, extra dependency or offline write queue. Archive/restore and pinning preserve tags. Editing tags leaves current status, status-event timestamps and history unchanged. Demo labels remain in memory and reset on exit.

## Ownership and failures

The existing authenticated create/PATCH handlers, owner-scoped lookup, transactional user lock and deletion fence protect tag writes. No client-supplied owner is accepted. Unknown fields remain protected. A failed or canceled edit preserves the saved record; retry uses an explicit normalized array. Native requests retain the existing account-generation checks, and switching users clears the tag filter.

## Verification

Run `npm test` for backend regressions and `node --test --test-concurrency=1 tests/jobEditing.test.js` for targeted mutation/policy coverage. After a production web build, use:

```sh
node scripts/verify-job-editing-ui.mjs --tags-only
IOS_SIMULATOR_ID=<available-iphone-id> IOS_DERIVED_DATA=<private-build-path> node ios/scripts/verify-backend.mjs --tags-only
```

On December 20, 2026 (America/Los_Angeles), 423 backend tests passed. The final native unit run executed 156 cases: 152 passed and four environment-dependent cases skipped. Five tag cases cover normalization/limits/Unicode, legacy decoding, exact filtering, normalized array encoding, demo edits and pin/history preservation, case-stable missing selections, localization and failed-write preservation. The existing draft-encoding assertion now accepts the new array field rather than assuming every value is a string.

The actual isolated Chrome run passed creation with pending input, edit/remove/clear, exact tag filtering, bulk selection reset, Chinese and literal markup, cancellation, network failure/retry, reload persistence, foreign-tag exclusion, owner/type rejection and 390-pixel mobile layout. Two actual iPhone simulator UI cases passed editing with pending-input save, tag filtering and relaunch, reading the web's Chinese tag update, clearing all tags and relaunching again. The intervening Chrome flow used the actual web editor on the same isolated database and rejected a foreign-owner write with 404. Pins and status history were unchanged. Production web and unsigned arm64 iPhone Release builds passed. Actual logs, reviewed captures and deployment status are recorded with JG-039.

The initial native compile identified an error-state property shadowed by Swift's implicit `catch` error; the assignment was corrected before the successful unit/build runs. All validation uses synthetic local accounts and disposable databases. Simulator and unsigned Release builds remain separate from signed physical-device and TestFlight distribution. Printable PDFs and previously supplied hours are outside this feature's changes.
