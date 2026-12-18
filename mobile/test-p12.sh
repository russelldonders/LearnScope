#!/usr/bin/env bash
# Offline rehearsal with an ephemeral self-signed identity only.
set -euo pipefail
umask 077
dir=$(mktemp -d)
ssl=${OPENSSL_BIN:-openssl}
export CERT_PASSWORD='synthetic export pass'
IMPORT_PASSWORD=$("$ssl" rand -hex 32)
export IMPORT_PASSWORD
"$ssl" req -x509 -newkey rsa:2048 -days 1 -subj '/CN=LearnScope fixture' \
  -passout env:CERT_PASSWORD -keyout "$dir/key.pem" -out "$dir/cert.pem" 2>/dev/null
"$ssl" pkcs12 -export -in "$dir/cert.pem" -inkey "$dir/key.pem" -passin env:CERT_PASSWORD \
  -passout env:CERT_PASSWORD -out "$dir/modern.p12"
if CERT_PASSWORD=incorrect bash mobile/prepare-p12.sh "$dir/modern.p12" "$dir/rejected.p12" 2>/dev/null; then
  echo 'Invalid password was accepted' >&2
  exit 1
fi
[[ ! -e "$dir/rejected.p12" ]]
bash mobile/prepare-p12.sh "$dir/modern.p12" "$dir/converted.p12"
"$ssl" pkcs12 -in "$dir/converted.p12" -passin env:IMPORT_PASSWORD -nokeys |
  "$ssl" x509 -out "$dir/result.pem"
cmp "$dir/cert.pem" "$dir/result.pem"
if [[ "$(uname)" == Darwin ]]; then
  keychain="$dir/fixture.keychain-db"
  security create-keychain -p "$IMPORT_PASSWORD" "$keychain"
  trap 'security delete-keychain "$keychain"' EXIT
  security unlock-keychain -p "$IMPORT_PASSWORD" "$keychain"
  security import "$dir/converted.p12" -k "$keychain" -P "$IMPORT_PASSWORD" -T /usr/bin/codesign
fi
echo 'PKCS12 conversion and password checks passed'
