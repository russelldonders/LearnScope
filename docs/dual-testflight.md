# LearnScope and LearnScope Beta on one iPhone

| | LearnScope | LearnScope Beta |
| --- | --- | --- |
| Apple record | Keep your existing record | Create a second record |
| Bundle ID | `app.learnscope.mobile` | `app.learnscope.mobile.staging` |
| Backend | Live accounts and real data | Staging accounts and test data |
| GitHub environment | `ios-production` | `ios-staging` |
| Signing profile secret | `PRODUCTION_PROFILE_BASE64` | `BETA_PROFILE_BASE64` |
| Supabase redirect to add to the matching project | `app.learnscope.mobile://auth/callback/**` | `app.learnscope.mobile.staging://auth/callback/**` |
| TestFlight trigger | `ios-live-internal-*` | `mobile-testflight-*` |

Both workflows export internal testing builds only. Normal branch pushes cannot sign an archive. TestFlight builds expire after 90 days. A live TestFlight app uses the same accounts, permissions and database as the live website. Changes made there affect real users.

## 1. Protect the currently installed app

Build 1.12.1 and earlier staging builds used the permanent Apple record. A future live update will replace that installation. Open the current app while connected. If Offline workspace is present, unlock and refresh, check **Pending** and verify your entries and attachments on the staging website. Resolve any uncertain observations before switching. Do not delete the app or approve a live update while work is unsent. After verification, remove the old offline copy and sign out. The new apps have independent containers, origins and session keys. Local drafts do not transfer. Staging data stays on staging.

## 2. Set up Beta

1. In [Apple Developer identifiers](https://developer.apple.com/account/resources/identifiers/list), keep the current identifier. Create an explicit **App ID → App** with description LearnScope Beta and the Beta bundle ID above. Enable **Push Notifications**.
2. In [App Store Connect](https://appstoreconnect.apple.com/apps), choose **+ → New App**. Select iOS, the new Beta bundle ID, English, an available name such as LearnScope Beta and a unique SKU such as LEARNSCOPE-BETA-IOS-001. The installed label comes from the build.
3. In [Profiles](https://developer.apple.com/account/resources/profiles/list), create an **App Store Connect** profile for Beta with the existing Apple Distribution certificate. Save the new file separately. Leave the original distribution profile and existing GitHub secrets intact.
4. In [GitHub Environments](https://github.com/russelldonders/LearnScope/settings/environments), open **ios-staging → Add environment secret**. Set **BETA_PROFILE_BASE64** from the new file. On iPhone use Shortcuts with **Select File → Base64 Encode → Line Breaks None → Copy to Clipboard**. Paste directly into GitHub. Clear the clipboard afterwards. Keep the existing staging public key, origin and Apple credentials.
5. In [staging Auth URL configuration](https://supabase.com/dashboard/project/ussqcmfxbbtncjvepuyn/auth/url-configuration), add the Beta redirect above. Keep other redirects, including the old staging scheme, during transition. Leave the site URL alone.
6. Approve a staging tag on a reviewed commit. Approve the ios-staging job. Once Apple finishes processing, add only your own internal tester to the new record, install Beta and verify the badge, staging banner, login and accounts. Keep both apps installed. Check that OAuth returns to the expected icon.

## 3. Prepare the live approval gate

In [GitHub Environments](https://github.com/russelldonders/LearnScope/settings/environments) create **ios-production**. Leave the web environment named Production alone. In Safari, request the desktop site if controls are missing.

- Under protection rules, require review by **russelldonders**. Leave **Prevent self-review** off for your individual account. Disable **Allow administrators to bypass configured protection rules**. Save.
- Under deployment branches and tags, select **Selected branches and tags**. Add only a **Tag** rule for `ios-live-internal-*`. Do not add a branch rule. Restrict creation of these tags to trusted maintainers using repository rulesets.
- An authenticated repository administrator can instead run `node mobile/staging.mjs github-live --apply` from this checkout. This creates a missing GitHub environment only. Verify with `node mobile/staging.mjs github-live --check`. Neither command contacts Supabase or Apple.

## 4. After explicit approval to configure live access

Only after the approval gate is verified, supply values in **ios-production**. GitHub does not display saved secret values again. Use the original files from your private signing backup. Never put them into chat or a public converter.

| Environment variables | Source |
| --- | --- |
| APPLE_TEAM_ID, ASC_KEY_ID, ASC_ISSUER_ID | Same Apple team and App Store Connect API identifiers as staging |
| PRODUCTION_PROJECT_REF | The 20-letter production Supabase project reference, without a URL |
| MOBILE_WEB_ORIGIN | Exact trusted HTTPS origin of the live LearnScope website, without a path or trailing slash. Confirm it points at the live API and accepts native requests without redirecting. |

| Environment secrets | Source |
| --- | --- |
| MOBILE_PUBLIC_KEY | Corresponding production Supabase **publishable** key or matching legacy anon JWT. Never use a privileged key. |
| PRODUCTION_PROFILE_BASE64 | Original app.learnscope.mobile App Store Connect profile, such as the one used for build 1.12.1 if still valid |
| DISTRIBUTION_P12_BASE64 | Base64 of the certificate and private key export matching the profile |
| DISTRIBUTION_P12_PASSWORD | Original export password as plain text in the secret field |
| ASC_PRIVATE_KEY_BASE64 | Base64 of the original App Store Connect API .p8 file |

Use the [signing guide](iphone-setup.md) for encoding, changing the environment and profile name to the live values in this table. Do not replace staging values. Opaque publishable keys cannot be matched to a project without connecting. Verify the key and reference together in the same project dashboard.

Add the live callback above in the live Supabase project's Auth redirect allowlist after approval. Keep all existing web redirects. In App Store Connect review all internal tester groups for **the original record**. Disable automatic distribution to other groups and restrict the initial live build to your own account. Existing internal groups can receive future builds automatically.

## 5. Approve a single release

Verify the exact commit at feature/mobile-app, the source of the app and the signing workflow. Authorise a fresh live internal tag only after the preceding steps. The workflow verifies the protected environment, compares the commit with the branch head, validates an unsigned simulator with dummy credentials, then pauses. Confirm **Review deployments → ios-production** only for this release. No public App Store submission occurs. Approve each future live update independently.

After Apple processing, answer any compliance prompts for that build, assign it to your own internal group and tap **Update** in TestFlight for LearnScope. Confirm there is no staging banner. Sign in with your website account and check a familiar record before making changes. Test offline and push experiments in Beta only. The initial live build has the offline queue and push test disabled. If something is wrong, stop using the live build and return to the separate Beta. Installing an old staging build over LearnScope will not undo live writes.
