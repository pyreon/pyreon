---
'@pyreon/create-multiplatform': minor
---

A scaffolded app has one version source: `version.xcconfig` at the project root sets `MARKETING_VERSION` and `CURRENT_PROJECT_VERSION`. The iOS target takes it as its base configuration and `Info.plist` reads the two settings (`CFBundleShortVersionString`, `CFBundleVersion`); the Android module reads the same keys for `versionName` and `versionCode`, and fails the build by name when the file or a key is missing or the build number is not a valid `versionCode`. A release bump is one edit, and the retained crash symbols are filed under the same numbers on both platforms. The scaffold also declares `androidx.work:work-runtime`, which the `useBackgroundTasks()` runtime needs.
