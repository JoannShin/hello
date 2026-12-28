#!/bin/bash
set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

APP_NAME="ReferenceCard"
APP_PATH="${SCRIPT_DIR}/${APP_NAME}.app"
CONTENTS_DIR="${APP_PATH}/Contents"
RESOURCES_DIR="${CONTENTS_DIR}/Resources"
MACOS_DIR="${CONTENTS_DIR}/MacOS"
INFO_PLIST="${CONTENTS_DIR}/Info.plist"
DIST_DIR="${SCRIPT_DIR}/dist"
DMG_PATH="${DIST_DIR}/${APP_NAME}.dmg"
STAGING_DIR="${SCRIPT_DIR}/.dmg-staging"

cleanup() {
  rm -rf "$STAGING_DIR"
}
trap cleanup EXIT

step() {
  echo ""
  echo "== $1 =="
}

fail() {
  echo ""
  echo "실패: $1" >&2
  exit 1
}

ok() {
  echo "성공: $1"
}

step "1/4 컴파일 (clang)"
mkdir -p "$MACOS_DIR" || fail "1/4: ${MACOS_DIR} 디렉터리를 만들지 못했습니다."
if ! clang -fobjc-arc -framework Cocoa -framework WebKit "${SCRIPT_DIR}/main.m" -o "${MACOS_DIR}/ReferenceCard"; then
  fail "1/4: clang 컴파일 실패 (main.m)"
fi
ok "1/4: 컴파일 성공 (${MACOS_DIR}/ReferenceCard)"

step "2/4 앱 구성 (Resources/Info.plist)"
mkdir -p "$RESOURCES_DIR" || fail "2/4: ${RESOURCES_DIR} 디렉터리를 만들지 못했습니다."
cp "${SCRIPT_DIR}/app.html" "${RESOURCES_DIR}/app.html" || fail "2/4: app.html 복사 실패"
cat > "$INFO_PLIST" <<'PLIST' || fail "2/4: Info.plist 작성 실패"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleExecutable</key>
	<string>ReferenceCard</string>
	<key>CFBundleIdentifier</key>
	<string>com.example.referencecard</string>
	<key>CFBundleName</key>
	<string>레퍼런스 카드</string>
	<key>CFBundleDisplayName</key>
	<string>레퍼런스 카드</string>
	<key>CFBundlePackageType</key>
	<string>APPL</string>
	<key>CFBundleShortVersionString</key>
	<string>1.0</string>
	<key>CFBundleVersion</key>
	<string>1</string>
	<key>LSMinimumSystemVersion</key>
	<string>11.0</string>
	<key>NSHighResolutionCapable</key>
	<true/>
	<key>NSPrincipalClass</key>
	<string>NSApplication</string>
</dict>
</plist>
PLIST
ok "2/4: 앱 구성 성공 (${RESOURCES_DIR}/app.html, ${INFO_PLIST})"

step "3/4 코드 서명 (codesign ad-hoc)"
if ! codesign --force --sign - "$APP_PATH"; then
  fail "3/4: codesign --force --sign - 실패"
fi
if ! codesign --verify --deep --strict "$APP_PATH" >/dev/null 2>&1; then
  fail "3/4: codesign --verify --strict 실패"
fi
ok "3/4: 코드 서명 성공 (ad-hoc, --verify 통과)"

step "4/4 디스크 이미지 생성 (hdiutil UDZO)"
mkdir -p "$DIST_DIR" || fail "4/4: ${DIST_DIR} 디렉터리를 만들지 못했습니다."
rm -rf "$STAGING_DIR" || fail "4/4: 스테이징 디렉터리 정리 실패"
mkdir -p "$STAGING_DIR" || fail "4/4: 스테이징 디렉터리 생성 실패"
cp -R "$APP_PATH" "${STAGING_DIR}/${APP_NAME}.app" || fail "4/4: ReferenceCard.app 복사 실패"
ln -s /Applications "${STAGING_DIR}/응용 프로그램" || fail "4/4: '응용 프로그램' 심볼릭 링크 생성 실패"
if ! hdiutil create -volname "레퍼런스 카드" -srcfolder "$STAGING_DIR" -ov -format UDZO "$DMG_PATH"; then
  fail "4/4: hdiutil create 실패"
fi
ok "4/4: 디스크 이미지 생성 성공 (${DMG_PATH})"

echo ""
echo "완료: ${APP_PATH}"
echo "완료: ${DMG_PATH}"