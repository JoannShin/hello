#!/bin/bash
# 내려받는 PICKUT.app을 만들어 mac/dist/PICKUT-mac.zip으로 묶는다 (Apple 칩 Mac용)
# 실행 도구(Node)와 필요한 파일만 넣는다. data 폴더와 개인 자료, 보기 자료(lib/seed.js)는 넣지 않는다.
#   서명: SIGN="Developer ID Application: 이름 (팀번호)" ./mac/build.sh   (없으면 이 Mac에서만 쓰는 임시 서명)
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(cat mac/VERSION); NODE=${NODE_BIN:-$(command -v node)}; SIGN=${SIGN:--}
OUT=mac/dist; APP=$OUT/PICKUT.app; RES=$APP/Contents/Resources
rm -rf "$OUT"; mkdir -p "$APP/Contents/MacOS" "$RES/app/lib/shared" "$RES/app/public" "$RES/app/analyzer"
TARGET=(-arch arm64 -mmacosx-version-min=13.5 -Os -fobjc-arc -Wall -Werror=unguarded-availability-new)
clang "${TARGET[@]}" -framework AppKit mac/main.m -o "$APP/Contents/MacOS/PICKUT"
clang "${TARGET[@]}" -framework Foundation -framework AppKit -framework AVFoundation -framework CoreMedia -framework CoreVideo \
  -framework CoreGraphics -framework ImageIO -framework Vision -framework SoundAnalysis analyzer/analyzer.m -o "$RES/app/analyzer/analyzer"
lipo "$NODE" -thin arm64 -output "$RES/node" 2>/dev/null || cp "$NODE" "$RES/node"
strip -x "$RES/node" 2>/dev/null; chmod 755 "$RES/node"
cp server.js service.json "$RES/app/"
cp lib/{cloud,folders,links,overlay,peek,share,sync}.js "$RES/app/lib/"; cp lib/shared/{boards,lexicon,link,links,search}.js lib/shared/package.json "$RES/app/lib/shared/"
cp public/{app,moments,scan,social,tour,ui}.js public/index.html public/style.css public/logo.svg "$RES/app/public/"
cp mac/NODE_LICENSE.txt "$RES/"
ICON=$OUT/PICKUT.iconset; mkdir "$ICON"
for s in 16 32 128 256 512; do
  sips -s format png -z $s $s public/logo.svg --out "$ICON/icon_${s}x${s}.png" >/dev/null
  sips -s format png -z $((s*2)) $((s*2)) public/logo.svg --out "$ICON/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICON" -o "$RES/PICKUT.icns"; rm -r "$ICON"
cat > "$APP/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>dev.workers.cogus-work.pickut</string>
<key>CFBundleName</key><string>PICKUT</string><key>CFBundleExecutable</key><string>PICKUT</string>
<key>CFBundleIconFile</key><string>PICKUT</string><key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$VERSION</string><key>CFBundleVersion</key><string>$VERSION</string>
<key>CFBundleDevelopmentRegion</key><string>ko</string><key>LSMinimumSystemVersion</key><string>13.5</string>
<key>NSDesktopFolderUsageDescription</key><string>고른 폴더의 영상을 찾아 정리하려고 해요. 원본은 바꾸지 않아요.</string>
<key>NSDocumentsFolderUsageDescription</key><string>고른 폴더의 영상을 찾아 정리하려고 해요. 원본은 바꾸지 않아요.</string>
<key>NSDownloadsFolderUsageDescription</key><string>고른 폴더의 영상을 찾아 정리하려고 해요. 원본은 바꾸지 않아요.</string>
<key>NSRemovableVolumesUsageDescription</key><string>고른 폴더의 영상을 찾아 정리하려고 해요. 원본은 바꾸지 않아요.</string>
<key>NSNetworkVolumesUsageDescription</key><string>고른 폴더의 영상을 찾아 정리하려고 해요. 원본은 바꾸지 않아요.</string>
<key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>PICKUT</string><key>CFBundleURLSchemes</key><array><string>pickut</string></array></dict></array>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
P
HARD=(); [ "$SIGN" = - ] || HARD=(--options runtime --timestamp)
sign() { codesign -f -s "$SIGN" ${HARD[@]+"${HARD[@]}"} "$@"; }
sign "$RES/app/analyzer/analyzer"
if [ "$SIGN" = - ]; then sign "$RES/node"; else sign --entitlements mac/node.entitlements "$RES/node"; fi
sign "$APP"; codesign --verify --deep --strict "$APP"
ditto -c -k --norsrc --keepParent "$APP" "$OUT/PICKUT-mac.zip"
echo "만들었어요: $OUT/PICKUT-mac.zip ($(($(stat -f %z "$OUT/PICKUT-mac.zip")/1000000))MB, $VERSION)"
