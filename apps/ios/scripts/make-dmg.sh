#!/bin/zsh
# Packages the exported Mac app into a branded, signed and notarized DMG.
#
#   apps/ios/scripts/make-dmg.sh "/path/to/Nidus for IT.app" [output-folder]
#
# Export the app first: Xcode → NidusMac scheme → Product → Archive → Distribute App → Direct Distribution.
# Optional environment:
#   NIDUS_SIGN_ID       Developer ID identity, e.g. "Developer ID Application: Your Name (5NGS826ZP7)".
#                       Unset: the DMG is not signed (fine for a local look at the layout).
#   NIDUS_NOTARY_PROFILE  notarytool keychain profile (xcrun notarytool store-credentials <name>).
#                       Unset: the DMG is not notarized or stapled.
# Background: scripts/dmg/background.tiff, made by render-dmg-background.swift. The icon positions
# below must match the arrow drawn there.
set -euo pipefail

APP=${1:?Pass the path to "Nidus for IT.app"}
OUT=${2:-$PWD}
HERE=${0:A:h}
NAME="Nidus for IT"
VERSION=$(/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" "$APP/Contents/Info.plist")
DMG="$OUT/Nidus-for-IT-$VERSION.dmg"

command -v create-dmg >/dev/null || { echo "Install create-dmg first: brew install create-dmg" >&2; exit 1; }

STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
ditto "$APP" "$STAGE/$NAME.app"
rm -f "$DMG"

VOLICON=()
[[ -f "$APP/Contents/Resources/AppIcon.icns" ]] && VOLICON=(--volicon "$APP/Contents/Resources/AppIcon.icns")

create-dmg \
  --volname "$NAME" \
  "${VOLICON[@]}" \
  --background "$HERE/dmg/background.tiff" \
  --window-pos 200 120 \
  --window-size 660 400 \
  --icon-size 128 \
  --text-size 13 \
  --icon "$NAME.app" 170 190 \
  --hide-extension "$NAME.app" \
  --app-drop-link 490 190 \
  --no-internet-enable \
  "$DMG" "$STAGE"

if [[ -n "${NIDUS_SIGN_ID:-}" ]]; then
  codesign --force --sign "$NIDUS_SIGN_ID" --timestamp "$DMG"
  if [[ -n "${NIDUS_NOTARY_PROFILE:-}" ]]; then
    xcrun notarytool submit "$DMG" --keychain-profile "$NIDUS_NOTARY_PROFILE" --wait
    xcrun stapler staple "$DMG"
  fi
fi

echo "Made $DMG"
