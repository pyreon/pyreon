# Money tracker

Sign in, add income and expenses, and see the balance and a pie chart. The app is written once, in [`src/FinanceApp.tsx`](./src/FinanceApp.tsx), and runs on iOS and Android.

It shows how the pieces of a small real app work together: a form with checks, a store that two screens share, computed values and several screens.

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
cd examples/native-finance
bun run build:ios
(cd ios && xcodegen generate)
open ios/PyreonFinance.xcodeproj
```

Pick a simulator in Xcode and press ⌘R.

### Android

You need JDK 17, the Android SDK and Gradle 9.6 or newer, and a running emulator or a connected phone.

```bash
cd examples/native-finance/android
gradle installDebug
adb shell am start -n com.pyreon.PyreonFinance/com.pyreon.MainActivity
```

### Only the compiler

You can look at the generated code without Xcode or the Android SDK:

```bash
cd examples/native-finance
bun run check            # compiles for both, writes nothing
bun run build:ios        # writes ios/generated/
bun run build:android    # writes android/app/src/main/kotlin/com/pyreon/generated/
```

## Read it in this order

1. **`useFinance`** in [`src/FinanceApp.tsx`](./src/FinanceApp.tsx): the store with the entries.
2. **`LoginPage`**: a form with [`useForm`](https://pyreon.dev/docs/form) and the sign-in state with `useAuth`.
3. **`DashboardPage`**: the list, the balance as a computed value, the chart and the form for a new entry.
4. **`FinanceApp`**: the router with all screens.

## Tests

CI runs the tests below on a simulator and an emulator (`.github/workflows/native-device.yml`). To run them yourself:

```bash
# iOS, after the steps above
cd examples/native-finance/ios
xcodebuild test -project PyreonFinance.xcodeproj -scheme PyreonFinance -destination 'id=<simulator id>'

# Android
cd examples/native-finance/android
gradle connectedCheck
```

`xcrun simctl list devices` shows the ids of your simulators.
