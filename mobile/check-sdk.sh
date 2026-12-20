#!/bin/bash
set -euo pipefail
xcodebuild -version
sdk="$(xcrun --sdk iphoneos --show-sdk-version)"
echo "iPhoneOS SDK $sdk"
if ! [[ "$sdk" =~ ^([0-9]+)(\.[0-9]+)*$ ]] || (( BASH_REMATCH[1] < 27 )); then
  echo "::error::LearnScope requires iOS SDK 27 or later"
  exit 1
fi
