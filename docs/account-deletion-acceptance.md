# Account deletion and associated data cleanup

Implemented on December 7, 2026 (Asia/Shanghai). JG-036 adds permanent account deletion to web and bilingual iOS.

## Confirmation and entry points

Open **Account** in the horizontally scrollable dashboard navigation, or **Account → Delete account** in iOS. Export data first if needed. Enter the current password, type the exact phrase `DELETE` and confirm the final destructive action. Cancel performs no server deletion. Wrong passwords preserve the account and allow a new attempt. Demo mode cannot delete a real account.

`DELETE /api/account` accepts only `password` and `confirmation` in a bounded JSON body. The authenticated session determines the account; callers cannot supply another user ID. Requests require same-origin context, a current password and matching credential version. Five attempts per account per 15 minutes are allowed. Passwords and bodies are never diagnostic fields.

## Cleanup and concurrency

One majority-committed database transaction removes the user and all owned applications, status history, follow-up tasks, uploaded file bytes, retained resume/cover-letter/portfolio versions, mailbox credentials and metadata, stored/queued emails, pending review items, browser/native OAuth attempts, push device registrations and delivery records, feedback responses and feedback preferences. Password-reset state and onboarding/reminder preferences are embedded in the removed user. Cleanup errors roll back the transaction instead of leaving a partially deleted account. Large-account transaction/runtime limits can cause a safe failure; this version does not silently truncate or claim a background cleanup succeeded.

The transaction shares the existing per-user write lock. Upload creation, email ingestion/completion/review and OAuth-attempt creation now use that lock as well. Existing job/task/document/feedback/mailbox/push writes already participate. A write that commits first is included in cleanup. A write resuming after deletion cannot match the user and cannot recreate personal records. OAuth callbacks and mailbox token/cursor saves update existing records without upserts. Late push outcomes cannot recreate deleted delivery/device rows.

The password and authorization version are checked again inside the transaction after bcrypt verification, preventing a concurrent password reset from authorizing deletion with stale credentials. Missing users invalidate every existing JWT session. Re-registering the same email creates a new ID; old requests remain bound to the deleted ID.

Successful responses expire base/chunked NextAuth session and mailbox state cookies. The web clears only this account's cached guide/feedback choices, not unrelated browser storage, broadcasts a deletion signal to other tabs and reloads to login. iOS clears the session vault/cookies, cached previews, private in-memory records and pending account preferences, detaches notifications and advances session generations. Late reads or deletion responses cannot restore records or sign out a replacement account. Remembered sessions accept the terminal cookie-clearing response without attempting to persist a missing session cookie.

## Scope boundaries

Deletion removes active JobGenie database records. It does not delete messages in Gmail/Outlook, remotely revoke every provider grant, remove files already exported to user-controlled destinations, or claim erasure from infrastructure backups. The interfaces explain saved-copy and mailbox ownership. Provider access can also be removed in provider settings. Existing infrastructure backup retention is outside this application operation.

Existing diagnostics contain allowlisted operational metadata rather than user IDs, email bodies or credentials. Hashed rate-limit buckets and anonymous diagnostics retain their existing expiry. A late cookie-free push revocation may leave an inert sequence tombstone without a user, token, session or binding; this prevents stale registration after logout and does not restore an account. APNs notifications already handed to Apple cannot be recalled, but their destinations are invalid once the account/occurrence is gone. Real Apple delivery and signed physical-device/TestFlight acceptance remain separate.

If the deletion response is lost, the client reports an unconfirmed result rather than automatically repeating a destructive operation. Signing in again checks whether the account still exists. A fresh account using the same email starts without the deleted data.

## Local acceptance

- The full backend suite passed 411 cases. Fourteen account-deletion cases cover every owned collection, binary records, foreign preservation, rollback, password-reset contention, strict inputs, origin/auth/rate limits, expired cookies, overlapping writes, late upload/provider/AI results, OAuth/push/feedback writes, in-flight push outcomes, browser preferences and a fresh identity for reused email.
- The full native unit suite passed 141 cases with four existing environment skips. Seven new cases cover validation and byte limits, remembered-session cleanup, preview removal, wrong-password/network failures without automatic retry, demo, late reads/replacement accounts and account-scoped stored preferences. The affected seven-case suite passed again with a remembered-session cookie-expiry assertion.
- Actual isolated Chrome acceptance passed the exact phrase and final confirmation, cancellation, wrong-password recovery, cleanup across every owned collection, foreign isolation, local preference cleanup, a second tab signing out, authenticated-API rejection and dashboard refresh returning to login. Desktop/mobile confirmation screenshots were reviewed.
- One final real-backend iPhone 17/iOS 26 UI case passed exact confirmation, cancellation, incorrect-password recovery, permanent deletion and signed-out relaunch. Independent database assertions verified every owned collection was empty and all foreign records were unchanged.
- Production Next.js, simulator and unsigned arm64 iPhone Release builds and scoped lint passed. No production account was deleted or production business data accessed for acceptance.

The first native UI run exposed an iOS 26 adaptive confirmation popover that omitted a visible Cancel button. The final confirmation uses an alert and dismisses the keyboard so both choices remain explicit. A second UI run required a first-match selector because SwiftUI exposes nested accessibility elements for the alert action. The final run passed. The initial cleanup fixture also needed unique join keys to satisfy the document-version index. Failed outputs are retained with successful reruns.
