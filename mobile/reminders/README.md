# Goal check-ins for LearnScope Beta

For the Beta setup only the staging project `ussqcmfxbbtncjvepuyn` and Apple topic `app.learnscope.mobile.staging` are supported. This is an internal pilot. The mobile build alone cannot send notifications.

## Hosted Beta deployment

The Supabase Edge Function and Cron replace the standalone worker. Do not run both. Only install in LearnScope Staging. Apply staging.sql first, then scheduler.sql. Configure APNS_TEAM_ID, APNS_KEY_ID and APNS_PRIVATE_KEY_BASE64 (base64 of the complete PEM file) in staging Edge secrets. The runtime provides SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.

Bundle from the repository root with `node_modules/.bin/rolldown mobile/reminders/index.ts -f esm --minify -o /tmp/beta-edge.js`. Deploy that single bundle as index.ts for beta-goal-reminders. Gateway JWT verification is off because each invocation instead requires a single-use database ticket lasting 90 seconds. Keep the private schema inaccessible to app users. The function accepts no client-specified notification content or destination.

Run `select beta_push.enqueue(true)` in staging. Look up the returned request ID in net._http_response. A signed probe with endpointStatus 405 is expected because the connectivity check uses GET with no token or device. Only an actual alert verifies Apple authorisation. Apply enable.sql after verification. Cron checks every five minutes and only enqueues when registrations are due. Inspect cron.job_run_details and net._http_response for errors and aggregate delivery counts. Pause with `select cron.unschedule('learnscope-beta-goals')`. Never print APNs tokens, request headers or secrets. Run the test suite after editing the shared policy and redeploy the bundle.

## Standalone alternative

1. In the [staging SQL editor](https://supabase.com/dashboard/project/ussqcmfxbbtncjvepuyn/sql/new), verify the project reference and apply [staging.sql](staging.sql) as the project owner. Keep this file outside automatic migrations. It creates private tables with RLS, a view and four RPCs. Leave the private schema out of the exposed schema list. Check that calling beta_goal_candidates as authenticated fails. Test on actual staging before trusting a new Supabase Auth schema version.
2. In [Apple Developer Keys](https://developer.apple.com/account/resources/authkeys/list), use an APNs signing key authorised for **production APNs** and the Beta topic. TestFlight uses production Apple transport for both apps. Prefer topic-specific access. A compatible existing key is fine. App Store Connect upload keys cannot sign pushes. Save the .p8 securely when created. Keep the current push-enabled Beta profile.
3. Run one copy of the worker on an always-on **trusted** staging machine with Node 24.10+ and outbound HTTPS including HTTP/2 to Apple. No public endpoint, npm installation or additional database scheduler is needed. The worker uses native Node modules and the repository's shared goal logic. Use an unprivileged account and a reviewed checkout. Supply these server-only settings through the host secret manager or a file readable only by that account, outside the checkout.

| Name | Source |
| --- | --- |
| BETA_SUPABASE_SERVICE_ROLE_KEY | Staging legacy service_role JWT, checked for project and role before use. This has broad privileges. |
| APNS_TEAM_ID | Apple developer team identifier |
| APNS_KEY_ID | APNs signing key identifier |
| APNS_KEY_FILE | Absolute path to a read-only APNs .p8 file on the worker |

Never use VITE variables, mobile build environments, public workflow logs or chat for these secrets. Run from the repository root with the host's process supervisor configured to restart on failure. For a local pilot the following uses an external environment file. Delivery stops while the machine sleeps.

```sh
node --env-file=/etc/learnscope/beta-reminders.env mobile/reminders/worker.mjs
```

The worker checks immediately and then every five minutes. Monitor the aggregate accepted, expired and failed counts. Apple acceptance does not guarantee display. Stop the process to pause all deliveries. To turn off a single device use Profile or sign out. A revoked session cascades to its registration. A failed network request during logout also triggers an attempt to unregister with iOS. Reopening on a different login revokes the previous installation binding when connected.

## Behaviour and limitations

- Off until Profile → Goal reminders → Enable reminders. One phone per account. Re-save after travel to adopt a new timezone. Equal quiet-hour endpoints disable quiet hours. Missing local times during DST or downtime skip the check. The local-day claim prevents repeated-hour duplicates.
- The ten-minute window starts at the preferred time. Active goals use the same goalDueOn and computeGoalProgress functions as the dashboard. A target already reached, an upper limit, an activity recorded for today or a matching entry saved in the last four hours suppresses that goal. An unrelated goal can still trigger one generic alert. Only synced activities count.
- The private database returns date and measurement data for owned skills, including secondary skill links. It rechecks preference revision, session and scheduling at claim time. Claiming before delivery trades retries for at most one attempt per local day, even during failures. Edits after the snapshot can race a send. Invalid tokens are removed by revision. A generic tap opens Capture when signed in. No arbitrary routes, names, goal details or evidence are sent to Apple.
- Designed for a small Beta group. Before scaling add pagination, bounded delivery concurrency and monitoring. The current single worker scans due registrations and reads matching history. Review PostgREST row limits before expanding the pilot.

## Verification

Run `node mobile/reminders/test.mjs` and `npm run test:run -- src/mobile src/lib/skillGoalProgress.test.js`. The database test uses disposable PGlite fixtures and a simulated HTTP/2 Apple response. CI checks both app identities.

After staging setup, approve a new Beta upload. On an iPhone with a test account and a skill, create an unmet daily activity goal. Set a reminder five minutes ahead, outside quiet hours, enable weekends if needed and allow iOS notifications. Background the app and check the lock screen and tap path. Confirm offline behaviour, denied permission, logout, account change, quiet hours and a completed target separately. Use a different test account or day for each successful delivery. Confirm that a second check on the same day sends nothing. Verify production has no Goal reminders control.

## Preparing the production internal TestFlight pilot

After approval for live database changes, verify the actual project reference against the production build. Run `PRODUCTION_PROJECT_REF=<ref> node mobile/reminders/prepare-live.mjs /tmp/learnscope-live` from the repo root, using a new output directory. This only generates files. It does not deploy them.

Review live.sql and scheduler.sql, verify there are no conflicting objects and apply to the authorised live project in that order. Confirm RLS and service-only claims, and check the settings RPC as a signed-in test user. Configure production Edge secrets with the production topic-specific APNs key. Deploy index.js as live-goal-reminders using the same single-use ticket authentication as Beta. Probe with `select live_push.enqueue(true)` and inspect the matching response. Apply enable.sql last. Pause with `select cron.unschedule('learnscope-live-goals')`. No Beta devices, tokens or preferences transfer.

Enable Push Notifications for app.learnscope.mobile and regenerate the App Store Connect profile. Replace PRODUCTION_PROFILE_BASE64 in ios-production. Sign only via the protected internal workflow. Opt in on the test iPhone and verify a scheduled alert and tap to Capture before expanding access. The offline queue remains disabled. The small pilot limitations above also apply to this environment.
