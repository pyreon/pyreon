# Screens and navigation

Many small screens in one app: links and parameters, tabs, nested screens, data that loads before a screen opens, gestures, maps, payments, push messages and more. It is written once and runs on the web, iOS and Android.

Use it to look up one thing: each screen shows one feature.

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
cd examples/native-router-demo
bun run dev
```

### iOS

You need a Mac with Xcode 16 or newer and [XcodeGen](https://github.com/yonaskolb/XcodeGen) (`brew install xcodegen`).

```bash
cd examples/native-router-demo
bun run xcode
open ios/PyreonRouterDemo.xcodeproj
```

Pick a simulator in Xcode and press ⌘R.

### Android

You need JDK 17, the Android SDK and Gradle 9.6 or newer, and a running emulator or a connected phone.

```bash
cd examples/native-router-demo/android
gradle installDebug
adb shell am start -n com.pyreon.PyreonRouterDemo/com.pyreon.MainActivity
```

### Only the compiler

You can look at the generated code without Xcode or the Android SDK:

```bash
cd examples/native-router-demo
bun run check            # compiles for both, writes nothing
bun run build:ios        # writes ios/generated/
bun run build:android    # writes android/app/src/main/kotlin/com/pyreon/generated/
```

## Read it in this order

1. **`RouterApp`**, near the end of [`src/RouterApp.tsx`](./src/RouterApp.tsx): the list of all screens with their addresses. Find what you look for here and jump to the component.
2. **`HomePage`, `AboutPage` and `UserPage`** in the same file: links, going to a screen from code, and an address with a parameter.
3. **`MailShell`**: a screen with screens inside it.
4. **The tab functions at the end of the file**: a tab bar in which each tab remembers where you were.
5. **The other files in [`src/`](./src/)**, such as [`GesturesPage.tsx`](./src/GesturesPage.tsx) and [`OfflinePage.tsx`](./src/OfflinePage.tsx): one feature each.

## Tests

`bun run test:e2e:native-router-demo-web` from the repository root opens the web version in a real browser.

CI runs the tests below on a simulator and an emulator (`.github/workflows/native-device.yml`). To run them yourself, start the small server that the WebSocket screen talks to, from the repository root:

```bash
bun examples/native-router-demo/scripts/ws-echo-server.ts
```

For Android, let the emulator reach it with `adb reverse tcp:8790 tcp:8790`. Then, in a second terminal:

```bash
# iOS, after the steps above
cd examples/native-router-demo/ios
xcodebuild test -project PyreonRouterDemo.xcodeproj -scheme PyreonRouterDemo -destination 'id=<simulator id>'

# Android
cd examples/native-router-demo/android
gradle connectedCheck
```

`xcrun simctl list devices` shows the ids of your simulators.

Two tests need help from outside the app, so they have their own scripts:

| Command | Run it from | What it does |
| --- | --- | --- |
| `bash scripts/push-device-test.sh` | `examples/native-router-demo` | sends a push message to an iOS simulator and checks that the app gets it |
| `bash ../scripts/process-death-android.sh` | `examples/native-router-demo/android` | ends the app on Android and checks that its saved data is still there |
