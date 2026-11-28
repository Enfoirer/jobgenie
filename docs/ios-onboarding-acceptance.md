# iOS onboarding and empty-page actions

Implementation began on November 28, 2026. Local acceptance and delivery records were completed on November 29, 2026 (Asia/Shanghai).

## Behavior

An authenticated account with no applications and no saved iOS guide choice can receive a three-step introduction on the Applications tab. The steps explain application creation and history, interview/assessment scheduling and in-app reminders, and application documents with saved versions. Chinese and English follow the existing app language setting. The guide provides progress, Back/Next, Skip, a close button and interactive sheet dismissal. Its final action opens the existing application editor after the guide closes.

Automatic display waits for the foreground Applications surface, completed loading and a quiet interface. Keyboard input, scrolling, tracked controls, editors, navigation presentations, feedback, push destinations and ongoing mutations defer it. Demo mode has no automatic introduction or account writes. Account → Help → Getting started opens the same content manually for any signed-in account, including those with applications or a previous choice. Closing manual replay preserves an existing outcome and timestamp.

The native and web guide choices are independent. A previous web guide does not suppress the first native introduction. `GET/POST /api/onboarding/ios` reuse the authenticated web handler with a server-selected `iosOnboarding` field. The server derives ownership from the session, limits JSON bodies to 512 bytes, validates exactly one completed/skipped action, checks origin and applies 30 writes per account per minute. Responses are private/no-store. An atomic first-choice update preserves outcomes and timestamps through duplicate/concurrent requests. The existing web field and endpoint retain their behavior.

Closing/skipping suppresses another prompt immediately. The app stores only the choice and pending flag under an account-and-service-scoped key and retries failed writes on foreground refresh or the visible Retry action. It shows a dismissible save notice without blocking ordinary use. Other devices learn the choice after the account write and their next read. Delayed replies cannot modify another account; unauthorized responses clear the session. Partial step navigation stays in memory. Relaunch before a terminal choice restarts at the first step.

## Empty pages

- Applications: successful empty loads offer Create your first application. Search/status misses offer Clear filters. Empty archive/active views offer a view switch. Loading and failed reads retain their respective progress/retry states.
- Schedule: a successful load with no schedule items explains interview times and assessment deadlines and offers View applications, switching to the Applications tab. An empty time bucket alone keeps its scoped message.
- Attachments: a successful empty load explains reusable resumes and application-specific document links. Upload your first resume opens the existing system file importer. Upload limits, preview and download behavior are unchanged. Errors do not present themselves as successful empty libraries.

## Validation

The full backend suite passed 371 tests. The native unit suite passed 118 tests with four environment-dependent skips; the isolated real-backend onboarding API case subsequently passed. Nine new native unit cases cover persistence, pending retries, account/service isolation, stale replies, safe gating, manual refresh, demo behavior, unauthorized cleanup, empty-load flags and bilingual strings.

Isolated iPhone simulator acceptance uses a temporary MongoDB replica set, local production Next.js, disposable accounts, actual credential login and system UI. It checks automatic English/Chinese guides, Back/Next, skip and completion, relaunch, manual replay, editor opening, archive/filter recovery, schedule navigation and the file importer. Database assertions check first timestamps, web/native independence and foreign-account isolation. A separate Chrome profile reads the application created by the App, edits it, and a fresh App login reads that change. The first UI attempt used obsolete accessibility identifiers for archive/filter actions; corrected selectors retain the same behavioral assertions. A simulator Mach IPC failure required a clean boot. A parent accessibility identifier masking the upload action was moved to its heading. Visual review found four missing English translations and small touch targets; these were corrected and explicitly asserted before final acceptance.

Production Next.js, scoped JavaScript lint and unsigned arm64 iPhone Release builds passed. Existing automatic web onboarding browser acceptance is included as a regression. Actual logs, reviewed captures, the final results and deployment observation are linked from the JG-033 progress record.

## Reproduction and boundaries

Build the web application first, then run:

```sh
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
IOS_SIMULATOR_ID='<isolated-iPhone-simulator-UUID>' \
IOS_DERIVED_DATA=/private/tmp/jobgenie-ios-onboarding-build \
node ios/scripts/verify-backend.mjs --onboarding-only
```

The harness operates only on temporary local data. It does not complete real mail-provider consent, APNs delivery, physical-device signing or TestFlight distribution. A Vercel deployment makes the backend route available; it does not distribute a new native binary. VoiceOver heading focus and scalable native text are implemented, while comprehensive manual assistive-technology and large-text device review remains a beta-testing activity.
