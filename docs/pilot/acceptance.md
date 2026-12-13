# Small-group test preparation

Local acceptance: December 13, 2026 (Asia/Shanghai). Production activation and an actual review of existing production records are separate gates in the [operator checklist](operator-checklist.md).

## Delivery

- [Tester guide](user-guide.md): six short tasks, expected persistence, current mailbox/push/distribution limits, optional neutral feedback and a reproducible issue-report format. No invitations have been sent.
- [Operator checklist](operator-checklist.md): designate an existing administrator, inspect feedback/errors, handle empty results and retention, triage findings and run an ordinary-account pilot pass before invitations.
- `admin:manage status`: inspect without mutation; grant/revoke normalize an exact email, preserve unrelated fields and verify the resulting role. Unknown accounts are not created. Database errors stay generic and connection selection has a ten-second timeout.
- `admin:review`: requires the selected account's live admin role, prints counts only and optionally saves up to 25 recent feedback/error rows to a new private file outside the repository. It reuses the web response projections and error handler, excludes expired incidents, refuses overwrites and parent-symlink paths into the repository, and uses owner-only file permissions. It does not grant permissions or change business data, collections or indexes.

## Actual checks

The targeted run passed 24 cases, including five new operator cases, with no failures/skips. Coverage includes exact-account grants/status/revocation, unrelated-field preservation, malformed/missing input, ordinary/missing/revoked administrator denial, private report limits and fields, secret/comment exclusion from stdout, owner-only output, overwrite refusal and repository/symlink path rejection. Existing feedback/monitoring cases cover account isolation, filters, pagination, privacy, expiry and reference grouping.

The first sandbox run could not bind disposable MongoDB ports (`EPERM`). The same isolated tests passed with the required loopback permission. No production database was used.

Two actual browser runs against the existing production build and separate disposable local databases passed:

- Admin feedback: real credential login, ordinary-account page/API denial, explicit temporary grant, exact-version/empty filters, literal HTML rendering, mobile width, revocation clearing and anonymous 401.
- Monitoring: a synthetic browser failure produced a visible durable reference; password/token/mail-body fixture strings were absent from stored incidents; the admin located the same reference and revocation cleared the view.

Both runs used fresh Chrome profiles and synthetic accounts. The app source did not change, so production compilation and native builds were not repeated. Scoped ESLint, script syntax and diff checks passed. These checks do not close production readiness gates or establish TestFlight/APNs/mail-provider acceptance.

## Production boundary

The designated existing owner account was granted administrator access and its live database role was verified on December 13, 2026. A read-only production review returned zero saved feedback responses and zero unexpired error records, with no further pages. The private snapshot remains outside Git; no feedback, incidents or accounts were seeded. Production owner-page sign-in and an ordinary-account pilot pass remain unverified.

The original progress workbook was updated on December 13, 2026 following renewed authorization: JG-037 and two update rows were appended. Existing entries and 181 previously supplied hours are preserved. New task hours are blank. Printable PDFs were left unchanged.
