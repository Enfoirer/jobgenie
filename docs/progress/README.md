# Project progress and development evidence

Updated: 2026-12-20 (America/Los_Angeles).

[Project progress and Gantt chart](project-progress.xlsx) is the single maintained workbook, with **Progress Gantt** and **Update Log** sheets. This is the original workbook translated and renamed in place, not a second tracker. Task IDs, historical dates, results and source references are retained. The language conversion is recorded separately. The iOS app continues to support Chinese and English.

After every delivery, update the workbook and four evidence categories, create an English Git commit, push it to GitHub and verify the remote SHA. Follow the [recording guidelines](recording-guidelines.md) and [delivery template](templates/delivery-record.md).

## Directory structure

```text
docs/progress/
  project-progress.xlsx       Original, single maintained workbook
  README.md                   Current overview
  historical-records.md        Milestone index and provenance
  recording-guidelines.md     Required delivery workflow
  evidence-index.json         Task links, sources and artifact hashes
  records/                    Requirements, decisions and evidence per task
  tests/YYYY-MM-DD/           Sanitized actual test/build output
  visuals/YYYY-MM-DD/         Reviewed screenshots, recordings or API examples
  deployments/                Observed platform responses and remote SHAs
  templates/delivery-record.md
```

All maintained record prose, workbook labels and future records use English. Historical raw output may contain other languages and remains unchanged. Fixed commit links retain the original source documents. Personal documents and unsanitized logs stay outside Git.

## Historical coverage

The [historical index](historical-records.md) covers 22 earlier development/design milestones and JG-023, which organized their evidence. The original workbook also preserves its append-only update history. The 2026-11-03 backfill added JG-015 through JG-022 to the original 14 tasks. JG-023 brought the total to 23 before this language conversion.

The earliest verified clone for this collaboration is 2026-10-17 at 15:04:59 +08:00; the first development commit followed at 15:33:57. October 15/16 remains an unverified recollection. Earlier repository history is not claimed as this collaboration's work.

There are 14 previously collected sanitized logs and four reviewed images. Failed attempts remain alongside successful reruns. Missing original evidence is explicitly identified. A retrospective preparation/translation date does not become an original development date. Git dates, file modification times and hashes do not establish an independent trusted timestamp or personal work hours.

## Verified GitHub and deployment observations

On 2026-11-03, Safari sharing (`68c1235`), application documents (`a0d5882`) and progress backfill (`b4e9781`) were pushed to `origin/main` and the remote SHA was checked. On 2026-11-04, the evidence delivery was pushed as `9990678`; its Vercel check was **success**. See the [saved response](deployments/2026-11-04-delivery-9990678.json). The subsequent metadata commit `7075f65` saved that observation without claiming the check belonged to a different revision.

## Remaining acceptance boundaries

- JG-022: 272 backend tests and 80 iOS unit tests passed; two environment-dependent tests were skipped. Real API, browser and iPhone simulator acceptance passed. A later commit containing the feature, `aea1914`, had a successful Vercel check when observed on 2026-11-04. Production business writes were not repeated during the evidence backfill.
- JG-021: Safari extension and isolated-backend flows passed. Physical-device/TestFlight delivery still requires a developer Team, App Group and signing configuration.
- iOS APNs code and local acceptance were added in JG-027. Apple Developer/APNs configuration, a minute-level scheduler and signed physical-device/TestFlight delivery remain outstanding. Real mail-provider consent and third-party file providers retain their documented limitations.
- Historical counts describe their own runs and must not be added together. Completed milestones do not mean that the entire product or every production/device acceptance item is complete.

## English records delivery on 2026-11-04

[JG-024](records/2026-11-04-JG-024.md) records the English translation and validation. The original workbook now has 24 milestones. Implementation [`4046a69`](https://github.com/Enfoirer/jobgenie/commit/4046a69ac545a97fee44f68a5662a0b9bcc8afeb) was pushed and its remote SHA verified. See the [deployment observation](deployments/2026-11-04-english-records-4046a69.json) for the separately observed platform status.

The JG-024 implementation Vercel check was subsequently observed as **success**. The saved response retains the initial pending check as well. This follow-up evidence update is a separate revision.

## iOS product feedback

[JG-025](records/2026-11-07-JG-025.md) was implemented and tested on 2026-11-07, with records and GitHub delivery completed on 2026-11-08. It adds native five-star feedback, suggestions and persistent later/never choices. That delivery brought the original workbook to 25 milestones. See the record for actual test logs, captures/API assertions and the [deployment observation](deployments/2026-11-08-feedback-e30fe5f.json).

## Web product feedback

[JG-026](records/2026-11-08-JG-026.md) adds the English web survey on 2026-11-08. Web and iOS share the same response and later/never preferences. The original workbook now has 26 milestones. The record links 304 passing automated tests, real browser acceptance, reviewed desktop/mobile captures and the [implementation deployment observation](deployments/2026-11-08-web-feedback-2fd919d.json).

## iOS APNs implementation and local acceptance

[JG-027](records/2026-11-12-JG-027.md) adds opt-in device registration, HTTP/2 dispatch, live schedule/session checks, deduplication, safe retries, stale-tap rejection and durable offline logout revocation. The original workbook now has 27 scoped milestones and an appended Update Log entry. The record links 334 passing backend tests, final 30 push tests, 27 affected native tests (15 push), bilingual simulator UI, reviewed captures, production/unsigned Release builds and the [successful implementation deployment observation](deployments/2026-11-12-ios-push-49e4a58.json). Overlapping run counts are not added. Actual Apple delivery and TestFlight remain unaccepted while developer enrollment/configuration is unavailable.

## Administrator feedback review

[JG-028](records/2026-11-13-JG-028.md) adds administrator-only feedback review with version/platform/source/UTC-date filters and cursor pagination. 342 backend tests, actual isolated browser acceptance, production build, scoped lint and original-workbook checks passed. The workbook now contains 28 scoped milestones. The production administrator awaits owner designation. Error monitoring and error reference IDs were subsequently added in JG-029. See the [deployment observation](deployments/2026-11-13-admin-feedback-3d5c4e6.json).

## Error monitoring and support references

[JG-029](records/2026-11-16-JG-029.md) adds safe server/web/native API diagnostics, user-visible references and administrator filtering on 2026-11-16. The original workbook contains 29 scoped milestones. 353 backend/browser-state tests and 109 native tests passed, with three native skips. Actual browser privacy/access acceptance, production and unsigned Release builds, lint and workbook checks passed. Records expire after 30 days and matching reports group by UTC minute. Diagnostic transport is best effort. Native process crash stacks and signed-device/TestFlight acceptance remain outside this delivery. Administrator activation awaits owner designation. Vercel reported a successful deployment and an anonymous production diagnostics request returned 401. See the [implementation deployment observation](deployments/2026-11-16-error-monitoring-ab108de.json).

## Web first-use onboarding

[JG-030](records/2026-11-20-JG-030.md) adds an optional three-step English guide on 2026-11-20. Empty accounts receive it on the Job Board. Completion and skip persist per account, with a local retry queue during outages. Existing applications suppress automatic display. The original workbook contains 30 scoped milestones. All 365 automated tests, final browser persistence/access/retry/keyboard/mobile acceptance, production build, scoped lint and workbook checks passed. Manual replay was subsequently added in JG-032 and native onboarding in JG-033. Vercel reported success and the anonymous production endpoint returned 401. See the [implementation deployment observation](deployments/2026-11-20-web-onboarding-86189fd.json).

## Web empty-page guidance

[JG-031](records/2026-11-22-JG-031.md) adds English empty-page actions on 2026-11-22 for applications, calendar and uploaded files. Archive/rejected filters provide recovery actions, and loading/errors retain explicit retry states. Actual isolated browser checks covered navigation, real application/PDF creation, deletion, filtering, failure/retry and 1280/390px layouts. Existing onboarding regression, production build, scoped lint and workbook checks passed. The original workbook contains 31 scoped milestones. The implementation Vercel check reported success. See the [implementation deployment observation](deployments/2026-11-22-web-empty-states-70d30ad.json).

## Web getting-started replay

[JG-032](records/2026-11-28-JG-032.md) adds Getting started in dashboard navigation on 2026-11-28, with a mobile Guide label. All authenticated accounts can replay the shared steps and add an application while retaining completed/skipped outcomes and timestamps. The targeted 16-case suite, actual manual browser acceptance, automatic onboarding and empty-page regressions, production build, scoped lint and workbook checks passed. The original workbook contains 32 scoped milestones. The implementation Vercel check reported success. See the [implementation deployment observation](deployments/2026-11-28-guide-replay-f943187.json).

## iOS onboarding and empty-page actions

[JG-033](records/2026-11-29-JG-033.md) adds the bilingual three-step guide, Account help replay and application/schedule/attachment actions. Native and web guide choices are independent; retryable writes and account isolation preserve first outcomes. The full backend suite passed 371 tests; final native units passed 118 with four environment skips. The isolated API case and two simulator UI cases passed with a Chrome round trip. Existing web onboarding, production/unsigned Release builds, lint and workbook checks passed. The original workbook contains 33 scoped milestones. The implementation Vercel check reported success and the anonymous production route returned 401. Signed physical-device/TestFlight acceptance remains pending. See the [deployment observation](deployments/2026-11-29-ios-onboarding-aff6f55.json).

## Follow-up tasks across web and iOS

[JG-034](records/2026-12-01-JG-034.md) adds application-linked tasks with notes, optional deadlines, completion/reopening and deletion. Web and bilingual iOS share task records, calendar projection and occurrence-based reminders. Creation retry identities, stale-version conflicts and account ownership protect data; application status/history remain unchanged. All 385 backend cases and 127 native units passed, with four native environment skips. Real browser and two simulator UI cases passed, including cross-client edits and reminder cleanup. Production/unsigned Release builds, lint and workbook checks passed. The original workbook contains 34 scoped milestones. The implementation Vercel check reported success and the anonymous production task route returned 401. Signed physical-device/TestFlight and real APNs prerequisites remain pending. See the [implementation deployment observation](deployments/2026-12-01-tasks-345b026.json).

## CSV data export across web and iOS

[JG-035](records/2026-12-04-JG-035.md) adds owned application, history and follow-up task CSV exports, including archived/completed records and optional application scope. Web downloads and bilingual iOS Files preserve UTF-8 BOM, protected text IDs/formula-like values and UTC/local dates. All 397 backend and 134 native unit cases passed, with four native environment skips. Actual browser downloads, Excel 16.115.3 cell/formula checks and real-backend iPhone Files acceptance passed. Actual native saved bytes matched browser exports for all datasets and a single application. Production/unsigned Release builds, lint and workbook checks passed. The original workbook contains 35 scoped milestones. Each file is capped at 5,000 rows/4 MiB and represents its own snapshot. Vercel reported a successful implementation deployment and the anonymous production export request returned 401. Signed physical-device/TestFlight and cloud/third-party file-provider acceptance remain pending. See the [implementation deployment observation](deployments/2026-12-04-exports-4a0067a.json).

## Account deletion and associated data cleanup

[JG-036](records/2026-12-07-JG-036.md) adds current-password, exact DELETE phrase and final web/native confirmation. One transaction removes all owned business records, file bytes/versions, mail/OAuth credentials and queues, feedback and push bindings. Shared owner locks and session generations prevent old requests from restoring records; clients clear cached private data/preferences and peer browser tabs sign out. All 411 backend and 141 native unit cases passed, with four native environment skips. Actual Chrome and one real-backend iPhone UI case passed confirmation, cancellation, incorrect-password recovery, all-collection cleanup, foreign preservation and session/relaunch checks. Production/unsigned Release builds, lint and workbook checks passed. The original workbook contains 36 scoped milestones. Vercel reported a successful implementation deployment and the anonymous production deletion request returned 401. Provider mail/grants, user-saved copies, infrastructure backups, expiring anonymous operational metadata and binding-free revocation tombstones retain the boundaries stated in the acceptance record. Signed-device/TestFlight acceptance remains separate. See the [implementation deployment observation](deployments/2026-12-07-deletion-f2beee9.json).

## Small-group test preparation

[JG-037](records/2026-12-13-JG-037.md) adds the short [tester guide](../pilot/user-guide.md), [operator checklist](../pilot/operator-checklist.md), exact-account role verification and private read-only feedback/error review. 24 targeted cases and two isolated browser runs passed. The implementation Vercel check succeeded. The designated existing production owner now has a verified admin role. A read-only review found zero feedback responses and zero unexpired error records; owner-page sign-in and the ordinary-account production pass remain open. Following renewed authorization on December 13, the original workbook includes JG-037 and two appended updates, with 37 tasks and all 181 previously supplied hours preserved. New hours remain blank. Saved-file and formula checks passed. Printable PDFs remain unchanged.

## Application pinning

[JG-038](records/2026-12-19-JG-038.md) adds persisted pin/unpin controls on web and bilingual iOS. Pins lead each status column/native list and preserve creation order within groups. Archive/restore retains the pin. 419 backend tests and 147 native units passed, with four native environment skips. Actual Chrome and two simulator UI cases passed persistence, relaunch, cross-client refresh, failures and ownership. Web and unsigned iPhone Release builds, lint and original workbook checks passed. The workbook now contains 38 milestones; new hours remain blank. Vercel reported a successful deployment of the implementation revision. Signed physical-device/TestFlight acceptance remains separate.

## Custom application tags

[JG-039](records/2026-12-20-JG-039.md) adds shared per-application tag editing and exact filtering on web and bilingual iOS. Labels preserve user text, pins, archives and history. 423 backend tests and 152 native units passed, with four environment skips. Actual browser and two simulator UI cases passed create/edit/clear, filtering, pending input, relaunch, cross-client refresh, failures and ownership. Web and unsigned iPhone Release builds, lint and workbook checks passed. The original tracker now has 39 tasks and no inferred new hours. Printable PDFs were unchanged. Vercel reported a successful implementation deployment and an anonymous production application request returned 401. Signed physical-device/TestFlight acceptance remains separate.
