# CSV data export

Implemented and locally accepted on December 4, 2026 (Asia/Shanghai). Milestone JG-035 covers web and bilingual iOS export of applications, status history and follow-up tasks.

## Behavior and scope

Open **Export data** in the horizontally scrollable dashboard navigation, or **Account → Data & files → Export data** in iOS. Download each dataset as a separate CSV. Choose all applications, including archived ones, or a single owned application. Completed tasks are included. Deleted history/tasks and children without an owned parent are excluded. Empty datasets produce column headings only.

English column headings and application IDs join the three files. Applications include company, position, location, status, source, job URL, notes and relevant dates. History includes stage, status effect, event/appointment/deadline dates and limited source provider/event/received-date metadata. Tasks include title, notes, completion, reminder preference and dates. Credentials, mailbox contents, attachments, device identifiers and internal mutation keys are not exported. Exporting does not mutate application, history or task records.

Each file reads a database snapshot. Separate downloads can reflect different instants if records change between requests. This feature does not provide an atomic multi-file backup or an import/restore facility.

## CSV and spreadsheet handling

- UTF-8 BOM preserves Chinese text in Excel. All fields are quoted, embedded quotes are doubled, records use CRLF and embedded commas/newlines remain in their cells.
- Formula-leading values, including whitespace/control-character and full-width variants, receive a leading tab **inside the quoted cell**. IDs always receive that text protection to preserve numeric-looking identifiers. The tab is intentionally part of the exported value and is disclosed in both interfaces. This follows the Excel-focused mitigation described by [OWASP](https://github.com/OWASP/www-community/blob/master/pages/attacks/CSV_Injection.md).
- Every date has UTC ISO and selected-local columns, with milliseconds and an explicit UTC offset. A separate column records the canonical IANA time zone. The interface defaults to device/browser time zone and offers UTC. DST transitions and local midnight boundaries are tested.
- Each file permits 5,000 data rows and 4 MiB. Exceeding either limit returns 413 without a partial download. Select a single application to reduce scope. Twelve export requests per account per minute are allowed, with a retry response when exceeded.
- Actual downloaded CSV was opened read-only in **Microsoft Excel for Mac 16.115.3**. Chinese/emoji, exact record IDs and the protected `=1+1` position were checked through Excel's cell APIs. The position and ID were not formulas. Excel save/reopen transformations and other spreadsheet products are not universally guaranteed.

## Access and file lifecycle

`GET /api/exports?kind=applications|history|tasks&timeZone=<IANA>&jobId=<optional-owned-id>` uses the existing authenticated web/native session. Unknown or duplicate query keys and invalid time zones are rejected. A foreign, missing or malformed application scope returns 404. History/task joins require both child and parent ownership, including when exporting all records.

Responses are private/no-store CSV attachments with safe generated filenames, nosniff, a sandbox policy and same-origin restrictions. Queries use bounded cursors/timeouts and fixed field projections. Errors are JSON, never a CSV download. Server diagnostics use the existing safe monitoring policy.

Web cancels work on unmount/account changes, validates type/BOM/size/filename before creating a download and revokes temporary object URLs. iOS validates raw bytes and dataset headings, uses the system Files exporter and clears pending buffers on cancellation, navigation or session changes. Late replies cannot return another account's export. Demo mode does not access real account exports. Saved copies are managed by the user.

## Local acceptance

| Check | Observed result |
| --- | --- |
| Export backend suite | 12 cases passed: ownership, orphan/mismatched parent exclusions, archived/completed data, empty output, no writes, field allowlists, exact row/byte caps, safe headers, query/auth/origin/rate failures, UTF-8, injection and DST boundaries |
| Full backend regression | 397 passed, no failures or skips |
| Native unit suite | 134 passed, four existing environment-dependent skips; seven new export cases exercise query/Accept, raw-byte validation, invalid content, oversize/401, demo, account changes and filenames/localization |
| Actual Chrome downloads | All three buttons saved real CSV files; exact Chinese/emoji/quoted multiline values, protected formulas/IDs, archives/completed tasks, scoped UTC exports, foreign 404s, injected failure with no JSON download and successful retry passed; 1280/390px layouts reviewed |
| Actual Excel opening | Real browser-downloaded synthetic application CSV passed the cell and formula checks in Excel 16.115.3 and was closed without saving |
| Real-backend simulator UI | One iPhone 17/iOS 26 case passed: all three Files saves, single-application save, cancellation, English/Chinese UI and logout |
| Saved-file cross-client verification | Actual files in the simulator's local Files provider matched browser CSV bytes for all three datasets; selected application bytes matched exactly |
| Persistence and isolation | Isolated database business records remained unchanged; canonical server output matched native and browser bytes |
| Builds and static checks | Next.js production, iPhone simulator and unsigned arm64 iPhone Release builds passed; scoped lint and original workbook checks recorded with delivery evidence |

The first simulator run saved all three files but failed to locate Cancel inside a nested Files folder. The test now navigates back to Browse before cancelling, and the full UI/browser acceptance passed on rerun. The failed output is retained. An initial local AppleScript dictionary lookup required an explicit Xcode developer directory; this was test setup rather than a product failure. A final export-only native test/build rerun covers the clarified oversized-export message.

All acceptance uses disposable local accounts and synthetic records. No production business data was accessed or changed. This delivery verifies the local Files provider, not cloud/third-party providers. Unsigned compilation and simulator acceptance do not establish signed physical-device or TestFlight delivery. Web deployment observations are recorded separately under the original progress records.
