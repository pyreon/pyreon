# Device features

A counter, and below it one small section for each thing a phone can do: vibrate, share, find its location, pick a photo, send a notification, ask for a fingerprint, record sound, and more. All of it comes from one file, [`src/Counter.tsx`](./src/Counter.tsx).

Use it to look up how a single device feature is written. For a first look at an app for iOS and Android, start with [native-showcase](../native-showcase/), which is much smaller.

> **Experimental.** iOS and Android apps with Pyreon are experimental, and no app has been through a store yet. [Maturity by area](https://pyreon.dev/docs/multiplatform#maturity-by-area) says how far each part is.

## What is where

| Path | What it is |
| --- | --- |
| `src/` | the app, written once |
| `ios/` | the iOS app around it: `project.yml` for Xcode, a few Swift files, the UI tests |
| `android/` | the Android app around it: a Gradle project with one activity, and its tests |
| `scripts/` | `build-ios.sh` and `build-android.sh` turn `src/` into Swift and Kotlin |

The Swift and Kotlin code made from `src/` is not in Git. Xcode and Gradle write it again on every build, so a change in `src/` is in the next build of each app.

## Run it

From the repository root, once:

```bash
bun install
```

### iOS

You need a Mac with Xcode 16 or newer and [XcodeGen](https://github.com/yonaskolb/XcodeGen) (`brew install xcodegen`).

```bash
cd examples/native-counter
bun run xcode
open ios/PyreonCounter.xcodeproj
```

Pick a simulator in Xcode and press ⌘R.

### Android

You need JDK 17, the Android SDK and Gradle 9.6 or newer, and a running emulator or a connected phone.

```bash
cd examples/native-counter/android
gradle installDebug
adb shell am start -n com.pyreon.PyreonCounter/com.pyreon.MainActivity
```

### Only the compiler

You can look at the generated code without Xcode or the Android SDK:

```bash
cd examples/native-counter
bun run check            # compiles for both, writes nothing
bun run build:ios        # writes ios/generated/
bun run build:android    # writes android/app/src/main/kotlin/com/pyreon/generated/
```

## Read it in this order

1. **The imports of [`src/Counter.tsx`](./src/Counter.tsx)**: the list of hooks from `@pyreon/hooks` is the list of device features in this app.
2. **`Counter`** in the same file: search for the hook that you need, such as `useShare` or `useImagePicker`.
3. **`NativeFlowNode`** in the same file: a diagram from [`@pyreon/flow`](https://pyreon.dev/docs/flow) with its own nodes.
4. **`DeviceInfo`**: Swift and Kotlin code of your own that the shared code calls through `useNativeModule`. It is written by hand in [`DeviceInfo.swift`](./ios/Sources/DeviceInfo.swift) and [`DeviceInfo.kt`](./android/app/src/main/kotlin/com/pyreon/generated/DeviceInfo.kt).

## Tests

CI runs the tests below on a simulator and an emulator (`.github/workflows/native-device.yml`). To run them yourself:

```bash
# iOS, after the steps above
cd examples/native-counter/ios
xcodebuild test -project PyreonCounter.xcodeproj -scheme PyreonCounter -destination 'id=<simulator id>'

# Android
cd examples/native-counter/android
gradle connectedCheck
```

`xcrun simctl list devices` shows the ids of your simulators.

Two features need a prepared simulator or emulator, so they have their own scripts:

| Command | Run it from | What it does |
| --- | --- | --- |
| `bash scripts/geo-device-test.sh` | `examples/native-counter` | gives an iOS simulator a location, allows the app to read it, and checks that the app shows it |
| `bash ../scripts/biometric-device-test.sh` | `examples/native-counter/android` | sets a PIN and a fingerprint on an Android emulator, answers a real prompt with it, and removes both again |
