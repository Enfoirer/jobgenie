# Application pinning

## Behavior

The web application card has Pin and Unpin controls, a visible Pinned label and an accessible pressed state. Pins lead each existing status column. The bilingual iPhone list has a separate 44-point pin button and a Pinned label. Search, status filters and active/archive views retain their existing membership rules.

Both clients save the same Boolean `pinned` property through the authenticated application PATCH endpoint. Old records without the property are unpinned. Pins are grouped first, then ordered by creation time descending with a stable descending ID tie-break. Unpinning restores that creation order. Native legacy/demo rows without creation dates keep their relative order. A pin does not change application status, status-event timestamps, history, schedules or analytics. Archive/restore preserves it. Demo changes remain in memory.

Changes appear on the other client after refreshing or reopening its application list. This feature adds no background polling or offline write queue. Writes send the intended Boolean rather than a server toggle, so retries do not invert it twice. Failure preserves the previous state and permits retry. The native client validates the returned ID and Boolean, invalidates earlier list/detail requests after success and discards replies from a prior account generation. Pin operations and conflicting visible mutations are disabled while saving.

## Permissions and storage

The existing owner-filtered, transactional mutation path and per-user deletion fence protect updates. Non-Boolean values are rejected without coercion. No migration, new endpoint, dependency or production data seeding is required. Existing metadata edits and status actions preserve saved pins.

## Local verification

Run `npm test` for backend coverage. The run on December 19, 2026 passed 419 tests, including pin persistence, idempotency, unchanged history/status, strict Boolean validation, ownership/deleted-account rejection and ordering of missing/false/true fields.

After the production web build, run:

```sh
node scripts/verify-job-editing-ui.mjs --pins-only
IOS_SIMULATOR_ID=<available-iphone-id> IOS_DERIVED_DATA=<private-build-path> node ios/scripts/verify-backend.mjs --pins-only
```

The actual isolated Chrome run passed credential login, pin/unpin and refresh, restoration of creation order, archive/restore retention, unchanged history, foreign-owner and invalid-input denial, failed-network recovery and 390-pixel mobile layout. Captures use synthetic local data.

The final native unit run passed 147 tests with four environment-dependent skips (151 executed), including six pin cases covering legacy records, ordering, demo metadata edits, response validation, failure preservation, 401 cleanup, localized labels and discarded prior-account replies. Two actual simulator UI cases passed pin/relaunch and web-unpin/native-repin followed by sign-out and relaunch. The same disposable database and real credential sessions were used for the Chrome round trip. History was unchanged and a foreign-owner pin request returned 404. Actual logs, captures and the implementation deployment observation are linked from the task's development record. The initial native full-suite run exposed an existing calendar assertion that interpreted a UTC New Year timestamp in the device time zone. The assertion now explicitly uses UTC; production reminder behavior was unchanged. The first pin UI attempt could not find a row below the lazy list's visible area; the test now scrolls before querying its control.

Production compilation uses synthetic local configuration and no production database. The initial build stalled under the host Node runtime, and a retry without build configuration failed module initialization. The final build passed using the bundled runtime and local-only placeholder configuration. Native unsigned arm64 Release compilation and simulator testing do not establish signed physical-device or TestFlight acceptance.
