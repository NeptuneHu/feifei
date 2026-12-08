#!/bin/zsh
set -eu
TASK_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP_NAME="肥肥财经"
BUNDLE_ID="local.feifei.finance.pet"
APPEARANCE_SCHEME="feifei-finance"
BUILD_FLAGS=()
if [[ "${1:-}" == "--local" ]]; then
  APP_NAME="肥肥财经-本地测试"
  BUNDLE_ID="local.feifei.finance.pet.dev"
  APPEARANCE_SCHEME="feifei-finance-test"
  BUILD_FLAGS=(-D FEIFEI_LOCAL_BUILD)
fi
APP="$TASK_ROOT/dist/$APP_NAME.app"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/web/assets/pig" "$APP/Contents/Resources/web/data" /private/tmp/feifei-swift-cache
/usr/bin/swiftc "$TASK_ROOT/native/PigPet.swift" "$TASK_ROOT/native/PetDatabase.swift" "${BUILD_FLAGS[@]}" -module-cache-path /private/tmp/feifei-swift-cache -framework Cocoa -framework WebKit -framework ServiceManagement -lsqlite3 -O -o "$APP/Contents/MacOS/Feifei"
cp "$TASK_ROOT/index.html" "$TASK_ROOT/app.html" "$TASK_ROOT/landing.css" "$TASK_ROOT/landing.js" "$TASK_ROOT/styles.css" "$TASK_ROOT/v2.css" "$TASK_ROOT/motion.css" "$TASK_ROOT/motion.js" "$TASK_ROOT/market-data.js" "$TASK_ROOT/chat.js" "$TASK_ROOT/learning-data.js" "$TASK_ROOT/learning-core.js" "$TASK_ROOT/learning.js" "$TASK_ROOT/learning.css" "$TASK_ROOT/auth.js" "$TASK_ROOT/auth.css" "$TASK_ROOT/forum.js" "$TASK_ROOT/forum.css" "$TASK_ROOT/graph-core.js" "$TASK_ROOT/graph.js" "$TASK_ROOT/graph.css" "$TASK_ROOT/app.js" "$APP/Contents/Resources/web/"
if [[ -f "$TASK_ROOT/data/brief.js" ]]; then
  cp "$TASK_ROOT/data/brief.js" "$TASK_ROOT/data/brief.json" "$TASK_ROOT/data/archive.js" "$TASK_ROOT/data/archive.json" "$APP/Contents/Resources/web/data/"
fi
if [[ -f "$TASK_ROOT/data/sectors.js" ]]; then
  cp "$TASK_ROOT/data/sectors.js" "$TASK_ROOT/data/sectors.json" "$APP/Contents/Resources/web/data/"
fi
cp "$TASK_ROOT/data/trade-dates.json" "$APP/Contents/Resources/web/data/"
cp "$TASK_ROOT"/assets/pig/*.png "$APP/Contents/Resources/web/assets/pig/"
if [[ -d "$TASK_ROOT/assets/AppIcon.iconset" ]]; then
  if ! /usr/bin/iconutil -c icns "$TASK_ROOT/assets/AppIcon.iconset" -o "$APP/Contents/Resources/AppIcon.icns"; then
    # Use the preserved icon from the original working release when the
    # local icon conversion service is unavailable; artwork is unchanged.
    cp "$TASK_ROOT/assets/AppIcon.icns" "$APP/Contents/Resources/AppIcon.icns"
  fi
fi
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleExecutable</key><string>Feifei</string><key>CFBundleIconFile</key><string>AppIcon</string><key>CFBundleIdentifier</key><string>$BUNDLE_ID</string><key>CFBundleName</key><string>$APP_NAME</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleShortVersionString</key><string>2.0.0</string><key>CFBundleVersion</key><string>5</string><key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>$BUNDLE_ID.wardrobe</string><key>CFBundleURLSchemes</key><array><string>$APPEARANCE_SCHEME</string></array></dict></array><key>LSUIElement</key><true/><key>NSHighResolutionCapable</key><true/><key>LSMinimumSystemVersion</key><string>12.0</string><key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict></dict></plist>
PLIST
/usr/bin/codesign --force --sign - "$APP"
/usr/bin/ditto -c -k --sequesterRsrc --keepParent "$APP" "$TASK_ROOT/dist/$APP_NAME-macOS.zip"
echo "Ready: $APP"
