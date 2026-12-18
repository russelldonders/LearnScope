# Offline workspace • staging

Use test accounts and synthetic files until the device checklist below has passed. There is no backend migration. This feature does not grant new Supabase roles or bypass membership checks.

## Before leaving coverage

1. Sign in online on a personal device with a passcode and open **More → Offline workspace → Unlock and refresh**. Confirm device authentication. The snapshot lasts 24 hours on the device clock. A fresh sign-in, confirmed access and another refresh renew it. A shared phone or shared passcode is unsuitable.
2. In **My records**, check identity, skills, review dates, active goals, experience and up to 30 recent named activities. Choose **Save current personal reminders** to keep a read-only list until the next refresh. The snapshot is a subset of the account. It does not include a full portfolio or all workspaces.
3. In **Learning**, select an enrolled course and download eligible lessons individually. Unscored pages use the existing page renderer, including practice questions. Supported individual media include MP4, WebM, JPEG, PNG and PDF subject to WebView support, HTTPS proxy access, MIME, declared size and a 25 MiB cap. Pages with remote media, edited video, external tools, packages and graded tests require a connection. Practice answers are transient. Downloaded pages can record lesson completion. Final course awards remain online.
4. Managers can open an authorised team skill rating, select **Prepare offline observation**, authenticate and confirm the named learner and skill. This saves only a display label, identifiers and a version derived from the assessment history. The online rating form remains separate. Check organisational policy and permission before taking any records offline.

## Out of coverage

Use **Offline workspace** or the central **Capture** control. Select a skill activity, goal entry, practical self-rating or prepared observation. Use keyboard dictation where the device supports offline speech. Add photos, short videos or documents with the existing picker (10 MiB per file). Confirm the person and skill before saving. Each entry covers one skill and uses the device timestamp. Self-ratings add history and leave baseline and reminder schedules unchanged.

Wait for the saved confirmation. Unsaved form inputs can be lost on close, interruption or lock. Only workspace submissions enter the queue. Standard online forms never silently change to delayed delivery. **Pending** lets you review work, edit notes before the first attempt, discard the local copy or retry. A partial server write can survive local discard. Selecting a validation reminder makes the skill available for review after sync. Confirm the validator and sharing notice online. No access or email is granted by queuing evidence.

## Reconnection and recovery

- Reopen the app online with the same account. The queue checks on connectivity changes, on resume and once per minute in the foreground. Failures back off up to one hour. **Retry sync** bypasses the delay. An expired copy needs an online refresh. If the OS cannot restore the cached account identity, reconnect to sign in. Do not uninstall or sign out while work is pending.
- The app requests limited iOS background time for an active flush. iOS may suspend the WebView. There is no guaranteed transfer after suspension, force quit or reboot. Android uses the same journal and foreground recovery. Each file is checkpointed separately, with no byte-range resumption within a file.
- Verify the activity and attachments online after delivery. A queued lesson is checked against current enrolment and a content fingerprint. Changed lessons require downloading again. A revoked skill, changed goal or changed assessment history blocks the affected entry. Review the live record before discarding or replacing it.
- A manager RPC has a server-generated ID. A lost response leaves an uncertain entry, excluded from automatic retry to prevent duplicates. Check the online rating history. Resolve missing evidence or an absent rating manually before discarding. A known rating ID can resume attachment uploads. There is no atomic cross-service transaction.
- **My records → Remove offline copy** erases the local key and requests file removal if no uploads remain. Explicit sign-out warns before discarding pending work. Session expiry retains the encrypted copy for the same account.

## Engineering and privacy

The mobile bundle lazy-loads the workspace. The native filesystem holds encrypted manifests and opaque files instead of a second relational schema. iOS uses LibraryNoCloud. Android uses private app data with backup disabled. AES-GCM uses platform Web Crypto, a fresh 96-bit nonce per file and account, environment and record identifiers as associated data. The existing Keychain/Keystore-backed adapter stores the per-account key and latest manifest pointer. Writes are serialized. A new manifest is written before switching the pointer. Unreferenced files are cleaned after commits. This is intended for small snapshots and bounded media. Benchmark memory and storage on older devices before increasing limits.

Device-owner authentication gates the workspace UI with a passcode fallback. It does not protect the app-wide session or bind every read to a biometric key. Sync needs device key access without interactive prompts. Closing the workspace, expiry or returning after over one minute in background relocks the UI. A compromised WebView or device, clock changes and access revoked while disconnected remain risks. Refresh rechecks memberships and lesson versions. There is no server-enforced per-organisation offline policy yet. Do not roll out to managed or shared devices until these controls and retention requirements are approved.

## Acceptance checklist

- Run npm run lint, npm run test:run -- src/mobile, the staging build, node mobile/verify-ios.mjs and node mobile/smoke.mjs. Use the guide's staging environment variables and the iOS cloud simulator validation. Never sign the placeholder build.
- Test the staged build on an iPhone with Face ID allowed, denied and locked out. Verify relock, camera cancellation, local file previews, no-cloud files, cold start in airplane mode and expired access. Verify removal and account isolation on a second login.
- Save a photo, two attachments, a practical rating and a goal. Force quit after the saved confirmation. Interrupt delivery after the first attachment and confirm stable IDs, one row, correct skill links and every attachment after retry. Test low storage and a lost connection during a rating.
- Remove team access on a second device and verify rejection on reconnect. Change a lesson to a scored quiz and verify no stale completion. Confirm the validation reminder never shares evidence automatically. Test Android separately before distribution.
