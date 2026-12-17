# LearnScope on your iPhone

Use one Apple record for the internal TestFlight beta and eventual public release. The first beta uses staging only. You need your active Apple Developer membership, an iPhone, a trusted Windows or Linux computer for signing setup, and repository administrator access. GitHub supplies the Mac. Do not send passwords, tokens, private files or their Base64 values through chat, email or online converters.

## 1. Register the permanent identity

1. Sign in to [Apple Developer](https://developer.apple.com/account/). Select the correct membership, review outstanding agreements and record the **Team ID** under Membership details.
2. Open [Identifiers](https://developer.apple.com/account/resources/identifiers/list). If the exact identifier already exists under your team, reuse it. Otherwise select **+ → App IDs → App → Continue**. Set Description to **LearnScope**, choose **Explicit**, and enter **app.learnscope.mobile**. Leave optional capabilities at defaults. Continue and register. If unavailable, stop before creating a record and report the conflict.
3. Open [App Store Connect → Apps](https://appstoreconnect.apple.com/apps). Choose **+ → New App**. Select iOS, name **LearnScope**, primary language **English (UK)** if appropriate, Bundle ID **app.learnscope.mobile**, SKU **LEARNSCOPE-IOS-001** and Full Access for your individual account. Create the app. An available alternative display name is fine if needed. Keep the identifier unchanged. Skip creation if you already have this record. If you created an earlier staging-only record, leave it alone. Do not upload to that record or delete it.
4. In [Users and Access](https://appstoreconnect.apple.com/access/users) choose **Integrations → App Store Connect API**. As Account Holder, request API access if prompted. Approval may take time. Under **Team Keys**, create a dedicated key named **LearnScope TestFlight** with the **Developer** role for binary upload. This workflow uses a team key with an issuer ID. Team keys can apply across the account. Record **Key ID** and **Issuer ID**. Download the .p8 once and keep an encrypted backup. Never share your Apple password or verification codes.

## 2. Make an Apple Distribution signing certificate

If you already have an unexpired Apple Distribution certificate exported with its matching private key as a password-protected .p12, reuse that file as distribution.p12 and skip to section 3. A .cer alone is insufficient. Do not revoke other certificates to make room.

On Windows install [Git for Windows](https://git-scm.com/download/win) and [GitHub CLI](https://cli.github.com/), then open **Git Bash**. On Linux use Bash with OpenSSL and GitHub CLI installed. Use your own computer outside any repository or shared/synchronised folder. Run each block only after the previous step succeeds. If the folder already exists, inspect it and use a new empty folder to avoid overwriting keys.

```bash
openssl version
gh --version
umask 077
mkdir "$HOME/LearnScope-signing" && cd "$HOME/LearnScope-signing"
pwd
openssl genpkey -algorithm RSA -aes-256-cbc -pkeyopt rsa_keygen_bits:2048 -out distribution.key
openssl req -new -sha256 -key distribution.key -out distribution.csr
```

Choose a strong private-key passphrase and save it in a password manager. Re-enter it for the request. Use your own country code, account holder name for Common Name and Apple Developer email. Leave optional organisation fields and the challenge password blank if appropriate. Keep this terminal open.

In [Apple Certificates](https://developer.apple.com/account/resources/certificates/list) select **+ → Apple Distribution → Continue**. Upload **distribution.csr only**. Download the certificate into the folder printed by pwd and name it **distribution.cer**. Check that the OS did not append another extension.

```bash
openssl x509 -inform DER -in distribution.cer -out distribution.pem
openssl x509 -in distribution.pem -noout -subject -enddate
openssl pkcs12 -export -inkey distribution.key -in distribution.pem -out distribution.p12
```

Check the certificate subject and expiry. Supply the private-key passphrase and then set a strong, non-empty **export password**. Save that second password for GitHub. If macOS later reports a PKCS12 import error, first verify the export password and certificate match before replacing anything.

## 3. Make the distribution profile

Open [Profiles](https://developer.apple.com/account/resources/profiles/list). Select **+ → Distribution → App Store Connect** (sometimes labelled App Store). Select **app.learnscope.mobile** and the same Apple Distribution certificate. Name the profile **LearnScope App Store**, generate and download it. No device UDID is needed. Save it as **LearnScope.mobileprovision** in the signing folder. Move the downloaded API key into the same private folder as **AuthKey.p8**. Renaming the local copy is fine. Do not modify its contents.

## 4. Connect staging and store credentials

Open [GitHub → LearnScope → Settings → Environments](https://github.com/russelldonders/LearnScope/settings/environments) and select **ios-staging**. Keep reviewer approval, disabled administrator bypass and only the feature/mobile-app branch and mobile-testflight-* tags. As the sole reviewer, leave prevent self-review off if you will initiate the deployment yourself. Protect the tag pattern against untrusted creation. Review the commit before approving any run.

Under **Environment variables**, add these four plain values. Do not include quotation marks.

| Name | Value |
| --- | --- |
| APPLE_TEAM_ID | Team ID from Apple Developer |
| ASC_KEY_ID | Key ID from the team API key |
| ASC_ISSUER_ID | Issuer ID from the same team |
| MOBILE_WEB_ORIGIN | Trusted, stable HTTPS origin of the staging Vercel app, with no path or trailing slash |

For the origin, use the staging branch domain from Vercel's project deployments. Its hostname must include staging as a separate segment between dots or hyphens. Confirm that the Vercel deployment uses project **ussqcmfxbbtncjvepuyn** and that the phone can reach its API without Vercel login or a redirect. The app sends authenticated requests here. Do not use a production URL, a bypass token or an arbitrary preview. If the trusted host fails validation, pause and report the hostname only.

Under **Environment secrets**, add two values directly in GitHub.

| Name | Value |
| --- | --- |
| MOBILE_PUBLIC_KEY | Staging Supabase publishable key or matching legacy anon key. Find it in [staging API keys](https://supabase.com/dashboard/project/ussqcmfxbbtncjvepuyn/settings/api-keys). Never use a secret or service-role key. |
| DISTRIBUTION_P12_PASSWORD | The .p12 export password from section 2 |

In [staging Auth URL Configuration](https://supabase.com/dashboard/project/ussqcmfxbbtncjvepuyn/auth/url-configuration), keep the exact redirect below, including both asterisks. Leave the Site URL and existing web redirects unchanged. The callback intentionally differs from the Apple bundle identifier.

```text
app.learnscope.staging://auth/callback/**
```

Add the remaining three environment secrets from the signing folder. Sign in through the official GitHub CLI browser flow. Verify that the intended account and repository are selected. If these secret names already exist, check with the owner before replacing them.

```bash
cd "$HOME/LearnScope-signing"
gh auth login --hostname github.com --web
gh auth status
repo=russelldonders/LearnScope
gh secret list --repo "$repo" --env ios-staging
ls -l distribution.p12 LearnScope.mobileprovision AuthKey.p8
```

Confirm all three files exist and are nonempty. The following commands encode the files locally and send them directly to the protected GitHub environment. Stop on any error. No private value should appear in the terminal.

```bash
set -o pipefail
put_signing_file() {
  local encoded
  encoded=$(openssl base64 -A -in "$1") || return 1
  [ -n "$encoded" ] || return 1
  printf '%s' "$encoded" | gh secret set "$2" --repo "$repo" --env ios-staging
}
put_signing_file distribution.p12 DISTRIBUTION_P12_BASE64
put_signing_file LearnScope.mobileprovision STAGING_PROFILE_BASE64
put_signing_file AuthKey.p8 ASC_PRIVATE_KEY_BASE64
gh secret list --repo "$repo" --env ios-staging
gh variable list --repo "$repo" --env ios-staging --json name
```

You should see **five secret names and four variable names**. STAGING_PROFILE_BASE64 is the workflow setting for the beta. Its contents must be the permanent **app.learnscope.mobile** profile. Securely back up the signing folder and passphrases separately. Keep it out of source control.

## 5. Approve a single internal upload

Tell Codex the setup is complete. If ready, explicitly approve one internal TestFlight upload from the reviewed feature commit. No public submission is involved. The developer can push a unique mobile-testflight-* tag on that exact commit. A normal feature push performs unsigned validation only.

Open [Actions](https://github.com/russelldonders/LearnScope/actions) and select **LearnScope iPhone staging** for that tag. Wait for validation. Choose **Review deployments → ios-staging**, verify the commit and approve. If validation fails, share only the run link and non-sensitive error. Never post credentials or unredacted logs. The signed job targets internal testing only.

## 6. Install on iPhone

1. Install [TestFlight](https://apps.apple.com/app/testflight/id899247664) from the App Store.
2. After Apple processes the upload, open **App Store Connect → Apps → LearnScope → TestFlight**. Answer any export compliance questions accurately. Add an internal testing group, select the build and add your own App Store Connect account as an internal tester.
3. Open the invitation on your iPhone, accept and tap **Install**. Look for the staging banner on the LearnScope sign-in screen. Use a pre-confirmed staging account and synthetic evidence. See [What to test](testflight.md). TestFlight builds expire after 90 days.

## Eventual public release

The beta and public build replace each other on one device. Sign out before switching builds. Separate WebView origins and project-specific Keychain names prevent ordinary cross-environment session reuse. They share the same app sandbox. Test both upgrade directions on a physical device.

Do not submit this staging binary for review. A later production build needs separate approval, verified production configuration, the production callback, a new build number and a distribution workflow permitting review. Reuse the same Apple record. Complete the privacy, review, account deletion, sign-in and licensing checks in the [mobile guide](mobile.md). An individual membership normally shows your legal name as seller.
