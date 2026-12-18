#!/usr/bin/env bash
# Called only if the macOS importer rejects the original certificate.
# Both the intermediate PEM file and the temporary PKCS12 stay encrypted.
set -euo pipefail
umask 077
input=$1
output=$2
ssl=${OPENSSL_BIN:-openssl}
if ! "$ssl" pkcs12 -in "$input" -passin env:CERT_PASSWORD -noout; then
  echo 'Cannot verify distribution.p12 with DISTRIBUTION_P12_PASSWORD. Check the export password and the uploaded file.' >&2
  exit 1
fi
"$ssl" pkcs12 -in "$input" -passin env:CERT_PASSWORD -passout env:IMPORT_PASSWORD -aes256 -out "$output.encrypted.pem"
"$ssl" pkcs12 -export -in "$output.encrypted.pem" -out "$output" -passin env:IMPORT_PASSWORD -passout env:IMPORT_PASSWORD \
    -keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1 -iter 10000
