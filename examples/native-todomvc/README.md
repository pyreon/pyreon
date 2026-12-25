# TodoMVC

The classic todo app, written once in [`src/TodoApp.tsx`](./src/TodoApp.tsx) in about 170 lines. It runs on the web, iOS and Android and keeps the todos after a restart.

It is also the app with which we check release builds.

> **Experimental.** iOS and Android apps with Pyreon are experimental, and no app has been through a store yet. [Maturity by area](https://pyreon.dev/docs/multiplatform#maturity-by-area) says how far each part is.

## What is where

| Path | What it is |
| --- | --- |
| `src/` | the app, written once |
| `index.html`, `vite.config.ts`, `src/entry-client.tsx` | the web version |
| `ios/` | the iOS app around it: `project.yml` for Xcode, a few Swift files, the UI tests |
| `android/` | the Android app around it: a Gradle project with one activity, and its tests |
| `scripts/` | `build-ios.sh` and `build-android.sh` turn `src/` into Swift and Kotlin |

The Swift and Kotlin code made from `src/` is not in Git. Xcode and Gradle write it again on every build, so a change in `src/` is in the next build of each app.

## Run it

From the repository root, once:

```bash
bun install
```

### Web

```bash
cd examples/native-todomvc
bun run dev
```

### iOS

You need a Mac with Xcode 16 or newer and [XcodeGen](https://github.com/yonaskolb/XcodeGen) (`brew install xcodegen`).

```bash
cd examples/native-todomvc
bun run xcode
open ios/PyreonTodoMVC.xcodeproj
```

Pick a simulator in Xcode and press ⌘R.

### Android

You need JDK 17, the Android SDK and Gradle 9.6 or newer, and a running emulator or a connected phone.

```bash
cd examples/native-todomvc/android
gradle installDebug
adb shell am start -n com.pyreon.PyreonTodoMVC/com.pyreon.MainActivity
```

### Only the compiler

You can look at the generated code without Xcode or the Android SDK:

```bash
cd examples/native-todomvc
bun run check            # compiles for both, writes nothing
bun run build:ios        # writes ios/generated/
bun run build:android    # writes android/app/src/main/kotlin/com/pyreon/generated/
```

## Read it in this order

1. **[`src/TodoApp.tsx`](./src/TodoApp.tsx)**: the whole app. `useStorage` keeps the todos, and `Field`, `Button` and `Toggle` become the controls of each system.
2. **`TodoRow`** at the end of the file: one row of the list.
3. **[`ios/Sources/ContentView.swift`](./ios/Sources/ContentView.swift)** and **[`MainActivity.kt`](./android/app/src/main/kotlin/com/pyreon/MainActivity.kt)**: the code that the two native projects add.

## Tests

`bun run test:e2e:native-todomvc-web` from the repository root opens the web version in a real browser.

CI runs the tests below on a simulator and an emulator (`.github/workflows/native-device.yml`). To run them yourself:

```bash
# iOS, after the steps above
cd examples/native-todomvc/ios
xcodebuild test -project PyreonTodoMVC.xcodeproj -scheme PyreonTodoMVC -destination 'id=<simulator id>'

# Android
cd examples/native-todomvc/android
gradle connectedCheck
```

`xcrun simctl list devices` shows the ids of your simulators.

## Release builds

These scripts check the app as a user would get it.

From `ios/`:

| Command | What it does |
| --- | --- |
| `bash ../scripts/archive.sh` | builds an archive for real devices, without a signature. For TestFlight you sign it with your own Apple account |
| `bash ../scripts/release-crash-ios.sh` | lets a release build crash and checks that the report names the right source line |

From `android/`:

| Command | What it does |
| --- | --- |
| `bash ../scripts/ensure-release-keystore.sh` | makes a key on your computer, once, so that you can sign a release build |
| `gradle assembleRelease` | builds the small, signed release app |
| `bash ../scripts/release-smoke.sh` | installs that app and checks that it draws its first screen |
| `bash ../scripts/aab-smoke.sh` | builds the App Bundle that Google Play asks for, installs it and checks it |
| `gradle -PpyreonReleaseTests connectedCheck` | runs the tests above against a release build |
| `bash ../scripts/release-crash-android.sh` | lets the release build crash and checks that the report names the right source line |
