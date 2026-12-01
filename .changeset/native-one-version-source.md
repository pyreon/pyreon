---
'@pyreon/create-multiplatform': minor
---

A scaffolded app has one version source: `version.xcconfig` at the project root sets `MARKETING_VERSION` and `CURRENT_PROJECT_VERSION`. The iOS target takes it as its base configuration and `Info.plist` reads the two settings (`CFBundleShortVersionString`, `CFBundleVersion`); the Android module reads the same keys for `versionName` and `versionCode`, and fails the build by name when the file or a key is missing or the build number is not a valid `versionCode`. A release bump is one edit, and the retained crash symbols are filed under the same numbers on both platforms. The scaffold's Android module also reads the `pyreon-native.dependencies` and `pyreon-native-rules.pro` files `pyreon-native wire` now writes (artifacts and R8 rules of the opt-in capabilities the app uses), and its `.gitignore` now ignores those two and `pyreon-native.srcdirs`, which held one machine's absolute paths and was committable.

Upgrade for an existing app: optional for versions (copy `version.xcconfig` and the two wirings from a new app to get one version source); required only when the app adopts `useBackgroundTasks` (see the `@pyreon/hooks` changeset).
