#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${ANDROID_BUILD_TOOLS:=$ANDROID_HOME/build-tools/35.0.0}"
: "${ANDROID_JAR:=$ANDROID_HOME/platforms/android-35/android.jar}"
: "${RECEIPT_KEYSTORE:?Supply the Android signing keystore path}"
: "${RECEIPT_SIGN_PASSWORD:?Supply the signing password in the environment}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/classes" "$tmp/assets" "$tmp/dex" dist/downloads
cp mobile/shared/intranet.js server/pionworld.json "$tmp/assets/"
if [ -n "${ECJ_JAR:-}" ]; then
  java -jar "$ECJ_JAR" -8 -proc:none -encoding UTF-8 -cp "$ANDROID_JAR" -d "$tmp/classes" mobile/android/src/kr/pionnet/receipts/*.java
else
  javac --release 8 -encoding UTF-8 -cp "$ANDROID_JAR" -d "$tmp/classes" mobile/android/src/kr/pionnet/receipts/*.java
fi
(cd "$tmp/classes" && zip -qr "$tmp/classes.jar" .)
"$ANDROID_BUILD_TOOLS/d8" --lib "$ANDROID_JAR" --min-api 28 --output "$tmp/dex" "$tmp/classes.jar"
"$ANDROID_BUILD_TOOLS/aapt2" link -o "$tmp/app.apk" --manifest mobile/android/AndroidManifest.xml -A "$tmp/assets" -I "$ANDROID_JAR"
(cd "$tmp/dex" && zip -q "$tmp/app.apk" classes.dex)
"$ANDROID_BUILD_TOOLS/zipalign" -f 4 "$tmp/app.apk" "$tmp/aligned.apk"
"$ANDROID_BUILD_TOOLS/apksigner" sign --ks "$RECEIPT_KEYSTORE" --ks-pass env:RECEIPT_SIGN_PASSWORD --out dist/downloads/receipts-android.apk "$tmp/aligned.apk"
"$ANDROID_BUILD_TOOLS/apksigner" verify --verbose dist/downloads/receipts-android.apk
