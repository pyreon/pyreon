# Tasks, and a tour of the packages

A task list with a sign-in form, a store and a detail screen. Around it is one screen for many of the Pyreon packages that work on iOS and Android: queries, streams, tables, charts, diagrams, translations, sync and more. It is written once and runs on the web, iOS and Android.

Use it to look up how one package behaves on a phone.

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
cd examples/native-tasks
bun run dev
```

### iOS

You need a Mac with Xcode 16 or newer and [XcodeGen](https://github.com/yonaskolb/XcodeGen) (`brew install xcodegen`).

```bash
cd examples/native-tasks
bun run build:ios
(cd ios && xcodegen generate)
open ios/PyreonTasks.xcodeproj
```

Pick a simulator in Xcode and press ⌘R.

### Android

You need JDK 17, the Android SDK and Gradle 9.6 or newer, and a running emulator or a connected phone.

```bash
cd examples/native-tasks/android
gradle installDebug
adb shell am start -n com.pyreon.PyreonTasks/com.pyreon.MainActivity
```

### Only the compiler

You can look at the generated code without Xcode or the Android SDK:

```bash
cd examples/native-tasks
bun run check            # compiles for both, writes nothing
bun run build:ios        # writes ios/generated/
bun run build:android    # writes android/app/src/main/kotlin/com/pyreon/generated/
```

## Read it in this order

1. **`useApp`** in [`src/TasksApp.tsx`](./src/TasksApp.tsx): the store with the tasks, shared by all screens.
2. **`LoginPage`, `TasksPage` and `TaskDetailPage`**: the app itself. A form with checks, a list, and a screen with a parameter in its address.
3. **`TasksApp`** at the end of the file: the list of all screens. Find the package that you look for here, for example `StreamsScreen`, `CrudScreen` or `IntlScreen`.
4. **[`src/SyncScreen.tsx`](./src/SyncScreen.tsx)**: devices that change the same value.
5. **[`src/CrashScreen.tsx`](./src/CrashScreen.tsx)**: what `useCrashReporter` collects.

## Tests

`bun run test:e2e:native-tasks-web` from the repository root opens the web version in a real browser.

CI runs the tests below on a simulator and an emulator (`.github/workflows/native-device.yml`). To run them yourself, start the two small servers that the app loads its data from, from the repository root:

```bash
python3 -m http.server 8787 --bind 127.0.0.1 --directory examples/native-tasks/fixtures &
bun examples/native-tasks/scripts/stream-server.ts
```

An Android emulator reaches them after these three commands:

```bash
adb reverse tcp:8787 tcp:8787
adb reverse tcp:8791 tcp:8791
adb reverse tcp:8792 tcp:8792
```

Then, in a second terminal:

```bash
# iOS, after the steps above
cd examples/native-tasks/ios
xcodebuild test -project PyreonTasks.xcodeproj -scheme PyreonTasks -destination 'id=<simulator id>'

# Android
cd examples/native-tasks/android
gradle connectedCheck
```

`xcrun simctl list devices` shows the ids of your simulators.
