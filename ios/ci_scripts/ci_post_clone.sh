#!/bin/sh
# Xcode Cloud: Haven.xcodeproj isn't in git (XcodeGen makes it from project.yml), so make it here
# before Xcode Cloud looks for the project. Runs after every clone in Apple's cloud.
set -e
cd "$CI_PRIMARY_REPOSITORY_PATH/ios"

# Each cloud build gets its own build number. +100 keeps it above the builds uploaded from the Mac.
if [ -n "$CI_BUILD_NUMBER" ]; then
  sed -i '' "s/CURRENT_PROJECT_VERSION: \"[0-9]*\"/CURRENT_PROJECT_VERSION: \"$((CI_BUILD_NUMBER + 100))\"/" project.yml
fi

brew install xcodegen
xcodegen generate

# Xcode Cloud won't resolve Swift packages itself: it needs Package.resolved inside the generated project.
# Copy the pinned file in, then let xcodebuild refresh it (keeps the pinned WebRTC version).
SPM_DIR="Haven.xcodeproj/project.xcworkspace/xcshareddata/swiftpm"
mkdir -p "$SPM_DIR"
cp Package.resolved "$SPM_DIR/Package.resolved"
xcodebuild -resolvePackageDependencies -project Haven.xcodeproj -scheme Haven || echo "warning: package resolve failed, using the pinned Package.resolved"
