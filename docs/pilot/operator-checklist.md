# Small-group test operator checklist

Use [the tester guide](user-guide.md) for the invitation. Do not send credentials or share an administrator account with testers. This checklist records readiness gates, not a completed production rollout.

## Administrator setup

The owner selects an existing JobGenie login account. Connecting Gmail or Outlook elsewhere does not create a JobGenie account or grant administration. Confirm the intended deployment/database before running a role command. Keep `MONGODB_URI` server-only and out of chat, Git and shared logs.

```sh
npm run admin:manage -- status owner@example.com
npm run admin:manage -- grant owner@example.com
npm run admin:manage -- status owner@example.com
```

These commands load a local `.env.local` when present. `status` only reads the account. Grant/revoke change only its role and read it back to verify the result. No account is created, password changed or business data deleted. An unset or legacy role has no administrator access. Revoke with `npm run admin:manage -- revoke owner@example.com`.

Sign in as the designated owner and open:

- `/dashboard/admin/feedback`: saved ratings/comments; platform, exact version, missing version, response source and inclusive UTC-date filters.
- `/dashboard/admin/errors`: reference lookup, platform/version and UTC-date filters; safe category, route, method/status and occurrence counts.

Confirm both pages load with the owner and deny an ordinary test account. Confirm an anonymous request cannot read either API. Page access and API reads check the live database role. Refreshing clears results after access is revoked. Do not generate fake incidents or seed ratings in production to make these pages look populated.

## Review existing records

Read the existing feedback and active diagnostics before inviting testers. Record actionable problems privately; do not commit user comments, screenshots with customer data, account identifiers or credentials. Empty results mean that no matching records are returned, not that monitoring was tested successfully.

```sh
# Prints counts only; performs no application/database writes.
npm run admin:review -- owner@example.com

# Optional private snapshot: parent directory must exist, outside the repository.
# The destination must be new; existing files are never overwritten.
mkdir -p ../records/jobgenie/pilot
npm run admin:review -- owner@example.com --output ../records/jobgenie/pilot/review-YYYY-MM-DD.json
```

The private JSON uses the same feedback projection and error-review handler as the admin views, requires the selected account to be an administrator and saves at most 25 recent rows per category. It includes comments and must stay private. `moreFeedback`/`moreErrors` indicate additional pages; use the web interface to continue. `feedbackTotal` counts matching responses; `activeErrorRows` is a page size, not the total number of incidents. Scripts disable automatic index/collection creation. Diagnostic expiry is 30 days, so older issues may no longer be visible. Search hosting logs by `JG-...` when no database record exists; collection is best effort and error counts are not unique affected users.

## Invitation and observation

1. Start with 3-5 voluntary testers. Explain the pilot scope and ask them to use invented data. Give everyone the same task guide; do not recruit only users likely to leave positive scores.
2. Check sign-in, creation/refresh, schedule changes, task completion, document association and CSV download with an ordinary account. Use the guide's supported file limits. Keep destructive account-deletion testing optional and separate.
3. Set the support destination to replies to the actual invitation before sending it. The tester guide deliberately names no unconfigured help email. Do not invite testers until someone can receive and review their issues.
4. After the tasks, request optional overall/recommendation ratings using the existing manual feedback entry. Do not shorten automatic-invitation delays or repeatedly solicit another response after someone declines.
5. Review feedback with platform/version/source filters. Keep manual and automatic-invitation samples separate; recommendation stars are not NPS. Do not infer a representative satisfaction score from 3-5 volunteers.
6. Triage issues by severity, reproduction steps, version and error reference. Record whether an issue was reproduced, fixed, retested or still open. For saves or data loss, pause additional invitations until investigated.

## Launch gates

- [x] Owner account exists in the configured production database and verified role is admin (December 13, 2026).
- [ ] Owner has opened feedback/errors; ordinary and anonymous access is denied.
- [x] Existing ratings and active errors reviewed on December 13, 2026: zero feedback and zero unexpired errors, no additional pages. Private snapshot retained outside Git.
- [ ] An ordinary-account pass through the tester guide has completed on the target deployment.
- [ ] Test invitation and monitored reply destination are ready.
- [ ] Mailbox and background push limitations are communicated; no TestFlight readiness claim is made.

Missing production access, configuration or owner sign-in leaves the relevant gates open. Isolated automated tests do not close production gates.
