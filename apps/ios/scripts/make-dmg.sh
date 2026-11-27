#!/bin/zsh
# Makes the branded, signed and notarized "Nidus for IT" DMG.
#
#   pnpm mac:dmg                  newest NidusMac archive from Xcode → export → DMG on the Desktop
#   pnpm mac:dmg --archive        archive the NidusMac scheme first (Release), then the same
#   pnpm mac:dmg "/path/to/Nidus for IT.app" [output-folder]   package an app you exported yourself
#
# Options: --archive, --out <folder> (default ~/Desktop), --no-notarize, --no-open.
# Everything else is found on its own:
#   Signing    the app: Xcode's Developer ID export (cloud signing works). The DMG: the "Developer ID
#              Application" identity in your keychain if there is one (NIDUS_SIGN_ID overrides).
#   Notarizing keychain profile "nidus-notary" (NIDUS_NOTARY_PROFILE overrides). Create it once with
#              xcrun notarytool store-credentials nidus-notary --apple-id YOUR_APPLE_ID_EMAIL --team-id 5NGS826ZP7
#   Exporting  xcodebuild -exportArchive with Developer ID (Direct Distribution), team 5NGS826ZP7.
# Needs create-dmg (brew install create-dmg).
# Background: scripts/dmg/background.tiff, made by render-dmg-background.swift. The icon positions
# below must match the arrow drawn there.
set -euo pipefail

HERE=${0:A:h}
IOS=${HERE:h}
NAME="Nidus for IT"
TEAM=5NGS826ZP7
ARCHIVES=~/Library/Developer/Xcode/Archives

APP="" OUT=~/Desktop DO_ARCHIVE=0 NOTARIZE=1 OPEN=1
POSITIONAL=()
while (( $# )); do
  case $1 in
    --archive) DO_ARCHIVE=1 ;;
    --out) OUT=${2:?--out needs a folder}; shift ;;
    --no-notarize) NOTARIZE=0 ;;
    --no-open) OPEN=0 ;;
    -h|--help) sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) echo "Unknown option $1 (see --help)" >&2; exit 1 ;;
    *) POSITIONAL+=("$1") ;;
  esac
  shift
done
(( ${#POSITIONAL} >= 1 )) && APP=${POSITIONAL[1]}
(( ${#POSITIONAL} >= 2 )) && OUT=${POSITIONAL[2]}

step() { print -P "%F{cyan}==>%f $*"; }
warn() { print -P "%F{yellow}!%f $*" >&2; }
die()  { print -P "%F{red}✗%f $*" >&2; exit 1; }

command -v create-dmg >/dev/null || die "Install create-dmg first: brew install create-dmg"
mkdir -p "$OUT"
OUT=${OUT:A}

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

# 1. The app: given, or exported from an archive.
if [[ -z $APP ]]; then
  if (( DO_ARCHIVE )); then
    ARCHIVE="$WORK/NidusMac.xcarchive"
    step "Archiving NidusMac (Release)…"
    xcodebuild -project "$IOS/Nidus.xcodeproj" -scheme NidusMac -configuration Release \
      -destination 'generic/platform=macOS' -archivePath "$ARCHIVE" -allowProvisioningUpdates \
      -quiet archive || die "Archive failed (see the xcodebuild output above)."
  else
    ARCHIVE=$(ls -td "$ARCHIVES"/*/NidusMac*.xcarchive(N) 2>/dev/null | head -1)
    [[ -n $ARCHIVE ]] || die "No NidusMac archive in Xcode. Archive in Xcode first, or run with --archive."
    step "Using archive ${ARCHIVE:t}"
  fi

  cat > "$WORK/ExportOptions.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>developer-id</string>
  <key>teamID</key><string>$TEAM</string>
  <key>signingStyle</key><string>automatic</string>
</dict></plist>
PLIST
  step "Exporting with Developer ID…"
  xcodebuild -exportArchive -archivePath "$ARCHIVE" -exportPath "$WORK/export" \
    -exportOptionsPlist "$WORK/ExportOptions.plist" -allowProvisioningUpdates -quiet \
    || die "Export failed. It needs a Developer ID certificate for team $TEAM (Xcode → Settings → Accounts → Manage Certificates → + Developer ID Application)."
  APP="$WORK/export/$NAME.app"
fi
[[ -d $APP ]] || die "Not an app: $APP"
APP=${APP:A}

VERSION=$(/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" "$APP/Contents/Info.plist")
BUILD=$(/usr/libexec/PlistBuddy -c "Print CFBundleVersion" "$APP/Contents/Info.plist")
DMG="$OUT/Nidus-for-IT-$VERSION.dmg"

# 2. Signing identity and notary profile.
SIGN_ID=${NIDUS_SIGN_ID:-$(security find-identity -v -p codesigning \
  | sed -n "s/.*\"\(Developer ID Application: .*($TEAM)\)\".*/\1/p" | head -1)}
NOTARY=${NIDUS_NOTARY_PROFILE:-nidus-notary}
if (( NOTARIZE )) && ! xcrun notarytool history --keychain-profile "$NOTARY" >/dev/null 2>&1; then
  warn "No notary profile \"$NOTARY\"; the DMG will not be notarized. Create it once with:"
  warn "  xcrun notarytool store-credentials $NOTARY --apple-id YOUR_APPLE_ID_EMAIL --team-id $TEAM"
  NOTARIZE=0
fi

# 3. The DMG.
step "Making $NAME $VERSION ($BUILD)…"
mkdir "$WORK/stage"
ditto "$APP" "$WORK/stage/$NAME.app"
rm -f "$DMG"

VOLICON=()
[[ -f "$APP/Contents/Resources/AppIcon.icns" ]] && VOLICON=(--volicon "$APP/Contents/Resources/AppIcon.icns")

# create-dmg works in $WORK (so a failed try leaves nothing in $OUT) and is retried: Finder's
# layout AppleScript fails now and then ("Can't set statusbar visible…", -10006).
make_dmg() {
  rm -f "$WORK"/*.dmg(N)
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
    "$WORK/${DMG:t}" "$WORK/stage" >"$WORK/create-dmg.log" 2>&1
}
for try in 1 2 3; do
  make_dmg && break
  (( try == 3 )) && { cat "$WORK/create-dmg.log" >&2; die "create-dmg failed 3 times."; }
  warn "create-dmg failed (Finder hiccup?); trying again ($((try + 1))/3)…"
  sleep 3
done
mv "$WORK/${DMG:t}" "$DMG"

if [[ -n $SIGN_ID ]]; then
  step "Signing the DMG with $SIGN_ID"
  codesign --force --sign "$SIGN_ID" --timestamp "$DMG"
else
  warn "No Developer ID Application certificate in the keychain, so the DMG itself is unsigned (the app inside is signed by the export)."
fi
if (( NOTARIZE )); then
  step "Notarizing (a few minutes)…"
  xcrun notarytool submit "$DMG" --keychain-profile "$NOTARY" --wait
  xcrun stapler staple "$DMG"
fi

print -P "%F{green}✓%f Made $DMG"
print "  Publish it in the platform console (Get apps → Mac) as version $VERSION."
(( OPEN )) && open -R "$DMG"
exit 0
