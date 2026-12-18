#!/usr/bin/env bash
# Run only in a disposable, approved GitHub macOS job.
set -euo pipefail
umask 077
[[ "${GITHUB_ACTIONS:-}" == true && "$(uname)" == Darwin ]]
export LEARNSCOPE_SIGNING=true
node mobile/verify-ios.mjs
for name in TEAM_ID CERTIFICATE CERT_PASSWORD PROFILE ASC_KEY_ID ASC_ISSUER ASC_KEY; do
  [[ -n "${!name:-}" ]] || { echo "Missing signing input $name"; exit 1; }
done
work=$(mktemp -d "$RUNNER_TEMP/sign.XXXXXX")
keychain="$work/build.keychain-db"
password=$(openssl rand -hex 32)
security create-keychain -p "$password" "$keychain"
trap 'security delete-keychain "$keychain"' EXIT
security set-keychain-settings -lut 3600 "$keychain"
security unlock-keychain -p "$password" "$keychain"
security list-keychains -d user -s "$keychain"
printf %s "$CERTIFICATE" | base64 -D > "$work/dist.p12"
unset CERTIFICATE
if ! security import "$work/dist.p12" -k "$keychain" -P "$CERT_PASSWORD" -T /usr/bin/codesign; then
  echo 'Checking original PKCS12 with OpenSSL before retrying Keychain import.'
  OPENSSL_BIN="$(brew --prefix openssl@3)/bin/openssl"
  IMPORT_PASSWORD=$("$OPENSSL_BIN" rand -hex 32)
  export OPENSSL_BIN IMPORT_PASSWORD
  bash mobile/prepare-p12.sh "$work/dist.p12" "$work/import.p12"
  security import "$work/import.p12" -k "$keychain" -P "$IMPORT_PASSWORD" -T /usr/bin/codesign
  unset IMPORT_PASSWORD
fi
unset CERT_PASSWORD
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
printf %s "$PROFILE" | base64 -D > "$work/stage.mobileprovision"
security cms -D -i "$work/stage.mobileprovision" > "$work/profile.plist"
if [[ "$(/usr/libexec/PlistBuddy -c "Print :Entitlements:aps-environment" "$work/profile.plist" 2>/dev/null)" != production ]]; then
  echo "Refresh STAGING_PROFILE_BASE64 with a distribution profile supporting Push Notifications." >&2
  exit 1
fi
uuid=$(/usr/libexec/PlistBuddy -c 'Print :UUID' "$work/profile.plist")
identifier=$(/usr/libexec/PlistBuddy -c 'Print :Entitlements:application-identifier' "$work/profile.plist")
[[ "$identifier" == "$TEAM_ID.app.learnscope.mobile" ]]
profiles="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
mkdir -p "$profiles"
cp "$work/stage.mobileprovision" "$profiles/$uuid.mobileprovision"
mkdir -p "$HOME/.appstoreconnect/private_keys"
printf %s "$ASC_KEY" | base64 -D > "$HOME/.appstoreconnect/private_keys/AuthKey_$ASC_KEY_ID.p8"
unset PROFILE ASC_KEY
# A re-run also needs a fresh number. Apple allows three numeric components.
number="$((1 + GITHUB_RUN_NUMBER / 100)).$((GITHUB_RUN_NUMBER % 100)).$GITHUB_RUN_ATTEMPT"
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$work/App.xcarchive" \
  CURRENT_PROJECT_VERSION="$number" DEVELOPMENT_TEAM="$TEAM_ID" \
  CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY='Apple Distribution' \
  PROVISIONING_PROFILE_SPECIFIER="$uuid" archive
node mobile/verify-ios.mjs "$work/App.xcarchive/Products/Applications/App.app"
cat > "$work/export.plist" <<PLIST
<plist version="1.0"><dict>
<key>method</key><string>app-store-connect</string>
<key>destination</key><string>upload</string>
<key>testFlightInternalTestingOnly</key><true/>
<key>manageAppVersionAndBuildNumber</key><false/>
<key>signingStyle</key><string>manual</string>
<key>teamID</key><string>$TEAM_ID</string>
<key>provisioningProfiles</key><dict><key>app.learnscope.mobile</key><string>$uuid</string></dict>
</dict></plist>
PLIST
xcodebuild -exportArchive -archivePath "$work/App.xcarchive" -exportPath "$work/export" \
  -exportOptionsPlist "$work/export.plist" -allowProvisioningUpdates \
  -authenticationKeyPath "$HOME/.appstoreconnect/private_keys/AuthKey_$ASC_KEY_ID.p8" \
  -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER"
