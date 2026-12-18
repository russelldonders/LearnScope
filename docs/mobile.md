# LearnScope mobile engineering guide

## Assessment and implementation order

Baseline is origin/staging, four commits ahead of master at inspection. Staging drives Vercel Preview and master drives production. This review covers repository configuration, not deployed settings. React 19 JSX, BrowserRouter lazy pages, Tailwind 4 theme tokens and translated AppHeader already support narrow screens. Playwright uses TypeScript. Capacitor 8 keeps these DOM components and the Vite bundle. Expo could reuse JS data helpers but requires rewriting routing, forms, Tailwind layouts and browser course players or embedding another WebView.

1. Isolate local native assets and project generation. Keep Vercel, migrations and web build independent.
2. Use the same Supabase client, AuthContext, workspace selection and protected routes. Add device storage and PKCE before enabling OAuth.
3. Adapt the existing filtered navigation and evidence form. Test learner and manager journeys first.
4. Validate generated native projects, sign staging only in a restricted cloud environment, then verify on hardware before distribution.

Profiles, experience, qualifications, skills, confidence, learning and assessment pages remain shared. Manager contexts and employer/provider memberships drive workspace access. Coaches, administrators and learners must still pass existing server checks. Navigation visibility is not authorization. SQL migrations and storage policies govern sharing, evidence and validation. No checked-in supabase/functions directory. Vercel api/ handles privileged operations including email, AI and LTI. vercel.json also proxies course content with CSP sandboxing. A local WebView has neither those routes nor those response headers. Do not load arbitrary remote pages into the bridge or relax RLS to compensate. Existing quality, Playwright and platform release workflows remain separate.

## Build from a clean checkout

Use Node 24 and npm ci. Start with feature/mobile-app. No local Mac is required for CI. Do not put signing material in Git or a Vite variable. Export the following values through the shell or a secret manager. The build deliberately ignores Vite env files.

| Input | Staging | Production preparation only |
| --- | --- | --- |
| Command | npm run mobile:staging | npm run mobile:production |
| Apple bundle ID | app.learnscope.mobile | app.learnscope.mobile |
| Callback scheme and Android ID | app.learnscope.staging | app.learnscope.mobile |
| WebView host | staging.localhost | localhost |
| Supabase project | ussqcmfxbbtncjvepuyn | PRODUCTION_PROJECT_REF, a different project |
| MOBILE_PUBLIC_KEY | Staging publishable key or project-matched legacy anon JWT | Corresponding production public key |
| MOBILE_WEB_ORIGIN | Exact HTTPS origin of trusted staging Vercel deployment, no trailing slash, staging as a hostname segment | Verified production HTTPS origin without staging |

Confirm the preview actually uses the staging project and is accessible from the phone without a Vercel bypass token. This host receives authenticated JSON requests. Review its ownership and deployment settings before approving any run. The hostname check alone cannot establish trust. Opaque publishable keys cannot be matched to a project offline. Never supply a service-role JWT, secret key or privileged server environment. Use staging-only accounts and synthetic evidence.

The Apple ID stays fixed when changing backends. Both builds use the same app container. They cannot be installed side by side. Separate local origins isolate Web Storage. The Supabase storage key includes the environment and project for both sessions and PKCE verifiers. This is logical isolation, not separate Keychain access groups. Switching back may restore an earlier session. Sign out before changing builds and check both directions on hardware. OAuth browser cookies and OS permissions can persist.

The script builds mobile-dist, writes capacitor.config.json and ios/App/Mobile.xcconfig and syncs both platforms. These outputs are ignored. Rebuild when changing targets and before opening a native IDE. Use the npm scripts for sync. A standalone cap sync would copy the last iOS config to Android. Keep native source edits under ios and android. Run npm run dev for the web UI. A web browser cannot use the device vault. Use npm run build for the unchanged web target. No server.url is configured. All application JS is bundled. Ordinary page-based tests, course media and assessment forms use shared code. SCORM, xAPI, cmi5 and LTI launches in CourseLearn use a separate browser login. Verify standalone skill packages, downloads, third-party integrations, cross-origin media and export formats separately. The HTTP adapter supports JSON API calls, not binary API responses or multipart API uploads. Supabase Storage stays on the standard client.

## Optional administrative setup from a trusted checkout

Run these commands from a trusted computer with Node 24. The default mode checks the settings without writing. Review the script before granting access. Keep administrator tokens out of the repository, CI, chat and the app.

* With GitHub CLI authenticated as a repository administrator, use `node mobile/staging.mjs github --apply`. This creates ios-staging only if absent, requires russelldonders to approve, disables administrator bypass and restricts deployments to the mobile branch and TestFlight tags. Self-review is permitted for the individual account. Existing environments are checked without changing them. Correct incomplete settings manually, then run `node mobile/staging.mjs github --check`. Verify the bypass checkbox in GitHub if its API omits that field. The upload workflow checks protections before it requests environment secrets.
* With a Supabase management token provided only through the local SUPABASE_ACCESS_TOKEN environment variable, use `node mobile/staging.mjs supabase --apply`. The script reads the staging Auth redirect list twice to detect concurrent edits, appends the callback if absent and verifies the result. Avoid simultaneous dashboard edits. Clear the token from the shell after use. The dashboard method below avoids creating a management token.

## Staging auth setup

In the **staging** Supabase Authentication URL settings add the redirect pattern `app.learnscope.staging://auth/callback/**` only. Leave the site URL and existing web redirects alone. Preserve the existing Google provider and its Supabase HTTPS callback. Test dashboard, welcome, profile and reset-password returns, plus pending invitations and enrolment. Complete confirmation and recovery on the initiating device. PKCE verifiers live there. Use a pre-confirmed staging learner for the first smoke test.

Mobile uses Supabase PKCE with automatic URL parsing disabled. The OS delivers links to the App plugin. The handler accepts a single code on known routes and forwards only invite/enrol parameters on welcome. Browser sign-in uses the Capacitor Browser plugin. Password sign-in, refresh, expiry and logout use the existing auth listener and client. Sessions and verifiers use device secure storage with no plaintext fallback. iOS uses an unlocked, device-only Keychain entry with synchronization disabled. Explicitly sign out before transferring a device. Keychain entries may survive reinstall.

## No-Mac TestFlight setup

Follow the [Apple registration, signing and installation guide](iphone-setup.md). The iOS workflow uses one app record. It checks the compiled identifier, callback scheme, WebView hostname and staging bundle markers before upload. Keep the staging Supabase redirect unchanged.

## Verification and maintenance

Run npm run lint, npm run test:run -- --maxWorkers=4, npm run test:db:pglite and npm run build. Run pgTAP only on a local Supabase stack. Existing Playwright includes iPhone 13 WebKit and desktop projects. Use staging-only E2E settings from env.test.example. After mobile sync run npx playwright install chromium and node mobile/smoke.mjs for offline bundled sign-in rendering with an empty mocked bridge. CHROMIUM_PATH can select a local Chromium. These checks do not exercise Apple hardware.

Before every beta, verify on a physical iPhone with synthetic accounts.

* Test small and large displays, landscape, notch, keyboard, swipe back, VoiceOver, large text, dark/light themes, slow startup and empty accounts. Check the More menu, current tab, keyboard dismissal and dialogs.
* Test Google cancellation, password login, reset, cold and warm redirects, an invalid code, expiry after backgrounding, revoked access and logout followed by relaunch. Confirm no token appears in Web Storage, logs, snapshot or shared URLs.
* Capture a certificate photo and short workplace video. Try denial, cancellation, HEIC, document selection and files over 10 MB. Check the private skill-evidence object and signed URL expiry. Interrupt Wi-Fi during upload. Inspect saved records before retrying because assessment creation and upload are separate writes.
* Test self-assessment and manager observations, validators, withdrawn learner consent and unrelated organisation denial. Verify coach, training provider and organisation admin access with distinct memberships. Test restricted routes directly, sharing and revocation, timelines, courses and test scoring. Confirm server-side enforcement using two accounts.
* Verify app switcher masking and Android backup exclusion. Check after dependency updates for new entitlements, privacy manifests and required-reason APIs.

OWASP MASVS review priorities include storage, authentication, network, platform interaction and privacy. This is a design review, not a penetration test. The device vault protects data at rest but an active WebView can request session data. Audit script injection, cached profile data, signed links and native dependencies before release. Prefer verified Universal Links/App Links over custom schemes for production. Keep staging and production separate. Connectivity is advisory. Reads retain existing retries. The opt-in [offline workspace](offline.md) journals supported entries and checks account access before retrying. Ordinary forms remain online-only. Push needs consent, APNs/FCM credentials, server token lifecycle and privacy-safe payloads. New mobile prompts still need localization.

Marketing version 1.0.0 lives in the Xcode project and Android Gradle file. Bump both for releases. CI encodes workflow run number and attempt into three CFBundleVersion components. Android uses a positive growing BUILD_NUMBER. After staging sync use JDK 21, Android SDK 36 and `cd android && ./gradlew assembleDebug`. Verify system back, capture, Keystore, deep links and edge-to-edge insets before enabling Android distribution. No Android release key or Play upload is configured. Upgrade Capacitor packages together, review native template diffs and regenerate assets from mobile/icon.png as branding changes.

Before a separate approved production release, reuse the Apple record, build a new production binary with its own callback allowlist, audit privacy declarations and SDK manifests, assess Sign in with Apple requirements for Google login, verify in-app account deletion, content rights, tracking, age rating, accessibility and subscription rules. Provide screenshots, support and privacy URLs, review credentials and submission notes. Recheck current Apple SDK rules and approve production signing and submission separately.

## Internal beta security review

See [internal TestFlight copy and acceptance steps](testflight.md). This source review covers the mobile implementation and the OWASP MASVS areas below. It does not certify compliance or confirm the live backend configuration.

| Area | Current control | Required device check |
| --- | --- | --- |
| Storage | Supabase session and PKCE verifier use the native vault. iOS Keychain access requires an unlocked device and excludes sync. Android uses Keystore-backed encryption. A vault error must not switch to web storage. | Lock during refresh, reopen, sign out and reinstall. Check for a surviving iOS Keychain entry. |
| Authentication | PKCE callback checks, foreground refresh and explicit sign-out failure feedback. An initial vault failure offers retry. Platform-admin impersonation requires the web console because it relies on isolated browser sessions. | Try expired and revoked sessions, simultaneous callbacks and account switching. Confirm stale screens cannot expose prior data. |
| Platform and privacy | iOS masks the app switcher. Temporary image preview URLs are revoked. Photos and files remain subject to operating-system storage and sharing. | Verify background snapshots, camera permission denial and metadata. Screenshots and embedded location metadata remain risks. Test only with synthetic files. |
| Network | Known offline state blocks submission in the activity, practical assessment and manager rating forms. A confirmed rating followed by an error disables resubmission in that form. | Disconnect mid-write. An unacknowledged insert may still have reached the server. Review history before retrying. Server idempotency and orphan-file cleanup remain open. |

### Biometric decision

The offline workspace asks for device-owner authentication with biometric or passcode fallback. App-wide Face ID login remains disabled. The current Keychain setting permits access on an unlocked device. A separate JavaScript prompt would leave session restoration and refresh outside its protection. An optional device lock should gate native access to session material before Supabase initialises and after background timeout. Evaluate LocalAuthentication with Keychain access control on iOS and BiometricPrompt with an authentication-bound Keystore key on Android. Never collect biometric samples or store a password. Keep authorisation, token revocation and membership checks on the server.

Before rollout, define shared-device policy, re-lock timing and a recovery path through full Supabase sign-in. Cover biometric enrolment changes, cancellation, lockout, no passcode, expiry, interrupted camera capture, deep links while locked and account removal. Require an approved architecture decision and physical-device tests before changing the vault.

### Branding and automated checks

The native launcher and splash use mobile/icon.png. The mobile build substitutes mobile/mark.svg for the web favicon in the output directory only. The sign-in warning depends on the staging scheme. Keep the two marks aligned and review small sizes and contrast before release.

The bundled Playwright smoke test exercises keyboard navigation, touch return from password recovery, overflow and axe WCAG A/AA checks on signed-out screens. It uses a mocked native bridge. Component tests simulate offline and partial writes with synthetic accounts. Run the validation command in .github/workflows/mobile.yml and the full web suite before signing.

## Learner navigation and capture checks

On a staging iPhone, open Capture from Skills. Learners without skills should see a link to add one. With a skill, try a typed note, keyboard dictation and Speak where the web view supports speech recognition. Review the proposed activity before saving. Repeat from Home using Log again. Verify that the activity appears only once.

For evidence, enter a short title and choose Photo, Video or Files before submitting the note. Check the title and attachment in the full activity form, remove a file, add another, choose skills and save. Selections live in memory until submission. Closing the form discards them. Use non-sensitive examples and check camera and microphone permission denial. Check the 10 MB per-file limit and retry after losing connectivity.

Verify Home counts, More dismissal and People visibility with learner and manager accounts. Expand the Skills recommendation and compare Learning groups with the web account. Lesson progress alone does not set the course completion date. Verify the profile photo, skills profile, privacy settings, language picker and required name setup with large text in both themes.

For the separate manual push test see [First TestFlight push](../mobile/PUSH.md).
