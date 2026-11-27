#!/bin/sh
# Builds the signed, notarized Mac app (dmg and zip, Apple silicon) into dist/.
# Needs a "Developer ID Application" certificate for team 5NGS826ZP7 in the
# login keychain, and the notary profile "nidus-notary" (the same one
# apps/ios/scripts/make-dmg.sh uses). APPLE_KEYCHAIN_PROFILE overrides it.
# Publish the .zip (or .dmg) as the Mac app on Platform console → Apps; the
# Swift Mac app's updater and this app's own updater both install it.
set -eu
cd "$(dirname "$0")/.."
if ! security find-identity -v -p codesigning | grep -q "Developer ID Application: .*(5NGS826ZP7)"; then
  echo "No Developer ID Application certificate for team 5NGS826ZP7 in the keychain." >&2
  echo "Add one in Xcode → Settings → Accounts → Manage Certificates → + → Developer ID Application." >&2
  exit 1
fi
sh native/invoice-reader/build.sh
APPLE_KEYCHAIN_PROFILE=${APPLE_KEYCHAIN_PROFILE:-nidus-notary} npx electron-builder --mac --publish never
ls -lh dist/*.dmg dist/*.zip
