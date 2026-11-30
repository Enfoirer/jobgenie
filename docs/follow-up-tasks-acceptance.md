# Follow-up tasks across web and iOS

Implemented and locally accepted on December 1, 2026 (Asia/Shanghai). JG-034 records the implementation revision, actual logs, reviewed captures and deployment observation.

## Scope and behavior

Each task belongs to one of the signed-in user's applications. Add a title (1–200 UTF-16 units), notes (up to 4,000), an optional deadline and a per-task reminder switch. Edit, complete, reopen or delete tasks. Tasks have their own records and never create status history or change the application's current status. The application association is immutable after creation. Create a new task to associate different work with another application.

The web Calendar & To-do page and application timeline provide the task panel. The iPhone Schedule tab and application detail provide Follow-up tasks. Web UI is English; iOS follows the existing Chinese/English language setting. Both clients share the same authenticated API and MongoDB records. Open, overdue, missing-deadline and completed views remain distinct. Completed records keep their completion time. Overdue alone does not mark work complete.

Open tasks appear in the unified calendar with their titles and deadlines. Undated tasks stay in Needs a time. Calendar task actions reach the task editor; interview/assessment actions continue to use history editing. Application archive pauses its calendar items and reminders while retaining the tasks. Restore resumes eligible reminders. Deleting an application deletes its tasks. Explicit follow-up tasks remain meaningful after Offer or Rejected and continue until completed/deleted, archived, opted out or expired.

## Persistence, ownership and concurrency

- `GET /api/tasks?jobId=<optional owned application>` lists task DTOs joined to current owned applications. Missing or foreign applications are indistinguishable (404).
- `POST /api/tasks` accepts `jobId`, `title`, `notes`, `dueAt`, `reminderEnabled` and a UUID v4 `requestId`. Repeated identical requests return the same task. Reusing an identity with changed input returns 409. A deleted task's identity cannot recreate it.
- `PATCH /api/tasks/:id` accepts editable fields and a required integer `version`; `completed` is a boolean action and completion timestamps come from the server. Owner, application, occurrence and timestamp fields are protected.
- `DELETE /api/tasks/:id` requires the current `version`. Deletion is a tombstone, omitted from all client lists and calendar projections.

Mutations use the existing per-user transaction lock shared with application/mail/reminder operations. Version conflicts return 409 instead of overwriting another device's changes. Both editors retain unsaved input on failure; close, refresh and reopen after a conflict. Native account/session generations reject late reads/writes. Logout clears loaded tasks. Demo tasks are memory-only and reset with the demo session.

All task routes authenticate before database access, enforce allowed methods, reject cross-origin writes and non-JSON input, bound streamed bodies to 20 KB and limit writes to 60 per account per minute. Responses are private/no-store. Server errors use safe existing monitoring; passwords, tokens, task text and mail bodies are not added to diagnostic records. New records contain only data needed for this feature.

Deadlines require an explicit zone and valid calendar date, within UTC years 2000–2100. Store instants in UTC and display/edit them in the device/browser's local time zone. Untouched deadlines retain seconds/milliseconds during metadata edits, so editing a title or notes does not generate a new reminder.

## Reminder rules

Tasks share the user's global enabled setting and 15/30/60/1,440-minute lead choices. An enabled task with a deadline can remind only from the lead boundary until the deadline. Missing or past deadlines do not notify. Read, 10-minute snooze and cancellation use the existing reminder controls. Snooze requires more than ten minutes remaining. Cancellation affects this occurrence; it does not complete or delete the task.

Completing, deleting, clearing a deadline or disabling task reminders immediately removes eligibility. Changing the deadline or reminder switch, or completing/reopening, increments an independent occurrence revision and clears prior handling state. A→B→A is a new occurrence. Title/notes edits retain the occurrence. Global reminder off/on retains handling state. Completed work reappears only after explicit reopening; reopening an already overdue task does not send a late alert.

The existing APNs worker supports task identities, occurrence revisions, device bindings and snooze phases. It rechecks live task/job state before and after transport. Stable per-task delivery IDs deduplicate repeated worker runs; two tasks have separate collapse identities. Old notification resolution fails after completion, rescheduling, deletion or account changes. Native confirmed changes remove the affected cached task reminder and clear outdated delivered alerts before refresh. A notification already accepted by Apple cannot be guaranteed retractable; opening it always validates current server state.

Clients refresh after confirmed changes and on foreground/manual refresh. Visible task lists poll every 30 seconds. This is refresh-based synchronization; it is not instantaneous cross-device streaming. Confirmed native changes survive failed refreshes; previous data during read failure is marked with an error and never presented as a newly successful empty result.

## Validation and reproduction

Backend coverage includes all task operations, protected fields, ownership, bounds, exact-time reminder windows, retry identities, concurrent edits, stale actions, completion/reopening, A→B→A changes, archive/delete cascades and APNs task deduplication/resolution using a fake transport. Native tests cover draft precision, nullable task/history identities, filters, lifecycle/demo isolation, stale account replies, failure handling and both languages.

Actual isolated browser checks cover create/edit/complete/reopen/clear/delete, persisted reloads, conflict draft retention, failed-read recovery, ownership, unchanged deadline precision and desktop/mobile layouts. The iPhone simulator creates and edits tasks through real authenticated APIs, survives relaunch, completes/reopens, clears a deadline, reaches both entries, and reads a persisted web edit before native deletion. Database assertions verify unchanged status/history, one created task and reminder cleanup.

```sh
npm test
npm run build
node scripts/verify-job-editing-ui.mjs --tasks-only
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer \
IOS_SIMULATOR_ID='<isolated-iPhone-UUID>' \
IOS_DERIVED_DATA=/private/tmp/jobgenie-tasks-build \
node ios/scripts/verify-backend.mjs --tasks-only
```

The final counts and actual output are retained in the JG-034 delivery record. Acceptance uses temporary MongoDB, local production Next.js, disposable Chrome profiles and simulator accounts. Unsigned arm64 Release compilation is separate from signed physical-device/TestFlight distribution. Real APNs delivery still requires the existing outstanding Apple configuration and scheduler; this delivery does not claim real-provider acceptance.
