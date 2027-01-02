---
title: Multi-Platform Pyreon
---

<ProductPitch id="native" />

<LiveDemo id="native" />

> **Status:** PMTC (Pyreon Multi-Target Compiler) is **Experimental overall**, and the reason is specific: the *shipping path* is not finished — background/push, payments, crash reporting and store release are each only Experimental, and no app has been through either store (that step needs store accounts), so you cannot yet take one source to both stores. A release-build crash is now symbolicated end to end in the device lanes on both platforms. Individual areas are further along than the overall label; each has its own tier, derived from the matrix in [Maturity by area](#maturity-by-area). **Beta areas:** Core UI & layout, Lists & keyed rendering, Navigation & routing, State, Forms & validation, Networking, Storage, Platform APIs, Gestures, Adaptive / tablet layout, Styling & design system. The single number for "how much is device-proven" is the gated weighted matrix at the bottom of this page (`check-multiplatform-matrix` fails CI when its headline disagrees with its table) — do not quote a score from memory or from an older revision of this page. The 22-primitive canonical vocabulary spans all three targets — every primitive has a real web DOM runtime AND emits SwiftUI + Jetpack Compose. **Be precise about what "validated" means**, because the layers differ sharply in strength:
> - **(1) Per-PR gate — SYNTAX + STUB TYPE-CHECK.** `swiftc -parse` (syntax, accepts unresolved types) runs on every emit; `kotlinc` type-resolves against Compose **stubs**; and `swiftc -typecheck` type-resolves against SwiftUI+PyreonRuntime **stubs** (`swift-stubs.ts`, the Swift sibling of `kotlin-stubs.ts`) — the stubs' generic constraints mirror the real SDK EXACTLY (`animation<V: Equatable>`, so a `[Todo]` value is correctly REJECTED) so this catches the type-corruption class that pure `-parse` waves through. **Scope:** the stub `-typecheck` now covers the 2 example apps + **all 37** compiler fixtures — canonical primitives, common modifiers, i18n/machine/permissions/link/webview, the rx fixtures, the router-hook surface (`PyreonRouter`/`useNavigate`/`useParams`/`matchPath`/`RouterProvider`), the `PyreonForm` binding surface, and every `@Observable` fixture including the two LARGE showcase apps (`showcase-finance`/`showcase-tasks`, closed by M-gate.1f with `PyreonAuth`/`PyreonDatabase`/`PyreonFetch` + `LazyVStack`/`Color`/`Font.custom`/`.foregroundColor`/`.task`/`navigationDestination` stubs, all mirrored from runtime-swift). It also compiles an example's **app-provided** `useNativeModule` classes alongside the emit — the framework cannot stub a class the app owns, and a synthesized stand-in would mask a mismatched method name. The gate keeps earning its keep by SURFACING real emitter bugs that were then FIXED so the emitted native code actually compiles: rx `.first`/`.last`/`.min`/`.average` now infer Optional/Double bindings; a null-returning component emits `EmptyView()` not `body { nil }`; a top-level object-shape `interface` is SYNTHESIZED into a struct/data-class; and — found while closing the showcase apps — `useDatabase`'s `get`/`delete`/`find` emitted Swift WITHOUT the argument labels the runtime declares (`delete(_ collection:id:)`), so those calls had never compiled. Argument labels are a TYPE-level concern, which is exactly why only a `-typecheck` gate could see it — see the silent-failure cliff below.
> - **(2) Real-toolchain BUILD of the gated example apps** — `xcodebuild` (full Swift compile) + `gradle assembleDebug` — via the `native-device` workflow (auto-runs on native-path PRs; **REQUIRED** — both build jobs are branch-protection required checks, promoted after the 14-green-nightly streak gate passed). This is the only place type-checking against the REAL SDK (not stubs) happens, and only for those apps.
> - **(3) Launch + interaction UI smokes** — XCUITest (iOS Simulator) + Compose-instrumented-test (Android Emulator). Strong for the **Tasks/Counter/Router** examples (login validation, store mutation, typed-params nav, content-asserted fetch, Suspense/ErrorBoundary all assert real behaviour); **launch-only for TodoMVC**; **build-only for the Today showcase** (`examples/native-showcase`: both hosts build in CI, its device tests do not run there yet).
>
> Layers 2–3 run **automatically on every PR that touches the native pipeline** (`packages/native/**` / `examples/native-*/**`, via the workflow's fail-closed `changes` job — the repo is public, so the macOS runner is free; the `native-device` label remains the manual opt-in for path-external changes) plus the nightly schedule. **Their conclusion is REQUIRED**: `iOS — xcodebuild (Simulator SDK)`, `Android — gradlew assembleDebug`, `Validate emitted Swift + Kotlin`, and `Validate emitted Swift (real-SDK typecheck, macOS)` are all in branch protection's required checks (promoted after the encoded `check-native-device-streak.ts` gate — 14 consecutive green nightlies — passed; the workflow shape is required-check-safe by construction: job-level skips, no trigger-level path filter, so a non-native PR satisfies the checks via skip). So a PR that touches the native pipeline cannot merge unless its emit **builds and runs its UI assertions on a real iOS Simulator and Android Emulator**. What stays weaker: only the gated example apps get that treatment — a capability no gated app exercises still ships on stub-typecheck strength alone.

## Maturity by area

Each area's tier is **derived from its row in the [production capability matrix](#production-capability-matrix-weighted-rung-labeled)** — the matrix stays the source of truth, and `scripts/check-multiplatform-matrix.ts` fails validate-fast and CI when a tier below (or a "Beta / Not-ready areas" summary on any docs page) disagrees with it. The rule, applied to the R4+ fraction:

- **Beta** — fraction ≥ 0.8: the area's behavior is asserted on a device on both platforms; the remaining gaps are named in its matrix row.
- **Experimental** — 0.4 ≤ fraction < 0.8: a real part is device-proven, a real part is not. Read the row before relying on it.
- **Not ready** — fraction < 0.4: mostly unproven on a device, or missing.

| Area | Tier |
| --- | --- |
| Core UI & layout (16 non-media primitives) | Beta |
| Lists & keyed rendering | Beta |
| Navigation & routing | Beta |
| State (signals/computed/stores) | Beta |
| Forms & validation | Beta |
| Networking (fetch/ws/http) | Beta |
| Storage (kv/secure/db) | Beta |
| Auth | Experimental |
| Platform APIs (haptics/share/link/notifs/camera/biometrics/files/deep links/lifecycle) | Beta |
| Animations & transitions | Experimental |
| Gestures | Beta |
| Adaptive / tablet layout | Beta |
| Media (image display/picker/AV) | Experimental |
| Accessibility | Experimental |
| i18n | Experimental |
| Styling & design system | Beta |
| Offline / sync | Experimental |
| Maps / geolocation | Experimental |
| Payments | Experimental |
| Background / push | Experimental |
| Release & distribution (archive/signing/store) | Experimental |
| Crash reporting & observability | Experimental |
| Charts (plot engine) | Experimental |

**Why the overall label is still Experimental.** A Beta area means that part of an app behaves on a device. It does not mean an app built from it can ship: the release path is not finished: Background / push and Payments are Experimental (background work runs through WorkManager on Android and in-process on iOS; payments reach StoreKit 2 on iOS and no store on Android), Crash reporting & observability is Experimental, and Release & distribution is Experimental with no store submission yet. No area is rated Not ready. The overall label drops from Experimental only when the four exit criteria in [Road to Stable](#road-to-stable-closed-scope) hold: a shipping path, readable crash stacks, a matrix headline of about 85% or more, and eight consecutive weeks with no silent miscompile.

## Road to Stable (closed scope)

This is the whole of what stands between native and leaving Experimental, written as a finite list. Every gap in every matrix row below 1.0 is in exactly one of three tables: **(A)** reachable without credentials or accounts, **(B)** blocked on something only the maintainer can provide, **(C)** out of native scope by architecture. Nothing outside these tables is native 1.0 work. `scripts/check-multiplatform-matrix.ts` enforces the closure in validate-fast and CI: each item must name an existing matrix row, its Points must equal the row weight × its gain, each row's fraction plus its items must add up to exactly 1.0, and the totals stated below must equal what the tables imply. When an item lands, the same PR raises the row's fraction and deletes the item, or the gate fails.

The gains are estimates of how much of a row an item would move. A row's fraction still moves only on device evidence, through the usual review call; an item that lands and earns less than its gain splits, and the remainder stays listed.

### Exit criteria

Native leaves Experimental when all four hold on `main`, each checkable by the named command or record:

1. **A shipping path.** Release & distribution, Crash reporting & observability and Background / push are each at least Experimental (fraction ≥ 0.4, checked by the tier table above), **and** one reference app built from one source has been accepted into TestFlight and the Play internal testing track (REL-B2, REL-B3). The store half needs the maintainer's accounts: it is the one criterion (A) alone cannot meet.
2. **Readable crash stacks.** A crash captured on an iOS Simulator and an Android emulator, from a release build, symbolicates back to source names with `pyreon-native symbolicate`, asserted by a device-lane test (CRA-5). **Met (#4904):** `examples/native-todomvc/scripts/release-crash-ios.sh` and `release-crash-android.sh` crash a release build on a Simulator and an emulator in the required device jobs, and fail unless the persisted report symbolicates to the source line that threw.
3. **Coverage.** The matrix headline reads **≈ 85% or more** (107.1 / 126). **Met:** the table sums to 107.20 / 126, which is 85.1%. The last 0.40 points came from MED-1 and MED-2 (audio playback status and image `fit` geometry asserted on both devices). The margin is 0.10 points, so any re-score downward reopens this criterion. BG-1, which criterion 1 needed, landed in #4904: the three rows criterion 1 names are all at least Experimental, so its open half is the store acceptance.
4. **No silent miscompile for eight consecutive weeks.** The clock starts on the day the last known leftover below is closed, and resets to zero when any of these happens:
   - an issue or PR labelled [`silent-miscompile`](https://github.com/pyreon/pyreon/labels/silent-miscompile) is opened (input that compiles on a native target and behaves differently from the web without a named warning);
   - `bun scripts/check-native-device-streak.ts --branch main --min-streak 56` exits non-zero: fewer than 56 consecutive green nightly `native-device` runs on `main`. The `native-device-streak-tracker` workflow runs it daily and records the streak in its job summary;
   - a push to `main` turns the native-compiler suite red. That suite holds the differential-harness corpora (the same TypeScript run as JavaScript, Swift and Kotlin, compared case by case), and the Swift and Kotlin lanes run with it.

   The record is the `silent-miscompile` label's history plus the tracker's summaries. A run that goes red for infrastructure and turns green on rerun does not reset the clock, but the rerun has to be noted on the run.

**Known leftovers to close before the clock starts.** Not met yet, so the clock has not started. The open leftovers are the open issues labelled [`silent-miscompile`](https://github.com/pyreon/pyreon/issues?q=is%3Aissue+is%3Aopen+label%3Asilent-miscompile). On 2026-12-20 these were #5150 and #5160 (in-place array methods, fixed by #5200 in review), #5232 (statement narrowing reads a snapshot of an optional, planned for 0.60) #4964 (an augmented colour token renders grey on native) and #5240 (an array or an optional value turned into text). The truthiness, `join`, `Boolean(c ? a : b)`, prop-default and no-JSX helper leftovers (#5191, #5199, #5207, #5208, #5152) are fixed in the same change as this paragraph.

The earlier list was closed before these were found. Its last item, a change handler passed by reference and called without its value (#4544), is fixed: a value-change handler passed by reference (`onChangeText={save}`, `onChange={props.onPick}`, `onChangeText={draft.set}`) now receives the value on both targets when the referenced function takes a parameter, and a zero-parameter callback keeps the no-argument call.

The other leftovers listed here before landed together in the 2026-11-17 native batch: the fix PRs #4533, #4534, #4538, #4549, #4550 and #4552 (#4547 merged on its own), the ISO-string `Date` field (#4567, fixed by #4597), and the iOS key-order and duplicate-key decodes (#4568, fixed by #4594).

### (A) Reachable without credentials

| (A) ID | Matrix row | Item | Gain | Points | Effort |
| --- | --- | --- | --- | --- | --- |
| LST-2 | Lists & keyed rendering | A programmatic scroll vocabulary (scroll-to-row: `ScrollViewReader` / `animateScrollToItem`) and an iOS deep jump to row 9999. None exists, so an app cannot jump to a row at all | +0.05 | 0.40 | M |
| NAV-3 | Navigation & routing | Param-using, block-body and async route loaders (`ctx.params` threading, `await` lowering), which warn and render without a loader today | +0.05 | 0.40 | L |
| FRM-2 | Forms & validation | `registerField` / `unregisterField` native vocabulary, lowered and device-asserted | +0.05 | 0.30 | M |
| FRM-3 | Forms & validation | `focusOnError` and async-debounced validation lowered and asserted. `useWatch`, `useFormState` and `resetField` landed in the 2026-11-30 batch | +0.05 | 0.30 | M |
| NET-2 | Networking (fetch/ws/http) | `wss://` and `https://` against a local self-signed server (`simctl keychain add-root-cert`, an Android debug network-security-config) | +0.05 | 0.40 | M |
| AUT-2 | Auth | The full OIDC code flow with PKCE against a local mock identity provider (discovery, authorize, token, JWKS, refresh, sign-out) on both platforms. The runtime accepts loopback http, so this needs no real provider | +0.30 | 1.50 | L |
| API-2 | Platform APIs (haptics/share/link/notifs/camera/biometrics/files/deep links/lifecycle) | Biometric success path: a real Android `BiometricPrompt` (landed in #4600, accepted and rejected on an emulator) and an enrolled match on the iOS Simulator | +0.05 | 0.50 | M |
| API-3 | Platform APIs (haptics/share/link/notifs/camera/biometrics/files/deep links/lifecycle) | Picking a real photo and a real file (a seeded Simulator photo; UiAutomator over the Android system picker), plus the file save/export vocabulary (M3.8b) | +0.03 | 0.30 | M |
| API-4 | Platform APIs (haptics/share/link/notifs/camera/biometrics/files/deep links/lifecycle) | `useCamera` and `useClipboard` used in an example and device-asserted. `useCamera` is in the emit table but no app compiles it | +0.02 | 0.20 | S |
| ANI-2 | Animations & transitions | Keyframe curves: vocabulary, both emits, and a device assertion. The spring curve landed in the 2026-11-30 batch | +0.05 | 0.30 | M |
| ANI-3 | Animations & transitions | Shared-element and layout/reorder animations (`matchedGeometryEffect`, `animateItem`) | +0.15 | 0.90 | L |
| ANI-4 | Animations & transitions | An iOS screenshot-diff instrument that reads fade timing, which the accessibility tree cannot show | +0.05 | 0.30 | M |
| MED-3 | Media (image display/picker/AV) | Image `onLoad` / `onError` vocabulary, lowered and asserted | +0.10 | 0.40 | M |
| MED-4 | Media (image display/picker/AV) | Rendered video frames asserted from a full-screen capture (`XCUIScreen`, `UiAutomation.takeScreenshot`), which composites the surface layer | +0.10 | 0.40 | M |
| MED-5 | Media (image display/picker/AV) | Signal-driven play, pause and seek on `<Video>` / `<Audio>` (today autoplay, loop, muted, controls and a status callback) | +0.10 | 0.40 | M |
| A11Y-2 | Accessibility | An iOS announcement recorder seam (mirroring Android's) and assertive politeness on both platforms | +0.10 | 0.30 | M |
| A11Y-3 | Accessibility | Focus request and focus order vocabulary, lowered and asserted | +0.15 | 0.45 | L |
| A11Y-4 | Accessibility | The `image` role on both platforms, and text scaling (Dynamic Type, Android font scale) asserted | +0.10 | 0.30 | S |
| I18N-3 | i18n | `<Trans>` on native | +0.10 | 0.30 | M |
| I18N-4 | i18n | Async message namespaces on native | +0.05 | 0.15 | M |
| I18N-5 | i18n | Right-to-left layout direction, and a device assertion of the device locale. `preferredLocales()` / `matchLocale()` lower and compile on both targets (#4966); no gated app asserts them on a device yet | +0.15 | 0.45 | M |
| OFF-2 | Offline / sync | A replay-on-reconnect queue | +0.10 | 0.30 | M |
| OFF-4 | Offline / sync | `syncedText`, `syncedList` and `syncedStore` lowered to native | +0.15 | 0.45 | L |
| MAP-1 | Maps / geolocation | `useMap` used in an example: move the camera, add and select a marker, assert the rendered state | +0.10 | 0.30 | S |
| MAP-3 | Maps / geolocation | A map view on Android with MapLibre or osmdroid over a local style (no key needed) | +0.20 | 0.60 | L |
| CRA-4 | Crash reporting & observability | Android `hadCrash` rehydration after a real process restart | +0.05 | 0.15 | S |
| CRA-6 | Crash reporting & observability | iOS signal crashes. Swift runtime traps (force unwrap, out-of-range index, `fatalError`) are signals, which `NSSetUncaughtExceptionHandler` never sees, so this is most real Swift crashes | +0.15 | 0.45 | L |
| CRA-7 | Crash reporting & observability | Hang and ANR detection, and background-execution telemetry in the report | +0.10 | 0.30 | M |
| CHT-1 | Charts (plot engine) | `<ChordChart>` and `<SingleAxisChart>` in an example and device-asserted | +0.05 | 0.25 | S |
| CHT-2 | Charts (plot engine) | Heatmap `visualMap` drag and candlestick zoom asserted | +0.05 | 0.25 | S |
| CHT-3 | Charts (plot engine) | `facet`, `link`, press-driven `crosshair` and `accessibleTable` lowered to native. They warn by name today, but none needs a pointer | +0.10 | 0.50 | L |

**(A) total:** +12.50 points.

### (B) The maintainer's actions

Each item needs something only the maintainer can provide. Once it is provided, the engineering is (A)-sized.

| (B) ID | Matrix row | Maintainer action — exactly what is needed | Gain | Points |
| --- | --- | --- | --- | --- |
| AUT-B1 | Auth | Interop against one real hosted identity provider: a tenant (Auth0, Okta, Entra or Google) with an OAuth client that registers the app's redirect URI, and a test user, stored as CI secrets | +0.10 | 0.50 |
| PAY-B1 | Payments | Google Play Billing: a Play Console developer account, an app record with an AAB on the internal track, in-app products, and a license-tester Google account on an emulator image with the Play Store | +0.40 | 0.80 |
| PAY-B2 | Payments | App Store sandbox purchases against real products: Apple Developer Program membership, the Paid Applications agreement, an App Store Connect app record with in-app purchases, and a sandbox tester | +0.20 | 0.40 |
| BG-B1 | Background / push | iOS background tasks on hardware: a physical iPhone provisioned to the maintainer's team. `BGTaskScheduler` never runs tasks on the Simulator, and `_simulateLaunchForTaskWithIdentifier` needs a debugger attached to a device | +0.15 | 0.45 |
| BG-B2 | Background / push | The APNs transport and device token: Apple Developer Program membership, an APNs auth key (.p8) with its key ID and team ID, the push entitlement in a provisioning profile, and a physical iPhone | +0.20 | 0.60 |
| BG-B3 | Background / push | The FCM transport and token: a Firebase project, its `google-services.json`, and FCM v1 service-account credentials | +0.20 | 0.60 |
| REL-B1 | Release & distribution (archive/signing/store) | A signed iOS export run on hardware: Apple Developer Program membership, a distribution certificate, a provisioning profile and a physical iPhone | +0.15 | 0.75 |
| REL-B2 | Release & distribution (archive/signing/store) | TestFlight: an App Store Connect app record and an App Store Connect API key (issuer ID, key ID, .p8) | +0.10 | 0.50 |
| REL-B3 | Release & distribution (archive/signing/store) | The Play internal testing track: a Play Console developer account, an app record enrolled in Play App Signing with an upload key, and a service-account key for the Publishing API | +0.15 | 0.75 |

**(B) total:** +5.35 points.

**Projected after (A):** 119.70 / 126 ≈ 95%

**Projected after (A) + (B):** 125.05 / 126 ≈ 99%

Before (B), every row reaches 1.0 except Auth (0.9), Accessibility (0.95), Styling (0.95), Charts (0.9), Payments (0.4), Background / push (0.45) and Release & distribution (0.6). After (B), only the three rows with a (C) remainder stay below 1.0.

### (C) Out of native scope by architecture

| (C) ID | Matrix row | Remainder | Share | Points | Proposal |
| --- | --- | --- | --- | --- | --- |
| A11Y-C1 | Accessibility | iOS `.isHeader` and `.accessibilityHidden` are emitted (emit-locked), but XCUITest exposes neither as a queryable property, so no device test can observe them. They are native capabilities whose instrument does not exist, so they stay in the denominator | 0.05 | 0.15 | stays scored |
| STY-C1 | Styling & design system | `hover` and `focus` pseudo-states, CSS `keyframes`, Overlay / Portal, and four-bucket pixel breakpoint arrays. They are bound to the DOM, CSSOM or a pointer model; native uses the size class, sheets and dialogs | 0.05 | 0.30 | leaves the row |
| CHT-C1 | Charts (plot engine) | Keyboard navigation and hover events. They need a pointer or a hardware keyboard and have no touch meaning; press-driven equivalents are CHT-3 | 0.10 | 0.50 | leaves the row |

**(C) remainder:** 0.95 points.

"Leaves the row" is a proposal for the maintainer. If accepted, the row's definition drops that share and its fraction is re-based, which takes the two rows to 1.0 once their (A) items land. The projections above do not apply it.

### Not in the native 1.0 scope

These are deliberately excluded. None of them is scored or counted against the matrix:

- Everything in the "Web-only by structural design" list under [DX surfaces on native](#dx-surfaces-on-native-honest-scope).
- WebSocket auto-reconnect and backoff. The web `useWebSocket` has neither, so native matches it. Stream reconnect (SSE, NDJSON) is in scope and proven.
- Yjs interoperability. The native sync engine is Pyreon's own engine, wire-compatible with the web `pyreonAdapter`.
- Haptic feel. A Simulator cannot observe it; building, running and tapping without a crash is the ceiling.
- Crash-vendor transports and SDKs (Crashlytics, Sentry and the like). The transport is app-wired through `setCrashTransport` by design.
- Android NDK crashes. Pyreon emits no native code; NDK crashes come from third-party libraries.
- Crash frames resolved to `.tsx` lines. They resolve to the generated Swift and Kotlin; there is no per-line source map.
- The Google Maps SDK. MapKit and MapLibre/osmdroid are the targets, and neither needs a key.
- Targets other than iOS and Android phones and tablets: macOS, watchOS, tvOS, Wear OS, desktop.

## The pitch

Write your app once. Run it on the web, iOS, and Android — each rendered with the platform's native primitives. (Web runs live today; iOS/Android are emitted as SwiftUI/Compose and build cleanly for the example apps — read "What runs on native" and the validation Status above for the honest scope, including which packages are web-only.)

```tsx
// Adapted from examples/native-todomvc/src/TodoApp.tsx — single source, three targets
import { signal } from '@pyreon/reactivity'
import { For } from '@pyreon/core'
import { useStorage } from '@pyreon/storage'
import { Stack, Inline, Text, Field, Button } from '@pyreon/primitives'

type Todo = { id: number; text: string; done: boolean }

export function TodoApp() {
  const todos = useStorage<Todo[]>('todos', [])
  const draft = signal('')

  const remove = (id: number) => todos.set(todos().filter((t) => t.id !== id))

  return (
    <Stack gap="md">
      <Field
        value={draft()}
        onChangeText={(text) => draft.set(text)}
        placeholder="What needs to be done?"
      />
      <For each={todos()} by={(t) => t.id}>
        {(t) => (
          <Inline gap="sm">
            <Text>{t.text}</Text>
            <Button onPress={() => remove(t.id)}>Remove</Button>
          </Inline>
        )}
      </For>
    </Stack>
  )
}
```

This single file compiles to:

- **Web** via `@pyreon/runtime-dom` — `<Stack>` becomes `<div style="display:flex;flex-direction:column">`, `<Field>` becomes `<input>`, etc.
- **iOS** via PMTC → SwiftUI — `<Stack>` becomes `VStack`, `<Field>` becomes `TextField("", text: $draft)`, etc.
- **Android** via PMTC → Jetpack Compose — `<Stack>` becomes `Column`, `<Field>` becomes `TextField(value, onValueChange)`, etc.

Same source. Three idiomatic outputs (web rendered live; iOS/Android emitted as SwiftUI/Compose — see the validation reality in the Status note above).

## What runs on native — and what's web-only (read this first)

**PMTC compiles your component *source* — the 22 canonical primitives, `signal`/`computed`/`effect`, and a fixed set of hooks — to SwiftUI/Compose. It does NOT transpile npm packages to native.** So a package runs on iOS/Android only if it is pure reactive logic **with a Swift/Kotlin runtime port** the compiler recognizes. Anything bound to the DOM, a `<canvas>`, the CSSOM, or a JS-only rendering vendor is **web-only by architecture** — no compiler setting changes that.

**The fixed hook set is not a ceiling on platform capability.** For anything the framework does not ship — Bluetooth, ARKit, a vendor SDK — [`useNativeModule`](#layer-4-platform-escape-hatches) lowers to a Swift/Kotlin class *you* provide, so adding a platform API is an app-level change rather than a framework PR.

**✅ Runs on web + iOS + Android today** (real runtime ports + compiler emit):

- `@pyreon/reactivity` (signal/computed/effect), `@pyreon/primitives` (the 22 canonical primitives)
- `@pyreon/store`, `@pyreon/machine`, `@pyreon/state-tree`, `@pyreon/i18n`, `@pyreon/permissions`, `@pyreon/rx` (the supported transforms lower to native collection operations; unsupported methods warn)
- the authoring patterns of the ui-system: `@pyreon/elements` (`Element` → `Stack`, `Text`, `List` → a keyed `Stack` of its rows), `@pyreon/styler` (`styled(Prim)`), `@pyreon/rocketstyle` (chains over a primitive), `@pyreon/attrs`, `@pyreon/coolgrid` (`Container`/`Row`/`Col`) and `@pyreon/ui-core` (`<PyreonUI>`). Their CSS-in-JS runtime stays on the web; the compiler lowers the authored patterns, and web-only constructs (`Overlay`, `Portal`, `List` slots) warn per construct
- `@pyreon/form` (validated forms — **device-proven**), `@pyreon/storage` (platform-storage backend)
- `@pyreon/charts`: `<Chart>` and every chart family, as native canvases over the generated engine
- the native `@pyreon/router` port (`useNavigate`/`useParams`/`useLoaderData`, nested routes, `beforeEnter`)
- the **subset** of `@pyreon/hooks` with ports: `useFetch`, `useOnline`, `useAppState`, `useDocumentVisibility`, `useReducedMotion`, `useKeyboard`, `usePrevious`, `useUpdateEffect`, `useClipboard`, `useColorScheme`
  - **`useFetch` needs its response type on iOS**: `useFetch<Resp>(url)`. Without the generic the Swift emit decodes into `Any`, which cannot conform to `Decodable`, so the iOS build fails — Android compiles either way. The compiler now warns rather than letting you find out at build time. **A `number` field in that type decodes as an integer** on both targets (Swift `Int`, Kotlin `Long`), so a fractional JSON value such as `1.2` fails the whole decode: `error` is set and `data` stays empty. Declare fractional fields with the cross-target alias, `type Double = number` and `km: Double`; the compiler reads the name `Double` (and `Int`) as the native type. The compiler names every field still left at the integer default in every type a native JSON decode targets: a `useFetch` / `useQuery` response, a `useMutation<T>` reply, a `useInfiniteQuery<Page>` page, a `useStream<T>` event and a typed `JSON.parse`. When an endpoint declares `{ response: schema }`, the schema types those fields for a query and a mutation alike: `s.number()` becomes `Double`, `.int()` stays an integer. The same alias is what makes an integer literal in a `Double` position (`const ZERO: Double = 0`, `half(geo.latitude() ?? 0)`) emit as `0.0` rather than `0L`.
  - **`useParams()` must be destructured**: `const { id } = useParams()` lowers per key. Binding the whole object (`const p = useParams(); p.id`) reads a property off a native dictionary/map and compiles on neither target.

**❌ Web-only by design** (a hard DOM/canvas/vendor dependency the compiler has no path for — these will NOT be *native-rendered* as SwiftUI/Compose; PMTC can't compile CodeMirror/ProseMirror/etc. But several CAN be **hosted in a `<WebView>`** — see the bridge escape hatch right after this table):

| Package | Blocking dependency |
|---|---|
| `@pyreon/flow` — ONLY `FlowLayersContext`, `flowStyles` (the DOM renderer's layer context and CSS custom properties) plus arbitrary SVG path strings / browser CSS selectors in a custom renderer | `createFlow` / `useFlow`, the `FlowInstance` surface, the seven layouts AND the `<Flow>` host with its chrome, gestures and static custom renderers lower to `PyreonFlowState` + `PyreonFlowView` on both targets (see the tier table); the named DOM-bound members warn by name, and the unchanged DOM renderer is available through `@pyreon/flow/webview` |
| `@pyreon/code` | CodeMirror 6 (DOM editor) + a `<canvas>` minimap |
| `@pyreon/dnd` | `@atlaskit/pragmatic-drag-and-drop` (HTML5 drag events on `HTMLElement`) |
| `@pyreon/document` / `@pyreon/document-primitives` | pdfmake/docx/exceljs/pptxgenjs + `Blob`/`document` download |
| `@pyreon/query` | TanStack Query core + the `EventSource`-based `useSSE` hook — but `useQuery` lowers to `PyreonQuery` and **`useStream` over `@pyreon/http/stream` lowers to `PyreonStream`** (SSE + NDJSON); use **`useFetch`** for simple data |
| `@pyreon/table` — ONLY the TanStack-backed `useTable` render surface (`getRowModel` / `flexRender`) | `createTableState` (sort / filter / paginate / select) lowers to the native `PyreonTableState` engine; render its `rows()` with `<For>` |
| `@pyreon/virtual` | TanStack headless core bound to scroll containers |
| `@pyreon/hotkeys` | `window` keyboard listeners |
| `@pyreon/kinetic`, `@pyreon/unistyle`, `@pyreon/ui-components` | DOM transitions and the responsive CSS engine — use `<Transition>` / `<TransitionGroup>` from `@pyreon/primitives` for animation on native |

**🌉 Escape hatch — host a web-only component in a `<WebView>` (the bridge).** The "❌" packages can't be *native-rendered*, but a `<WebView>` embeds a real browser engine (WKWebView on iOS, Android WebView), so the web component runs *inside* it — flow's SVG host, CodeMirror, a document preview. The bridge is **bidirectional**:

- **Forward** — `data={metrics()}` is pushed into the page as `window.__pyreonData` (+ a `pyreondata` event) so the hosted component updates live, no reload.
- **Reverse** — the page calls `window.pyreonPostMessage(payload)` → your native `onMessage={(m) => …}` closure.

```tsx
// the showcase-analytics compiler fixture — a chart hosted natively, both directions:
<WebView html={CHART_HTML} data={metrics()} onMessage={(m) => selected.set(m)} />
```

This is the **right** answer for diagrams / code editors / doc previews (charts need no WebView: `@pyreon/charts` draws natively). Caveats: it's a hosted web view (web look-and-feel, not native widgets), pays WebView boot + bundle weight, and is best for self-contained *panes* — not your whole app. The bridge runtime (`PyreonWebView.swift`/`.kt`) is real + `swift build`-clean and the `showcase-analytics.tsx` compiler fixture (`packages/native/compiler/src/fixtures/`) demonstrates it, but a chart-in-WebView **device** test isn't in the nightly gate yet (the mechanism is proven; the on-device run isn't CI-gated). For your core app UI (nav/forms/lists/layout) use the native primitives; reach for the WebView only for the rich web-island pieces.

**📦 Shipping a local viz bundle — `<WebView src="…">` + the `web/` staging step.** Inline `html=` embeds a self-contained string; for a multi-file bundle (an `index.html` + its `chart.js`/`chart.css`), use `<WebView src="chart.html">` and drop the files in a `web/` directory at your project root. The scaffold's build scripts run `pyreon-native stage-web`, which copies that flat bundle into the exact app location each runtime resolves `src` against — iOS `WebContent/` (an XcodeGen `type: group` → the files flatten to the app bundle's resource root, found by `Bundle.main.url(forResource:)`) and Android `assets/` (served at `file:///android_asset/`). This keeps the whole bundle on-device (no remote fetch — the policy-safe path Apple 4.2 / Google's webview policy prefer) and lets `chart.html`'s relative `<script src="chart.js">` resolve. **v1 is flat-only** — a nested subdirectory is skipped with a build warning (the shipped Swift runtime resolves `src` by bare name with no `subdirectory:`; nested support is a runtime follow-up), and the on-device *render* rides the same nightly device rung as the rest of iOS — the staging **layout** itself is unit-locked, but "the WKWebView actually paints the staged file" is device-gated, not CI-proven.

**🟢 Native runtimes with a smaller surface than on the web:** `useUrlState` of `@pyreon/url-state` (read and `set`) over the native router's query, `@pyreon/toast` (`toast(…)`, `toast.dismiss(…)` and `<Toaster>`), and `@pyreon/sync`'s engine-neutral core (`syncedSignal`, and `connectPyreonSync` over a WebSocket channel). The Yjs engine and the IndexedDB transport stay web-only.

**🟢 Schema validation lowers via compile-time codegen (no runtime port needed):** `@pyreon/validate`'s `s.object({ … })` DSL and `@pyreon/validation`'s `zodSchema`/`valibotSchema`/`arktypeSchema` adapters compile a schema to a native `Codable` struct / `@Serializable` data class with a type-checking `parse`/`safeParse`. Both the top-level declaration form (`const X = s.object({ … })`, used by `@pyreon/form`), the STANDALONE inline form (`s.object({ n: s.number() }).parse(x).ok` — the shape feature code writes to validate data) and a call on a file-scope binding (`const Pet = s.object({ … })` then `Pet.parse(x)`) lower on iOS + Android, verified against real swiftc + kotlinc and the real iOS SDK with the runtime linked in. **Each library keeps its OWN web result shape natively:** `@pyreon/validate`'s `.parse(x)` and `.safeParse(x)` are one method on the web and both return `{ ok: true, value } | { ok: false, issues }` (an issue's `path` an array of keys) without throwing; a `@pyreon/validation` adapter's `.parse(x)` returns the same with a dot-string `path`, and the adapter has NO `.safeParse` (that call warns by name). The shared source reads `r.ok` / `r.value` / `r.issues` identically on all three targets. Two honest differences: a native parse stops at the FIRST failing field, so `issues` has at most one entry, and its message is the platform's own (`Field 'sku' violated constraint 'min length 1'`), not the web validator's text — branch on `ok` and read `path`, not the message. (Until 0.54 the native lowering returned zod's `{ success, data }` for `.safeParse` and THREW from `.parse`, neither of which either library does.) What still WARNS by name: `.parse` / `.safeParse` on an `s.discriminatedUnion` binding. The `safeParse` argument may be an object literal (lowered to a native dictionary) or a TYPED value — `Pet.safeParse(pet())` with `pet` holding a struct, or a struct nested in a literal — which the runtime's `pyreonSchemaInput` / `pyreonSchemaValue` convert through the value's own `Codable` / `@Serializable` encoding (run end-to-end on macOS in CI; a NESTED value whose type PMTC cannot infer is left as written). The error and result types every schema shares (`PyreonSchemaError`, `PyreonParseResult`) are declared once in the runtime, so any number of schema-bearing files compile together in one app target — checked by compiling several modules as one. Only a LITERAL `s.object({ … })` shape lowers; the runtime helper surface (custom `.refine()` predicates, the async validate path, `standardSchemaToValidator`) stays web.

### The supported-TypeScript-surface ceiling (and the silent-failure cliff)

PMTC compiles a **deliberately narrow, declarative subset** of TypeScript in component bodies: signal/computed/effect declarations, typed props, the canonical-primitive JSX, `<For>`/`<Show>` (a JSX `fallback` lowers to the `else` branch on both targets; a JSX-valued attribute no emitter reads warns by name), `if`/ternary control flow, array/string method calls, and two `type`-alias shapes (string-literal union → enum, object literal → struct/data class). Inside that lane it emits real, idiomatic SwiftUI/Compose.

**Outside that lane the failure mode is now almost always a NAMED warning — the silent-drop surface is nearly exhausted.** The `Map`/`Set` collection vocabulary, `Date.now()` and locale formatting (`Intl.DateTimeFormat` / `Intl.NumberFormat` / `toLocaleString`, a date being its epoch milliseconds natively) LOWER end-to-end, as do `new Date(…)`, `Date.parse`, `Date.UTC` and the date getters (see the Statements table), and generics in logic WARN by name; the one enumerated remaining silent shape is — until its in-flight fix lands — component-scope flat array destructure (see the Statements section for the current state); inline global router guards (`beforeEach: [(to) => to.path !== '/admin']`) now LOWER to a synthesized helper, and a guard that cannot (a read of `to.params`/`from`, a redirect result, an async guard) is a compile error, never a warning (see [Native routing](#native-routing)); everything else in this paragraph either lowers or warns. **Imperative control-flow *statements* at a component-body top level — `for` / `for…of` / `for…in` / `while` / `do…while` / `switch` / `try` / `throw`, and an *imperative* `if` (a mutating body) — now fail with a NAMED warning pointing at the escape hatch (move the logic into a helper function that takes parameters — loops, `switch` and `try`/`throw` DO lower there — compute the value with array methods `.map`/`.reduce`/`.filter`, or render conditionally/iteratively in JSX via `<Show>` / `<For>`), no longer a silent drop that left the render on stale values.** **An EARLY-RETURN conditional render — `if (cond) return <JSX>` (optionally `else return <JSX>`, and chained: `if (a) return <A>; if (b) return <B>; return <C>`) — now LOWERS: it folds to a ternary the emitter emits as a native result-builder conditional view — a SwiftUI `@ViewBuilder` **`if cond { A } else { B }`** (NOT the `? :` operator, which swiftc rejects between DIFFERENT view types: `sizeClass == "regular" ? HStack {…} : VStack {…}` fails "result values in '? :' expression have mismatching types `HStack<Text>` and `VStack<Text>`" — the adaptive **Stack↔Inline** case), Compose `if (cond) A else B`. Both a DIRECT view-branch ternary (`sizeClass() === 'regular' ? <Inline> : <Stack>` — the size-class-driven adaptive-layout idiom) and the folded early-return lower this way, verified to `swiftc -typecheck` + `kotlinc` (imperative control flow can't sit in a SwiftUI `var body` result builder — only a conditional VIEW can — so this is the one control-flow shape that lowers directly in a component body). A VALUE ternary (`cond ? "a" : "b"`) stays a `? :` expression. Pre-fix the `if` was dropped (rendered only the fallthrough branch), or — with an `else`-return and no fallthrough — the WHOLE component was skipped.** `instanceof`/`in` already warn. (Destructuring of locals is now lane-precise: **flat** `const {a} = obj` / `const [a, b] = xs` LOWER everywhere; at **component scope** nested patterns (`const {a:{b}} = o`), array holes (`const [, b] = xs`) and a trailing array rest (`const [a, ...r] = xs`, lowered as `.slice(1)`) LOWER too; an **object rest** (`const {a, ...r}`), a **default** (`const {a = 1}`), a nested pattern over a hook result, and any non-flat pattern inside a helper body fail with a NAMED warning pointing at the escape hatch, never a silent drop. `class`/`new` emit a named "unsupported" warning; `try`/`catch`/`finally` and `throw` LOWER in helper and handler bodies (see **Error handling** under the supported TypeScript surface). A **top-level pure-logic helper function** — `function dbl(x: number): number { return x * 2 }`, the L1 "shared pure logic" layer — is now **EMITTED** at file scope as a native `func` / `fun` (reusing the same function emitter store methods use), where before it was *silently misclassified as a component* and mis-emitted as a broken `struct dbl: View` (its value params dropped, the body referencing an unbound name → a cryptic `cannot find 'x' in scope`). A call `computed(() => dbl(21))` infers the helper's return type (a `helperReturns` registry threaded into the computeds pre-inference), so the Swift computed annotates `Int`, not `Any` (`String(dbl(21))` typechecks). The classifier is narrow — only a function that takes value parameters and returns no JSX (a function OF ITS INPUTS) is a helper, so a no-param `function C() { …; return out }` component-returning-a-value emits unchanged, and a component (return resolves to JSX — directly or through a `cond ? <A/> : <B/>` / `&&` root) is never misread. BOTH declaration forms are recognized: a `function dbl(){}` AND a top-level ARROW-CONST `const dbl = (x: number) => x * 2` (`tryHelperFnFromArrowConst` routes the arrow-const into the same `helperFns` path — before, it fell through to a mis-scoped `private let dbl = { x in … }` closure + `Any`, a silent uncompilable mis-emit); a JSX-returning arrow-const (a component), a no-param arrow-const, and a plain module const (`const APP = '1.0'`) fall through unchanged. A helper with NO return-type annotation (`function dbl(x: number) { return x * 2 }`) also emits — its return type is INFERRED from the body (`refineHelperReturns` seeds the params + walks for the first `return`, reusing the same `inferReturnType` util the emitters use for un-annotated function signatures), so the emit signature AND the call-site `helperReturns` registry both get the real type. A helper that returns NO value (`function notify(msg: string) { toast(msg) }`, early bare `return;` allowed) emits as a `func` / `fun` with no result type; it used to be read as a component with no return and dropped, leaving every call to it uncompilable. A PascalCase function with no return is still reported as a component missing its JSX. A helper with a FRACTIONAL body (`function scale(x: number) { return x * 1.5 }`, `x / 2`, `Math.sqrt(x)`) also emits: `emitSwiftFunction` seeds the helper's `Int` params into the coercion ctx (the same `_activeInferCtx.locals` the element-callback coercion uses) so `x * 1.5` → `Double(x) * 1.5`, and `refineHelperReturns` refines the `number` return `Int` → `Double` so the signature matches (Kotlin auto-promotes Int×Double, needing only the Double return). Division lowers to `Double(x) / Double(2)` (JS-fractional 4.5, not integer 4). ONE shape keeps a NAMED warning (deferred, never a broken emit): a GENERIC helper (`function first<T>(…)` — the native IR can't represent `<T>`); a body whose type still can't be inferred (an untyped param the return depends on) also warns + is dropped. The emit + call-site inference are proven on both real toolchains (`swiftc -typecheck` + `kotlinc`). A JSX **spread on a canonical primitive** — `<Stack {...cfg()}>` — now fails with a NAMED warning too (its layout props were *silently dropped* before: a runtime prop-bag can't apply to a static SwiftUI view / Compose composable, so pass props explicitly — `<Stack gap="md">`); a spread on a USER component still expands against its declared props.) (Recently CLOSED — these now LOWER and are no longer dropped/mis-emitted: **template literals** `` `Hi ${name}` `` → native interpolation; **`for…of`/`while`/`switch`** + **reassignment** (`t = t + x`, `+=`) + **multi-declarator**; **optional chaining** `a?.b` (member); **object destructuring of locals** `const {a} = obj` (body-local + hook-result, e.g. `const { data } = useFetch(url)`); **untyped object / array-of-object signals** → a synthesized struct *with a precise type annotation* (`signal({x:1})` / `signal([{id:1,name:"a"}])` emitted a broken `Any` annotation on Swift, now an inferred struct/`[Struct]`); **nested-array signals** (`signal([[1,2],[3,4]])` / `[[[1]]]` / `[["a"]]`) — `inferTypeFromInitial` had scalar-array + flat-object-array cases but NO array-OF-arrays case, so a grid/matrix signal degraded to `Any` (the value `[[1,2],…]` was valid Swift but the annotation failed swiftc, and a downstream `grid()[0][1]` then also degraded). Now recurses into the element (`[[Int]]` / `[[[Int]]]` / `[[String]]`); a fractional leaf flags EVERY nested integer literal float (`[[1.5],[2]]` → `[[Double]] = [[1.5], [2.0]]`) so Kotlin's `List<List<Double>>` accepts it. Swift-only in effect — Kotlin infers `List<List<…>>` on its own; **`.sort` + chained array-method element inference** (`[...xs()].sort(cmp).slice(0, n)` — `.sort` was inferred `Any`, breaking the chained `.slice`); **`.flatMap` result-type inference** — `.flatMap` already EMITTED natively (`arr.flatMap({…})` on both targets), but `inferType` had no case, so the computed typed `Any` on Swift and a chained `.length` failed. Now `arr.flatMap(x => [E])` flattens one level → `[E]` (the callback's ARRAY body type ITSELF, unlike `.map(x => [E]) → [[E]]`). This surfaced a sibling array-literal homogeneity bug: `n * 2` returned `{ number, float: false }` while a bare `n` returned `{ number }`, so `[n, n * 2]` was treated as heterogeneous → `unknown` → `[Any]`; fixed to follow the "float ONLY when true" convention (a non-float result is now byte-identical to `{ number }`), which ALSO fixes any array literal mixing a value + arithmetic (`[a, a * 2]`). (Swift-only — Kotlin infers on its own. A `String()`-constructor body + the `Int * Double` coercion are separate pre-existing gaps.) **seedless `.reduce(fn)`** — JS's no-initial-value reduce (`arr.reduce((a, b) => …)` seeds the accumulator with the FIRST element) had no Swift lowering: the bare `arr.reduce({…})` bound to `reduce(into:)` ("missing argument for parameter 'into'"). Now lowers to `arr.dropFirst().reduce(arr[0], fn)` (Kotlin's 1-arg `.reduce {…}` already matches JS). The lowering names the receiver TWICE, so it only fires when the receiver is RE-READABLE (identifier / signal / store read, via `isReReadableExpr`); a receiver with a chained method call (`filter(…)`) that would re-run work emits a NAMED build-failing warning + defers. The seedless result type is the array's ELEMENT type (JS seeds with `arr[0]`), so the max idiom `(a, b) => a > b ? a : b` infers correctly instead of `Any`. **object-literal → declared-struct inference** — a computed RETURNING an object literal (`() => ({ x, y })`), or a `.reduce` with an OBJECT accumulator (`reduce((a, b) => ({ sum, count }), { sum: 0, count: 0 })`), now infers the DECLARED struct whose field-set matches the literal (mirroring the emit's `_structFieldsToName` first-wins lookup) instead of degrading the computed to `Any` — so a downstream `out().sum` / `out().x` field read resolves (was Swift "value of type 'Any' has no member 'sum'"). A literal matching NO declared `type X = { … }` stays `Any` (the emit synthesizes an anonymous struct for it, but inference can't name that without the emitter's per-run registry — a follow-up). **field access on an inline object literal** (`({ count: nums().length, label: s() }).count`) — a partial answer to the naming follow-up just above: an INLINE object literal infers `unknown` (there is deliberately no general object-literal inference case — a nameless literal has no struct NAME for an annotation), so `({…}).count` degraded the computed to `Any` — the emit `(__Obj0(…)).count` is a valid Int EXPRESSION, but the `Any` annotation fails swiftc once consumed (`String(out())`). Now the FIELD'S type resolves directly from the literal's own fields (unwrapping the `paren` node `({…})` wraps it in) → `out: Int` / `String` / `Double`, WITHOUT the struct name (a field access needs the field type, not the name). A SPREAD literal (`{ ...base, y }`) bails (stays `Any`); the intermediate-const form (`const o = {…}; return o.count`) is a separate multi-statement-dataflow gap. **field access on a TERNARY of two object literals** (`(cond ? { v: 1 } : { v: 2 }).v`) — completes the field-access-on-object-producing-expr class the inline-object-literal case opened: a TERNARY operand also infers `unknown`, so `(cond ? {v:1} : {v:2}).v` degraded the computed to `Any` even though both branches synthesize the SAME struct (emit `(cond ? __Obj0(v:1) : __Obj0(v:2)).v`, a valid Int expression). Now the field's type resolves from a branch (paren-unwrapping each), gated on the field existing in BOTH branches → `out: Int` / `String`; a MIXED ternary (`cond ? {v:1} : {w:2}`, different fields) bails to `Any`. **intermediate-const object-field access** (`const o = { count: nums().length }; return o.count` inside a computed) — the COMMON `const o = compute(); return o.field` shape. `findFirstReturnExpr` already seeds a computed body's locals into the infer ctx, but an object-literal initializer infers `unknown` (the no-nameless-object-annotation rule), so `o` was seeded `unknown` and `o.count` couldn't resolve → the computed degraded to `Any`. Now object-literal consts are ALSO recorded in `ctx.objectLocals` (name → the literal), and the member case resolves `o.count` from the recorded fields → `out: Int` / `String` — WITHOUT changing `o`'s own type in `locals`, so a bare `return o` (whole local object) is UNCHANGED (still `Any`, not a new tuple emit). Only a FIELD access newly resolves. **`Object.keys()` / `Object.values()` over a known object shape** — keys → a static key array (`["a","b"]` / `listOf("a","b")`), NOW including a DECLARED-struct arg (`Object.keys(p())` where `p: signal<P>` — the typeRef resolution gap that made the dominant real shape degrade-warn); values → a static member-access array (`[p.a, p.b]` / `listOf(p.a, p.b)`, field order = declaration order) gated on ALL field types identical (JS's mixed values array has no native analog) + a re-readable receiver (named once per field). `.entries`, mixed shapes, chained receivers, and non-struct args keep the typed-empty degrade + NAMED warning — never the old silently-uncompilable `Object.keys(...)`; **Int×Double coercion inside an element-callback body** — Swift has no implicit Int→Double conversion, so `nums().map(x => x * 1.5)` (an Int-array param × a fractional literal) emitted a bare `x * 1.5` INSIDE the closure → "cannot convert value of type 'Int' to expected argument type 'Double'". Component-scope coercion (`n * 1.5` → `Double(n) * 1.5`) already worked, but an element-callback PARAM is neither a signal nor a const, so inside the closure it inferred `unknown` and the coercion never fired. Now the emit binds a `.map`/`.filter`/`.forEach`/`.find`/`.some`/`.every`/`.flatMap` callback's first param to the receiver's element type while emitting the closure, so `+`/`-`/`*` on that param coerce (`Double(x) * 1.5` / `- 0.5` / `+ 0.5`) — including inside a filter predicate; nested/sibling closures each see their own element type (restore via try/finally). (Swift-only — Kotlin auto-promotes Int×Double arithmetic. A `.flatMap` whose body is itself a `.map` still infers `Any` — a separate flatMap-of-map inference gap.); **2-param index-callback Int×Double + mixed-comparison coercion** — completes the element-callback coercion family: the 2-param `(el, idx)` form lowers through the separate `enumerated()` path, which skipped the element-type scoping, so `.map((x, i) => x * 1.5)` emitted the bare `x * 1.5` ("cannot convert value of type 'Int' to expected argument type 'Double'"); the indexed-closure emit now binds the element param to the receiver's element type + the index param to Int (try/finally-restored). Fixing that exposed the sibling gap: Swift also requires same-type operands for COMPARISONS (`x * 1.5 > i` failed at `Double > Int`), so the comparison emit now coerces the Int side when exactly one operand is Double — non-literal operands only (Swift self-types integer literals in a Double context, so `> 2` stays bare and every existing emit is byte-identical); enum/string/bool comparisons untouched (`numericFloatness` returns 'other'). (Swift-only — Kotlin allows Int↔Double comparison + auto-promotes arithmetic.) **ternary empty-array branch unification** — `cond ? [x] : []` (the conditional filter-map idiom, esp. as a `.flatMap` body: `nums().flatMap(x => x > 1 ? [x] : [])`) and the mirrored `cond ? [] : [x]` degraded the whole ternary to `Any` (a bare `[]` carries no element type → `unknown` → the branch-kind equality check failed), breaking any typed consumer. The ternary inference now unifies to the array branch's type when the OTHER branch's expr is an untyped empty array LITERAL (never on a mere `unknown` type); both emits already compiled under the unified annotation (Swift types `[]` bidirectionally from context; Kotlin's `listOf()` is `List<Nothing>`, a subtype) — an inference-only fix; mixed-type ternaries (`cond ? 1 : "x"`) still degrade honestly. **`Date.now()`** — emitted VERBATIM on both targets (a clean-parse silent mis-emit: Swift "cannot call value of non-function type 'Date'" — Foundation's `Date` resolves as a TYPE; Kotlin "unresolved reference 'Date'"). Now lowers to epoch-ms as a DOUBLE (Swift `Date().timeIntervalSince1970 * 1000` / Kotlin `System.currentTimeMillis().toDouble()`) — Double because ms-since-epoch (~1.7e12) OVERFLOWS Kotlin's 32-bit Int (PMTC's `number`→Int default) and Double is exact below 2^53; the float inference composes with the Int×Double coercion (`Date.now() - start()`) and the Math return-type work (`Math.floor(Date.now()/1000)` → Int). `Date.parse(s)` and `Date.UTC(…)` lower too (to `pyreonDateFrom` / `pyreonDateMake`), as does `new Date(…)` with up to seven arguments; a Date method with no lowering, such as a setter (`d.setHours(…)`) or `d.toDateString()`, → a NAMED build-failing warning. KNOWN pre-existing limit (general, tracked): `.set(<float expr>)` into an Int-typed signal (`signal<number>(0)` + `start.set(Date.now())` — the stopwatch shape; same for `price.set(1.5)`) fails LOUD with a native type error — write-site float-WIDENING of the signal's declared type is the next inference gap. **`<For by={(x) => x}>` identity keying** — the `by` resolver only understood the member shape (`(i) => i.id`) and SILENTLY fell back to `.id` for everything else, so an identity key over a plain string list (`<For each={names} by={(n) => n}>` — the tags/subjects shape) emitted the uncompilable `ForEach(names, id: \.id)` / `key = { it.id }` with zero warnings. Identity now lowers to `id: \.self` (String/Int are Hashable) / `key = { it }`; member keys unchanged; any OTHER by-shape (computed keys) emits a NAMED build-failing warning — never silent. Surfaced by the StatsPage device example (the realistic-app discovery pattern, 6th instance); the example now rides the auto-firing device gate in `examples/native-tasks` exercising this sprint's vocabulary end-to-end on real toolchains (Object.keys/values over a declared struct, seeded reduce, Double division, the filter-map idiom, 2-param indexed Int×Double + mixed comparison). **the idiom-sweep canary + its five first-run finds** — a permanent regression corpus (`native-idiom-sweep.test.ts`) asserts common JS idioms are LOUD-OR-TYPECHECKS on BOTH targets (a warning-free emit must pass real `swiftc -typecheck` AND `kotlinc` — a Swift-clean / Kotlin-broken emit, or vice-versa, can no longer slip through; a future silent MIS-emit regression fails the canary before shipping). It also locks a statement-context corpus (handler bodies): `a ||= b` / `a &&= b` / `a ??= b` stay LOUD because a naive parse-time desugar to `a = a || b` is UNSOUND — JS `||`/`&&` are truthiness ops over any type, but Swift/Kotlin `||`/`&&` are `Bool`-only, so `n &&= 5` → `n = n && 5` fails both toolchains (a faithful lowering needs type-aware emitter gating, not a parse desugar). Its first run caught five SILENT fails, all fixed: `arr.join(sep)` on a NON-String array (Swift `joined(separator:)` is [String]-only — now element-type-aware, mapping `String.init` first); `arr.lastIndexOf(x)` (now `lastIndex(of:) ?? -1`, indexOf's mirror; non-array receivers warn NAMED); `arr.flat()` (the emit existed but no inference case → `Any` — now array-of-array → inner array); `Number.isInteger(x)` (raw emit failed BOTH targets — now Int arg → `true`, Double → the parenthesized remainder check, unknown → NAMED warning; infers boolean); `Math.max(...arr)`/`Math.min(...arr)` (the SPREAD form bypassed the fixed-arity mapping on BOTH targets — now the collection max()/min() with JS's empty-array sentinel analog: Int.min/Int.max for Int arrays, ±infinity for Double). **Kotlin default WebSocket transport (OkHttp)** — `PyreonWebSocket`'s Android side previously required a HOST-SUPPLIED transport (`connect(register: (WebSocketHandlers) -> WebSocketSender)` — the documented URLSession-vs-no-JDK-socket asymmetry). The runtime now ships `PyreonWebSocketOkHttp.kt`: a `connect(url: String)` extension wiring a shared OkHttp client's `WebSocketListener` into the container's pure state machine (`onOpen/onMessage/onFailure/onClosed` → the reactive fields) + a `WebSocketSender` (`send`/`close(1000)`), matching Swift's `connect(to: URL)` one-for-one. The extension is the ONLY runtime source importing okhttp3 (the core container stays dependency-free per its design contract); every Android example's gradle gains the okhttp dep (the srcDir compiles all runtime sources); the per-service kotlinc verify gains an okhttp3 stub set mirroring the real 4.x surface EXACTLY (typecheck-only — the semantic proof is the device build with real OkHttp, which the auto-firing device gate runs on the PR). UNBLOCKS: the compiler flipping Android's `ws.connect()` from the named transport warning to the faithful `connect(url)` emit, and lifecycle AUTO-START on both targets (a synthesized `onMount(connect)`) — both land with the onMount-lowering PR once it merges. **`!x`/`!!x` truthiness + `isNaN` + two loud-guard conversions** (idiom-sweep batch 2 — five more SILENT fails): `!x` on a non-Boolean is JS truthiness negation ("type 'Int' cannot be used as a boolean") and `!!x` was doubly broken (juxtaposed unary is a Swift parse error) — both now lower by the arg's inferred type on BOTH targets (number → `== 0`/`!= 0`, string → isEmpty/non-empty, boolean verbatim, optional → nil/null check; unknown stays raw-loud). `isNaN(x)`: Int arg → statically `false`, Double → the native `.isNaN`/`.isNaN()`, infers boolean. String `.at(i)` (the ARRAY lowering emitted uncompilable garbage on a String — Swift String indices aren't Int; Kotlin getOrNull yields Char?) → gated to arrays + a NAMED warning on strings. A multi-statement `.sort` comparator (silently dropped via the block-body sentinel; Swift's `< 0` Bool conversion can't wrap a block) → NAMED warning both targets, expression bodies unchanged. **`onMount(fn)` lifecycle lowering** — THE documented lifecycle escape hatch ("call `.start()`/`.connect()` from an onMount") was a SILENT drop: the component-body walker only handled declarations + return, so `onMount(() => ws.connect())` compiled clean with zero warnings and did nothing on device (the worst class: silent + documented). Now lowers to SwiftUI `.onAppear { … }` on the stable-identity ZStack host (the fetch-arc `.task` trap applies to `.onAppear` too) / Compose `LaunchedEffect(Unit) { … }`. Companions: `ws.connect()` (0-arg TS surface) threads the `useWebSocket(url)` decl's url into Swift's `connect(to: URL(string: …)!)`; on Kotlin it emits a NAMED warning + the loud raw call (the runtime's `connect(register:)` needs a HOST-SUPPLIED transport — the default-OkHttp-transport is the tracked follow-up, after which compiler AUTO-START becomes a synthesized onMount). A returned cleanup fn lowers too: SwiftUI `.onDisappear { … }`, Compose `DisposableEffect(Unit) { onDispose { … } }`, pairing with the mount body re-running when the view returns. A cleanup that reads a local declared in the mount body stays a NAMED warning (native mount and unmount are separate closures, so the captured value would not be there; keep it in a signal). **`await hook.method()` in an `async` event handler (M4.5)** — an async-RESULT service call awaited inside `onPress={async () => { const ok = await bio.authenticate('…'); status.set(ok ? 'ok' : 'denied') }}` now LOWERS (before, any `await` in a component was a named "use `useFetch`" warning that DROPPED the call): a synchronous SwiftUI/Compose action slot can't `await`, so the handler body is wrapped in a native async scope — SwiftUI `Button { Task { let ok = await bio.authenticate('…'); … } }`, Compose `onClick = { pyreonAsyncScope.launch { val ok = bio.authenticate('…'); … } }`, where `pyreonAsyncScope` is a scope of the runtime and not of the page (a Kotlin suspend call carries NO `await` keyword — the coroutine provides the context) — so the post-`await` statements run when the async result resolves. A SYNC handler is untouched (no `Task`/`launch` wrap). The first async-result consumer is `useBiometrics()` (recognized natively → `@State private var bio = PyreonBiometrics()` / `remember { PyreonBiometrics() }`; iOS `LAContext` biometrics-gate runtime ships, and the `@pyreon/hooks` web hook now ships too (`useBiometrics()` — web feature-detects `PublicKeyCredential` + resolves false, a real WebAuthn assertion needs a server challenge; the Android `BiometricPrompt`/`FragmentActivity` runtime is a follow-up, the v1 scaffold resolves false). Proven on both real toolchains — `swiftc -typecheck` (the `Task { await … }` shape) + `kotlinc` (the `scope.launch { … }` shape) — AND now DEVICE-PROVEN (M3.5): the shared counter's Unlock button awaits the gate; on an UNENROLLED Simulator/emulator it resolves false with NO prompt (biometrics-only policy, `canEvaluatePolicy` guard), so the observable outcome flips `Lock: idle` → `Lock: denied`, and the iOS XCUITest + Android Compose test assert that flip — proving the async scope RUNS at runtime (the post-`await` re-render fired), not just compiles. Any OTHER bare component-body statement (bare `effect(...)`, stray calls) now warns NAMED — the whole silent-expression-statement class is closed. **component-body top-level reassignment** (`let a = 1; a = 5;` / `a += 2` / `a++` at the component top level) — completes the above: a reassignment is an `ExpressionStatement` whose expression is an `AssignmentExpression`/`UpdateExpression` (NOT a `CallExpression`), so it fell past the bare-call warn branch into the intentional no-op drop meant for harmless `void x` discards → a REAL mutating reassignment was silently dropped (the render used the initial value). Now a NAMED warning: a component body emits declarations + the return JSX, not setup-time statements — components run ONCE (compute the final value directly with `const x = …`, or use a signal). Harmless `void x` / bare-ref / unary / logical discards stay silent (only genuine reassignments warn — the documented over-eager-regression guard holds). **component props via a NAMED local type** — `type CardProps = { qty: number; label?: string }` + `function Card(props: CardProps)` (the DOMINANT component shape) parsed to EMPTY props with NO warning: the emitted component declared no stored properties (Swift) / parameters (Kotlin) while its body referenced them bare and call sites passed args — uncompilable on BOTH targets (only the INLINE annotation `props: { … }` and destructured-inline shapes worked). A pre-pass now registers every local object-shape type alias and the props annotation resolves it regardless of declaration order (destructured NAMED refs too); an UNRESOLVABLE ref (imported type, interface) fails with a NAMED warning instead of the silent garbage emit. FOUR sibling gaps closed in the same class: (1) **optional fields dropped `?` everywhere** — `label?: string` now parses as the union-with-undefined convention, so structs/data-classes emit `var label: String? = nil` / `var label: String? = null` and component props `var label: String? = nil` / `label: String? = null`, the explicit default making the memberwise/named-arg parameter OMITTABLE (`<Card qty={2}/>` compiles; before, the field emitted REQUIRED and every omitting site failed); (2) **Swift call-site arg order** — JSX attrs emitted in AUTHOR order, but Swift's memberwise init hard-errors out of DECLARATION order (`argument 'qty' must precede argument 'label'`) — args now re-sort against the target's declared props (the old spread spec had CODIFIED an uncompilable order); (3) **props never seeded inference** — a computed over `props.qty` (member form) or a bare destructured prop annotated `Any` on Swift, breaking `String(total())`/arithmetic; both read shapes now resolve the declared prop type; (4) **bare optional in Text rendered `Optional(x)` (Swift debug description) / literal `null` (Kotlin)** where JSX renders EMPTY — an optional-typed interpolation now emits `\((x).map { "\($0)" } ?? "")` / `${x ?: ""}` (a `??`-collapsed read keeps the plain byte-shape). Whole-app emit proven by real `swiftc -typecheck` (multi-component + omitted optionals + out-of-order attrs). Known follow-ups: an optional inside a TEMPLATE literal still renders the raw value; a FUNCTION-typed field still derives Codable/@Serializable (uncompilable — the optional-callback-prop arc). **function-typed struct fields** — a declared type carrying a callback (`type RowActions = { label: string; onDone: () => void }`) emitted `struct RowActions: Codable` — closures aren't Codable, a HARD swiftc error ("does not conform to protocol 'Decodable'") — and `@Serializable data class` — the kotlinx serialization plugin rejects function properties on the REAL Compose build while the kotlinc validate STUBS mask it (a device-gate-only red). The conformance is now GATED: any field containing a function (directly, in a union branch, or as an array element — `typeContainsFunction`) drops `: Codable` / `@Serializable` (named structs AND synthesized anon-object data classes); function-free structs are byte-identical. Faithful, not a limitation: a type carrying functions can't JSON-round-trip in any language. TWO siblings in the same class: `(() => void) | undefined` hit the parser's unknown default (TSParenthesizedType was unhandled) → the whole union silently degraded to `Any?` (compiles for assignment, uncompilable the moment the callback is CALLED) — parens now unwrap; and with that fixed, the optional-function emit needed PARENS on both targets — a bare `() -> Void?` / `(Int) -> Unit?` is a function RETURNING an optional, not an optional function; now `(() -> Void)?` / `((Int) -> Unit)?`. Gated + parenthesized shapes proven by real `swiftc -typecheck` (construction + `cb?()` invocation). The `fn?.()` optional-CALL lowering builds on this optional-type preservation and lands as its follow-up (see below). **sweep batch 4 — dynamic a11y/testids, enum switches, JSON, destructured callback params** — four finds, three fully SILENT. (1) A template-literal (or ANY dynamic) value in `data-testid` / `accessibilityLabel` — the a11y/e2e-critical shape inside For rows (`data-testid={``row-${i}``}`) — was silently DROPPED on both targets (the modifier emits read static-only): both native slots accept dynamic string exprs, so it now lowers — Swift `.accessibilityIdentifier("row-\(n)")` / `.accessibilityLabel("item \(n)")`, Compose `.testTag("row-${n}")` / `semantics { contentDescription = … }`; templates splice natively, any other expr string-interpolates (JS coercion); static values byte-identical incl. the container `.contain` gate. (2) A `switch` over an ENUM-typed subject emitted raw STRING case labels — `case "busy":` against a `Status` enum is a swiftc type error, `"busy" ->` in a `when` a kotlinc incompatible-types error — with zero warnings; case labels now map through the existing active-enum context (`case .busy:` / `Status.busy ->`; labels only — case BODIES keep string literals; non-enum switches byte-identical). (3) `JSON.parse`/`JSON.stringify` emitted VERBATIM — `JSON` doesn't exist natively, an unresolved reference with no warning — first a NAMED warning, and now both LOWER (`JSON.parse` as a typed, throwing decode — see Error handling below). (4) A DESTRUCTURED callback parameter (`.map(([k, v]) => k)` / `({ id }) =>`) emitted a closure over UNBOUND names — now a NAMED warning (take a plain param, read fields/indices), and the tuple-type annotation warning now names the fix (use an object type) instead of the generic "Unknown type annotation". Dynamic-attr + enum-switch shapes proven by real `swiftc -typecheck`. **regex literals** (`/pat/flags`) — a JS construct with no native form (Swift uses `Regex`/`.firstMatch(of:)`, Kotlin `Regex(...)`; neither has `/…/` literal syntax + `.match`/`.test`/regex-`.replace`), so `s.match(/x/)` / `/x/.test(s)` / `.replace(/x/g, …)` emitted the raw `/…/` VERBATIM on both targets — uncompilable, with ZERO warnings (a silent-drop the opening list above didn't even name). Faithful regex lowering (flags, capture groups, differing match APIs) is a tracked follow-up; for now the silent mis-emit is a NAMED warning + a safe `""` fallback (never the uncompilable verbatim regex). A STRING-arg `.replace("x", …)` is a separate path — unaffected. **computed object keys** (`{ [k]: v }`) — a computed-key property carries the key EXPRESSION, not a static name, but the object parser matched an identifier-keyed computed prop via `p.key?.name` and used the VARIABLE NAME as the struct field: `{ [k]: 1 }` (k a var) emitted `__Obj0(k: 1)` and a downstream `o.a` / `o[k]` read missed — a clean-PARSE mis-emit (`swiftc -parse` accepts it; only `-typecheck` / device catches the wrong field). A native struct/data-class needs static field names, so a computed key has no faithful lowering → now a NAMED warning (never the silent wrong field); static keys + object spreads are untouched. **call-argument spreads** (`f(...args)` / `o.h(...args)`) — DISTINCT from the array-literal / object spreads above (those lower): a spread ARGUMENT in a call reached the expr emitter's `case 'spread'` fallthrough and degraded to the bare argument, silently passing the whole array/list as ONE scalar arg (`f(xs)`) — uncompilable, since Swift/Kotlin calls take a fixed argument list (no variadic spread), with ZERO warnings. Now a NAMED warning at the EMITTER — the correct layer, because the parser can't distinguish a call-arg spread from an array-ELEMENT spread (both are `SpreadElement`), so the disambiguating context only exists downstream where every faithful consumer (array-concat, object partial-update, `Math.max`/`Math.min`) has already extracted its spread. Those consumers are untouched. **dynamic `disabled` on `<Field>` / `<Toggle>`** — the disable-a-form-control-during-submit shape (`disabled={busy()}`). `<Button>` was fixed (Round-1 audit) to use the shared `swiftDisabledModifier`/`kotlinEnabledArg` helper, but `<Field>` + `<Toggle>` still read `disabled` via `readStaticAttr` (static-only) — so a DYNAMIC value was SILENTLY DROPPED on both targets (the control stayed enabled/interactive regardless). All three now route through the shared helper: `disabled` is a runtime boolean (not a compile-time token), so a dynamic value lowers directly — Swift `.disabled(busy)`, Compose `enabled = !busy` — no warning. Static byte-identical (`.disabled(true)` / `enabled = false`). Proven by real `swiftc -typecheck` + `kotlinc`. **dynamic `placeholder` on `<Field>`** — a reactive hint (`placeholder={hint()}`, or `placeholder={terse() ? "Search" : "Search products by name…"}`) read `placeholder` STATIC-only (the same `readStaticAttr`/`readStaticAttrKotlin` class as disabled/color), so a dynamic value was SILENTLY DROPPED — Swift fell back to `""`, Compose omitted the `placeholder =` arg entirely (the field rendered no hint). UNLIKE the compile-time token props (gap/color/align/level), a placeholder is a RUNTIME String — SwiftUI's `TextField(_:text:)` accepts a `LocalizedStringKey` (literal) OR a `StringProtocol` (runtime String), and Compose's `Text(text: String)` takes any runtime String — so like the Image dims, a dynamic value lowers DIRECTLY with no warning (both a signal read and a two-literal ternary): Swift `TextField(hint, text: $draft)` / `TextField(terse ? "Search" : "…", text: $draft)`, Compose `placeholder = { Text(hint) }` / `placeholder = { Text(if (terse) "Search" else "…") }`. Static byte-identical (`TextField("name", …)` / `Text("name")`). Proven by real `swiftc -typecheck` + `kotlinc`. **dynamic `kind` on `<Field>` (show/hide-password toggle)** — `kind="password"` renders a masked field (Swift `SecureField`, Compose `visualTransformation = PasswordVisualTransformation()`); the DYNAMIC toggle `kind={reveal() ? "text" : "password"}` read `kind` STATIC-only, so it SILENTLY fell back to the PLAIN field on both targets — the password rendered in CLEARTEXT regardless of the toggle (a SECURITY silent-drop, worse than a dropped modifier). On Swift `kind` switches the VIEW TYPE (SecureField vs TextField are distinct types, so a bare ternary of the two won't typecheck), so the branches are erased through `AnyView` into ONE well-typed conditional the modifier chain still binds to: `(reveal ? AnyView(TextField(ph, text: $draft)) : AnyView(SecureField(ph, text: $draft)))`; Compose keeps ONE `TextField` and toggles the parameter: `visualTransformation = if (reveal) VisualTransformation.None else PasswordVisualTransformation()`. A ternary of two literal kinds where one branch is "password" lowers; a fully-dynamic (non-ternary) kind → a NAMED warning + a plain-field fallback. Static byte-identical. This ALSO closed a latent STATIC-password device-build bug: no example had used `kind="password"`, so `PasswordVisualTransformation` (in `androidx.compose.ui.text.input`, outside the unconditional import set) shipped UNIMPORTED — masked by the kotlinc validate stub (validate-green / gradle-red); the CLI now conditionally imports it + `VisualTransformation`, and the stub mirrors the real base-type surface. Proven by real `swiftc -typecheck` + `kotlinc`. **dynamic styling-attr values (`gap`/`padding(X/Y)`/`background`/`radius`)** — a non-static value in a styling attr SILENTLY dropped the WHOLE modifier on both targets with zero warnings (`gap={dense() ? "sm" : "lg"}` emitted a bare `VStack {` / `Column {` — the binary-density idiom just lost its spacing). Styling tokens resolve at COMPILE time (the numeric forms are token INDICES on the 4px scale, not pixels — a runtime number can't map), so the faithful dynamic form is a **ternary of two literal tokens**: both branches compile-resolve and the condition emits natively — Swift `VStack(spacing: (dense ? 8 : 16))` / `.padding((dense ? 4 : 12))` / `.background((dense ? Color(…) : Color(…)))`, Compose `Arrangement.spacedBy((if (dense) 8 else 16).dp)` etc. (shared IR classification + per-emitter emit; conditions run through the optional-truthiness-aware condition helpers). Any OTHER dynamic value (a signal read, an arbitrary expression) now fails with a NAMED per-attr warning pointing at the two supported forms — never the silent drop. Static values are byte-identical. Ternary shapes proven by real `swiftc -typecheck` (spacing/padding/background/cornerRadius). **dynamic Icon `color`/`size` styling** — the state-driven icon (`<Icon color={active() ? "primary" : "muted"}>`) read its `color`/`size` STATIC-only, so a dynamic value SILENTLY dropped the modifier (no `.foregroundColor`/`.imageScale` on Swift, no `tint`/`.size` on Compose, zero warnings) — the same class as the gap/padding gap above, on the Icon primitive. Now routed through the same `swiftStylingValue`/`kotlinStylingValue` ternary-of-two-literal-tokens machinery: static byte-identical, a ternary of two literal tokens → a native conditional (Swift `.foregroundColor((on ? Color(…) : Color(…)))` / `.imageScale((on ? .large : .small))`, Compose `tint = (if (on) … else …)` / `.size((if (on) 24.dp else 16.dp))`), any other dynamic value → a NAMED per-attr warning (never the silent drop). Ternary shapes proven by real `swiftc -typecheck` + `kotlinc`. **dynamic Image `width`/`height` (runtime pixels)** — Image dims are RAW pixels, not compile-time tokens, so UNLIKE the token props (gap/color/align) a dynamic dim isn't a "ternary of tokens" — it's a runtime numeric. Pre-fix the emit read them STATIC-only, so ANY dynamic dim (a ternary OR a signal read) SILENTLY dropped the `.frame` / `.width` modifier. Now ANY dynamic value lowers to the runtime numeric — Swift `.frame(width: CGFloat(<expr>))` (SwiftUI's `.frame(width:)` takes `CGFloat?`; an Int/Double runtime value or an Int-literal ternary needs the explicit init), Compose `Modifier.width((<expr>).dp)` (the `.dp` extension applies to Int/Double) — NO warning (a pixel dim IS a runtime value, so `width={size()}` lowers rather than warning; the token props still warn on a fully-dynamic value because a compile-time token can't map to one). Static byte-identical. Ternary + signal shapes proven by real `swiftc -typecheck` + `kotlinc`. **dynamic Stack/Layer `align`** — cross-axis alignment lives in the container CONSTRUCTOR arg (`VStack(alignment:)` / `Column(horizontalAlignment =)` / `ZStack(alignment:)` / `Box(contentAlignment =)`), not the modifier chain, and it read STATIC-only — so a dynamic value (`align={rtl() ? "end" : "start"}`) SILENTLY dropped the alignment (a bare `VStack {` / `Column {`, zero warnings). Now routed through the same `swiftStylingValue`/`kotlinStylingValue` ternary-of-two-literal-tokens machinery: static byte-identical, a ternary → a native conditional INSIDE the constructor arg (Swift `VStack(alignment: (rtl ? .trailing : .leading))` / `ZStack(alignment: (rtl ? .topLeading : .bottomTrailing))`, Compose `Column(horizontalAlignment = (if (rtl) Alignment.End else Alignment.Start))` / `Box(contentAlignment = (if (rtl) Alignment.TopStart else Alignment.BottomEnd))`), any other dynamic value → a NAMED warning (never the silent drop). Ternary shapes proven by real `swiftc -typecheck` + `kotlinc`. **dynamic Heading `level`** — the level maps to a font/typography size; a DYNAMIC level (`level={compact() ? 3 : 1}`) SILENTLY DEFAULTED to level 1 (`typeof levelRaw === 'number' ? … : 1`) — a silent MIS-emit (the heading rendered largeTitle regardless, not a drop). The level is a compile-time token (a font-map index), so the faithful dynamic form is a ternary of two literal levels — each branch resolves to its font/style — Swift `.font((compact ? .title2 : .largeTitle)).bold()`, Compose `style = (if (compact) MaterialTheme.typography.h6 else MaterialTheme.typography.h4)`; a fully-dynamic level warns NAMED + falls back to largeTitle/h4 (the map isn't runtime-indexable). Routed through the same `swiftStylingValue`/`kotlinStylingValue` machinery. Static byte-identical. Ternary shapes proven by real `swiftc -typecheck` + `kotlinc`. **dynamic Heading `color`** — a state-driven heading (`color={err() ? "danger" : "text"}`) read `color` STATIC-only, so a dynamic value SILENTLY dropped the `.foregroundColor` (Swift) / `color =` (Compose) — the same `readStaticAttr` class as Icon color. Now routed through `swiftStylingValue`/`kotlinStylingValue`: static byte-identical, a ternary of two literal tokens → a native conditional (Swift `.foregroundColor((err ? Color(…) : Color(…)))`, Compose `color = (if (err) Color(…) else Color(…))`), any other dynamic value → a NAMED warning (never the silent drop). Ternary shapes proven by real `swiftc -typecheck` + `kotlinc`. **`break`/`continue`, labeled loops, and the comma-operator handler body** — `break` and `continue` statements warn-DROPPED, a SEMANTIC mis-emit (the emitted loop ran EVERY iteration where JS would exit/skip — a `for…of` with `if (x === 3) break` summed ALL elements, not the JS prefix); a LABELED loop (`outer: for … break outer`, the standard nested-scan idiom) dropped the WHOLE handler body ("Unsupported statement: LabeledStatement"). Both targets support all of it natively, so it now lowers faithfully: Swift `outer: for … { break outer / continue outer }`, Kotlin `outer@ for … { break@outer / continue@outer }`, plain `break`/`continue` verbatim; the switch-case fall-through strip now removes only UNLABELED breaks (a `break outer` inside a case exits the enclosing loop — real semantics, previously stripped). A labeled NON-loop statement warns by name. And the comma-operator ARROW body — `onPress={() => (a.set(1), b.set(2))}`, the compact multi-write handler — emitted a `("")` junk body dropping BOTH writes; in statement position the sequence value is discarded, so each sub-expression now lowers to its own statement (arrow bodies AND block statement position; VALUE-position sequences still warn). Labeled/plain loop-control proven by real `swiftc -typecheck`. **C-style `for` + `do…while`** — completing the loop vocabulary: EVERY `ForStatement` and `DoWhileStatement` warn-dropped the WHOLE loop (the do-while residue was semantically wrong — post-loop reads saw initial values). The canonical COUNT-loop (`for (let i = 0; i < n; i++)`, `<=`, or `i += k` with a positive literal step) now lowers to a native RANGE — Swift `for i in 0..<n` / `1...n` / `stride(from:to:by:)`, Kotlin `for (i in 0 until n)` / `1..n` / `step k` — chosen over a while-desugar because ranges keep `break`/`continue` semantics intact (the desugar skips the update on `continue` → infinite loop). Non-canonical shapes (decrement, non-literal step, a counter REASSIGNED in the body — Swift's range binding is immutable, checked by an AST walk) warn by NAME with the rewrite hint. `do…while` maps directly: Swift `repeat { } while` / Kotlin `do { } while ( )`. Range + repeat shapes proven by real `swiftc -typecheck`. **`String(x)` / `Boolean(x)` coercion constructors as values** — `String(x)`'s emit was already valid on both targets, but with no inference case the RESULT typed `Any`, degrading any typed consumer (`["v", String(n())]` → `[Any]` → a chained `.length` failed Swift); it now infers `string` (the array stays `[String]`). `Boolean(x)` was doubly broken — no inference AND no emit mapping (the raw `Boolean(n)` fails BOTH targets: Swift "cannot find 'Boolean' in scope", Kotlin "unresolved reference") — and now lowers by the arg's inferred type, JS-exact for scalars: bool → identity, number → `!= 0`, string → non-empty, optional number/string → inner-value check (`(x ?? 0) != 0` — JS `Boolean(undefined)`=`Boolean(0)`=false), other optionals → presence (`!= nil`/`!= null`, matching the optional-truthiness condition lowering). An unresolvable arg type keeps the raw emit + a NAMED build-failing warning (never a silent drop). NaN edge documented (no native analog — same simplification the `parseInt ?? 0` mapping makes). **write-site float widening** — JS has ONE number type; PMTC splits Int/Double from the declared generic + initializer, so `signal<number>(0)` declared Int even when every WRITE was fractional: `price.set(1.5)` / `price.update(v => v + 0.5)` emitted an Int `@State`/`mutableStateOf(0)` receiving a Double (a loud native type error on both targets). `widenFloatSignals` now walks the whole component IR (a generic structural walk — no node-kind enumeration, no missable shapes) for `.set`/`.update` writes against Int-typed number signals; a float-inferring written value widens the DECLARED type to Double and an integer-literal initializer emits `0.0` (Kotlin's `mutableStateOf(0)` carries no annotation — the initializer IS the type there); runs to fixpoint (`b.set(1.5); a.set(b())` widens both). Int-written signals stay Int; a write the pass can't prove float keeps the loud native error (fail-safe, never silent truncation). Composes with the `Date.now()` lowering: `signal<number>(0)` + `start.set(Date.now())` — the stopwatch shape — widens once both land. **optional index `a?.[i]` (safe-index)** — the optional COMPUTED link was chain-bailed to the `""` fallback (a chained `find(...)?.tags?.[0] ?? "none"` even COMPILED with a semantically wrong value — always `""`). JS returns undefined out-of-bounds (and nil-propagates an optional receiver), so it now lowers to the guarded idioms: Swift `(a.indices.contains(i) ? a[i] : nil)` — both operands named twice so both must be re-readable (scalar literals now count) + the receiver non-optional; other Swift shapes emit the nil-propagating subscript + a NAMED warning (OOB traps, the warning says so). Kotlin `getOrNull(i)` composes on EVERY shape (single-eval — chained receivers need no guard; optional-link receivers get `?.getOrNull` via the syntactic `exprHasOptionalLink` check, since the type layer doesn't wrap optional-member results in a union). The optional form infers `element | undefined` so `?? fallback` collapses (#1957); a bare `a?.[0]` annotates `Int?`. `fn?.()` (optional call) now lowers too (see below). **Map/Set collection vocabulary** — `new Map/Set` were warn-dropped to the `""` sentinel, breaking the accumulator + dedup idioms. Now lowered end-to-end: `new Map<K,V>()` → `[K: V]()`/`mutableMapOf`, `new Set<T>()`/`new Set(arr)` → `Set<T>()`/`Set(arr)` · `mutableSetOf`/`.toMutableSet()`; `m.set(k,v)` → `m[k] = v` (the SIGNAL-set rewrite is now gated to ONE argument — a 2-arg `.set` is never a signal write); `m.get(k)` → `m[k]` (`V?` both targets — faithful to JS's `V | undefined`, infers the union so `?? fallback` collapses); `has`/`delete`/`add`/`clear`/`.size` map per target (Swift `[k] != nil`/`removeValue`/`insert`/`removeAll`/`.count`; Kotlin `containsKey`/`remove`/`add`/`clear`/`.size`). Swift collection LOCALS force `var` (subscript-assign + insert are mutating; the reassignment tracker only sees `=`). Bare `new Map()` (no generics) + other `new X()` keep NAMED warnings. **Map VALUES may be structs** — `new Map<string, Todo>()` (a `type`/`interface`/string-literal union declared in the file), the group-by `Map<string, Todo[]>`, and the index-by idiom `new Map(todos.map((t) => [t.id, t]))` (Swift `Dictionary(…, uniquingKeysWith: { _, last in last })` / Kotlin `associate { … }.toMutableMap()`, both last-value-wins like JS) lower and typecheck on both toolchains; an INLINE object value type, an imported value type, a non-scalar KEY, and an index-by pair whose value is an anonymous object still WARN by name. SIBLING FIND (8th instance): the dedup idiom exposed the PLAIN 1-param multi-statement callback silently dropping its body (the block-body sentinel — the indexed path was fixed in #1954, the plain path never was): Swift now emits the block; Kotlin emits the block too, and an early `return` in it leaves only the callback. **Kotlin labeled-return plain callbacks** — a bare `return` inside a Kotlin lambda is prohibited (it targets the enclosing function); the labeled `return@<method>` form is required and only the CALL SITE knows the emitted method name. The indexed (2-param) path has had this since #1954; the PLAIN (1-param) path never did — a multi-statement predicate (`filter(x => { if (cond) return false; return x > 0 })`) silently dropped its body. Now wired at the plain call sites — filter/map/forEach/flatMap/find/findLast (same-name labels) + some→`any` / every→`all` (their emitted Kotlin names) — via `emitKotlinPlainCallback`, reusing the indexed path's labeled-body machinery with a 1-param head; expression bodies + indexed callbacks unchanged. SIBLING FIND (9th): the forEach ACCUMULATE idiom (`let acc = 0; nums().forEach(x => { acc = acc + x })`) exposed the mutability tracker missing reassignments inside CALLBACK arrows (it walked statement bodies, never expression trees) — the outer `let acc` stayed immutable ("'val' cannot be reassigned"); a generic structural walk now finds every nested arrow's statements (over-marking → a harmless never-mutated-var warning). **the Swift optional-chain propagation bug** (idiom-sweep batch 3, + three companions): the member emit propagated `?.` down chains (`a?.b.c` → `a?.b?.c`) — correct for Kotlin (which REQUIRES it) but WRONG for Swift: after the first `?.` Swift auto-propagates, and a redundant `?.` on a chain-unwrapped NON-optional field is an ERROR — `find(...)?.name?.length ?? 0` (the master-detail field-length shape) was a SILENT fail, and the codified `p?.addr?.city` spec was itself broken, masked by an emit-shape-only assertion with NO Swift compile proof (the missing-rung lesson: every codified emit needs a compile proof on BOTH targets). Swift now emits `?.` only on the first optional link (genuinely-optional mid-chain fields keep it via the declared-union check); Kotlin unchanged. Companions: switch-in-computed now infers its case-return type (`findFirstReturnExpr` never entered switch/loop bodies → `Any`); `num.toString()` → Swift `String(x)`; a DESTRUCTURED callback param (`({name}) => …`) warns NAMED (was silently filtered → unbound names; the binding prelude is a tracked follow-up). **optional call `f?.()` (invoke-if-present)** — the last optional-chaining shape to lower (member `a?.b` and index `a?.[i]` already did). Invoking a function-typed prop/field only when non-nil — `props.onDone?.()`, `props.fmt?.(5)` — used to warn-fall-back (the "index/call" explicit-guard diagnostic); it now lowers faithfully: Swift `f?(args)` (the optional-function field type `(() -> Void)?` already parenthesizes, so `f?()` is valid) / Kotlin `f?.invoke(args)` (a nullable functional type is invoked via `?.invoke` — a bare `f()` is a type error). The callee is a MEMBER (a function-typed prop/field), so the Swift emit short-circuited in the generic member-call branch BEFORE the bare-identifier tail — that branch dropped the `?` (emitting `onDone()`, invoking a nil closure at runtime); fixed to mirror the tail's optional lowering. Kotlin routes both callee shapes through one tail (already correct — this locks the Swift parity). Handler + computed-value shapes proven by real `swiftc -typecheck` + `kotlinc`. Closes the optional-chaining class — no optional shape (member / index / call) warns anymore. **fractional/Double math** — `signal<number>(9.99)` now emits `var price: Double = 9.99`, not `Int`; **`**`/bitwise** operators; **`Math.*`** functions; **`?? ` optional-collapse inference** — the idiomatic optional-consumption shape `opt ?? fallback` (`nums().at(-1) ?? 0`, `.find(…) ?? def`, `data() ?? []`) now infers the NON-optional result type (`Int`, not `Int?`), so consuming it (`String(out())`, arithmetic, a typed position) no longer fails Swift's "value of optional type 'Int?' must be unwrapped". The bug was a JS `??` used on the two inferred types — but `inferType` never returns null, so it ALWAYS kept the LEFT's optional branch; the fix unwraps the left's optional (`unwrapOptionalType`) and falls back to the fallback's type. `.at()` itself already lowered — the SIBLING `?? ` inference was the real bug (root-caused from an `.at()` probe). **`Array.from` / `Array.isArray`** — `Array.from(x)` → Swift `Array(x)` / Kotlin `x.toList()` (shallow copy); `Array.from(x, fn)` → `x.map(fn)` (the map form, lowered via a shared `.map`-rewrite so the callback element-type inference is reused); `Array.isArray(x)` → the literal `true` (a typed source IS statically an array). Both had NO native `Array` member — the generic emit was uncompilable (`no member from` / `Element could not be inferred`, verified). The `Array.from({ length: n }, (_, i) => expr)` numeric-RANGE form NOW lowers → Swift `(0..<n).map { i in expr }` / Kotlin `(0 until n).map { i -> expr }` (index-map form). The always-`undefined` element param can't map to a native value, so a callback that REFERENCES it (guarded by `exprReferencesIdent`), the 1-arg `{ length: n }` form (no callback), and block-body callbacks stay a NAMED build-failing warning (never a silent drop); **`Math.*` computed RETURN-TYPE** — a computed RETURNING a `Math.*` call had no inference case, so it typed `Any` on Swift (`private var pageCount: Any { ceil(…) }`) and a downstream `String(pageCount())` / arithmetic / `page() < pageCount()` failed ("no exact matches in call to initializer" / "cannot convert 'Any' to 'Int'"). Now inferred by JS semantics: `ceil`/`floor`/`round`/`trunc` are INTEGER-VALUED (page counts / indices) → Int, and the Swift emit wraps the Double free-function result `Int(ceil(Double(x)))` so it stays an Int usable in `page < pageCount` and prints "4" not "4.0" (inferring Double — matching the old `ceil(Double(x))` emit — was a HALF-fix, `Int < Double` then failed); `sqrt`/`pow` + the trig/log/exp free functions → Double; `abs` preserves the arg's numeric type; `min`/`max` return the args' common type. `inferMathCall` (infer-type.ts) is the shared inference; Kotlin's `derivedStateOf` infers on its own (and allows Int↔Double comparison) so it needed no change — a realistic paginated DATA-TABLE now compiles end-to-end both targets. **`as` cast + typed-empty array** — TS type-operators in expression position (`x as T`, `x satisfies T`, `x!`) now PARSE (unwrap to the inner expression) instead of hitting the parser's `unsupportedExpr` fallback, which emitted the literal string `""` (so `[] as number[]` — the idiomatic typed-empty seed for a `.reduce` with an ARRAY accumulator — mis-emitted as `""`: Swift failed loudly, Kotlin FALSE-PASSED via `"" + listOf(x)` coercing to a String). An EMPTY array carries no element type, so `[] as T[]` threads the cast's element type onto the array IR → a typed-empty emit (`[Int]()` / `emptyList<Int>()`) + inference `[T]`, so an array-accumulator reduce (`reduce((a, b) => [...a, …], [] as T[])`) compiles + types correctly on both targets. **array-literal spreads** — `[...a, ...b]` / `[...a, 9]` / `[9, ...a]` / `[...a, 9, ...b]` (any spread count / position; merge-arrays + the add-to-list idiom) now lower to a parenthesised native concat — Swift `(a + b)` / `(a + [9])`, Kotlin `(a + b)` / `(a + listOf(9))`, with the `()` so a method on the literal binds to the whole concat (`[...a, ...b].map { … }` → `(a + b).map { … }`). Pre-fix only a single LEADING spread emitted, MULTI-spread wrapped the 2nd arg (`a + [b]` / `a + listOf(b)` → a type error), and nothing was parenthesised (`[...a, 9].length` → `a + [9].count`, binding `.count` to the tail); the add-to-list `set([...items(), x])` happened to work (single leading spread, bare arg) so the bug hid until a 2nd spread or a chained method; **negative-index `.slice`** — `arr.slice(-m)` (last m) / `arr.slice(0, -n)` (drop last n) now lower to the native count-from-the-end methods (Swift `suffix(m)` / `dropLast(n)`, Kotlin `takeLast(m)` / `dropLast(n)`); the existing front-counting slice (`dropFirst`/`prefix` · `drop`/`take`) explicitly bailed on a unary-minus arg so the raw `.slice(-1)` survived → "no member 'slice'". The COMBOS now lower too: `slice(s, -n)` (positive-literal start) → Swift `dropFirst(s).dropLast(n)` / Kotlin `drop(s).dropLast(n)`, and `slice(-m, -n)` → `suffix(m).dropLast(n)` / `takeLast(m).dropLast(n)` (the native ops clamp like JS, so no bounds guard is needed). A NON-literal (variable) start with a negative end can't be proven front-anchored, so it still falls through — an honest follow-up.) **2-param array-method callbacks** — `arr.map((el, idx) => …)` / `arr.forEach((el, idx) => …)` (the index form, ubiquitous for enumeration) lowered the bare 2-arg closure (`{ x, i in … }` / `{ x, i -> … }`) which both targets reject (Swift "expects 1 argument, but 2 were used"; Kotlin "cannot infer type parameter R"); now lowers to the index-aware native variant — Swift `enumerated().map { (idx, el) in … }` / `.forEach`, Kotlin `mapIndexed { idx, el -> … }` / `forEachIndexed`, both **index-FIRST** so the params bind swapped from JS's `(el, idx)`; 1-param callbacks fall through unchanged; **the array PREDICATE methods with a 2-param index callback** — `.filter`/`.some`/`.every`/`.findIndex` `((el, idx) => …)` — completing the family #1934 began: a 2-param arrow is still ONE argument, so the pre-existing `if (args.length === 1)` 1-arg branch fired first and emitted the bare 2-param closure both compilers reject ("expects 1 argument, but 2 were used" / Kotlin "argument type mismatch"); the shared `indexedArrayCallback` gate is now checked BEFORE the 1-arg branch and lowers to the index-aware native form — `.filter` → Swift `enumerated().filter{ (i,x) in … }.map{ $0.element }` / Kotlin `filterIndexed{ i,x -> … }`; `.some` → Swift `enumerated().contains(where:{ (i,x) in … })` / Kotlin `withIndex().any{ (i,x) -> … }`; `.every` → Swift `enumerated().allSatisfy{ (i,x) in … }` / Kotlin `withIndex().all{ (i,x) -> … }`; `.findIndex` → Swift `enumerated().first(where:{ (i,x) in … })?.offset ?? -1` / Kotlin `withIndex().firstOrNull{ (i,x) -> … }?.index ?: -1` (all index-FIRST, params swapped from JS, matching the map/forEach convention; 1-param forms unchanged); **a component-level value-const (`const pageSize = 2` / `const steps = ["a","b","c"]`) referenced from a COMPUTED or a HANDLER** (Swift-only — Kotlin's const `val`, `derivedStateOf` computed and handler lambdas share the Composable body). Two sub-gaps: (a) TYPE — value-consts were never seeded into the inference ctx, so a computed referencing one inferred `Any` and Swift emitted `private var x: Any { … }`, breaking a downstream `String(x())` ("no exact matches in call to initializer"); most visible for a FLOAT const (`const factor = 2.5`) where the binary otherwise types `Int` but the emit is `Double(…) * (2.5)` → "cannot convert Double to Int". Fixed by a persistent `valueConsts` map in `InferenceCtx` (populated in `buildInferenceCtx`, checked in `inferType`'s identifier case). (b) SCOPE — a value-const emits as a body-local `let` in the ViewBuilder, which a `private func` handler AND an inline handler closure both sit OUTSIDE (`if step < steps.length` → "cannot find 'steps' in scope"); fixed by inlining value-consts into handler bodies (the same inline the computed path already uses). A REASSIGNED binding (`let nextId = 1; nextId++`) is excluded from inlining (`collectMutatedComponentVars`) — substituting its initial value would emit the broken `(1) += 1` — so it stays body-local, read by name. A realistic WIZARD (array-const in a computed + two handlers) now compiles both targets. NOTE a realistic paginated DATA-TABLE additionally needs `Math.ceil(…)` to infer a numeric type instead of `Any` (a separate `Math.*`-return-type gap — deferred); **JS truthiness on an OPTIONAL value in a condition** — `const t = todos.find(…)` used as `t ? a : b` / `{t && <X/>}` / `<Show when={t}>` / `if (t)` / `while (t)`, AND the NEGATED `!t` form — now lowers to an explicit `t != nil` / `!t → t == nil` (Swift) and `t != null` / `!t → t == null` (Kotlin) at **every** condition site (the bare optional, and `!optional` itself, were rejected as a non-Bool condition — a clean-parse but uncompilable *silent* mis-emit). The `if`/`while` STATEMENT positions lower any optional condition — inline (`if (todos.find(…))`), component-level (`if (optionalComputed())`), AND **handler-LOCAL** (`const t = …find(…); if (t)`): a handler / function body's `const`/`let` types are now seeded into the infer ctx during statement emission (`seedHandlerLocals`, wired into all THREE statement-body emit paths — inline handlers, named `const onTap` arrow decls, AND computed bodies; the computed-body path was the last hole — a MULTI-computed app emits each computed against a SHARED infer ctx that retains the LAST computed's locals, so a `summary` computed's `const found = todos().find(...)` read as `unknown` and `found ?` stayed un-lowered). A companion fix lowers the find-then-field idiom `opt ? opt.prop : else` to optional-chaining on **BOTH** targets — Swift `(opt?.prop ?? else)`, Kotlin `(opt?.prop ?: else)` (`optionalMemberTernary`, matching any cond structurally-equal to the then-branch's member object — a bare identifier, a computed-READ `selected()`, or a member chain). Neither target narrows the optional in a ternary then-branch the JS way: Swift rejects `opt != nil ? opt.prop : …` ("value of optional type 'T?' must be unwrapped"); Kotlin smart-casts a bare-`val` local but NOT a `selected()` read (a `by remember { derivedStateOf }` DELEGATED property — "smart cast … impossible … delegated property"), the dominant master-detail shape (`const selected = computed(() => items().find(…))`). A third companion resolves the member-ternary's TYPE: member access on `selected()`'s `T | undefined` union missed the field lookup, so `detailQty = computed(() => selected() ? selected().qty : 0)` inferred `Any` and `String(detailQty())` failed ("no exact matches in call to initializer") — `unwrapOptionalType` unwraps the union to its non-nullish branch so the field type resolves (→ `Int`). With all of these, BOTH a **realistic TodoMVC-shape CRUD app** (`signal<Todo[]>`, draft / nextId, find-then-field `summary`, index-callback `labels`, add / toggle / remove handlers, Field / Button) AND a **realistic master-detail app** (a `selected` computed over `.find`, two computed-read detail-field ternaries, a `total` reduce, select / bump handlers) compile end-to-end through real `swiftc -typecheck` AND `kotlinc` (the first realistic multi-feature components proven on both targets). **The optional-truthiness class is now fully closed** — every condition site, both forms, all binding scopes. See the supported-surface tables below for the exact set.) The per-PR validation gate is `swiftc -parse` (syntax-only — it does **not** typecheck) + `kotlinc` against Compose **stubs**, so it cannot catch this class of type-level corruption; the full real-compiler build only runs for the example apps in the **advisory** `native-device` workflow. **Treat native PMTC as demo-quality** (the project self-rates it **66/100**): write components in the restricted declarative style, keep data-structure manipulation in pure-logic helpers, and verify on a real Simulator/Emulator before trusting native output.

## Architecture overview

Pyreon's multi-platform story is built on a **four-layer model**. Code in lower layers is reused unchanged across platforms; code in higher layers gets per-platform implementations behind a shared API.

```text
Layer 4: <NativeIOS> / <NativeAndroid> / <Web>  (escape hatches, opt-in)
Layer 3b: @pyreon/elements                       (web-only rich primitives)
Layer 3a: @pyreon/primitives                     (canonical multi-platform primitives)
Layer 2: useStorage / useRouter / useFetch       (ServiceBackend pattern)
Layer 1: useDebounce / useToggle / ...           (pure-logic hooks, 100% shared)
Layer 0: signal / computed / effect              (reactive core, 100% shared)
```

### Layer 0 — Reactive core (100% shared)

`signal()`, `computed()`, `effect()`, `batch()`, `onCleanup()` — these are the same on every platform. PMTC maps them to `@State` / `@Observable` on iOS and `mutableStateOf` / `derivedStateOf` on Android. On web they're native Pyreon. An `effect()` in a component body runs when the view appears and again when something it reads while it runs changes, also inside the functions it calls — `.onAppear` + `.onChange(of:)` on iOS, a keyed `DisposableEffect` on Android; see the declarations table below for the exact re-run rule.

### Layer 1 — Pure-logic hooks (100% shared)

Custom hooks composed entirely of signals + business logic. `useDebounce`, `useToggle`, `usePrevious`, `useControllableState` — no DOM, no platform APIs. They work identically on every target.

### Layer 2 — Platform-abstracted services

Services with a shared API surface + per-platform implementation. Established by `@pyreon/storage`:

```ts
// Same code on all three platforms
import { useStorage } from '@pyreon/storage'
const todos = useStorage<Todo[]>('todos', [])
```

Behind the scenes:

- **Web**: backed by `localStorage` via `@pyreon/storage`
- **iOS**: backed by UserDefaults via `@PyreonAppStorage` (from `@pyreon/native-runtime-swift`)
- **Android**: backed by an in-memory or DataStore backend via `rememberPyreonStorage` (from `@pyreon/native-runtime-kotlin`)

The PMTC compiler rewrites `useStorage<T>('key', default)` to the platform-native one-liner on iOS / Android. On web it stays as the standard `@pyreon/storage` call.

Same pattern extends to: `@pyreon/router` (iOS NavigationStack + Android NavHost runtimes are Phase C), network fetching, permissions, lifecycle hooks.

Sign-in follows it too: `useOidc({ issuer, clientId, redirectUri, nativeRedirectUri })` from `@pyreon/auth` is a web OIDC session in the browser and the native `PyreonOidcAuth` on iOS (`ASWebAuthenticationSession`) and Android (Custom Tab), with PKCE, ID-token verification and a Keychain / Keystore-backed session — the same members and the same status and error strings on all three targets. Setup and a live sign-in demo: [Auth](/docs/auth#native-ios-and-android).

### Layer 3 — UI primitives (the architectural fork)

Two separate primitive layers serve different needs:

#### Layer 3a: `@pyreon/primitives` — canonical multi-platform

The cross-platform vocabulary. 22 canonical primitives, documented one by one on the [primitives page](/docs/primitives), designed for **fundamentally the easiest DX** across all three targets:

| Category | Primitives |
|----------|-----------|
| Layout | `<Stack>`, `<Inline>`, `<Layer>`, `<Scroll>`, `<Spacer>` |
| Content | `<Text>`, `<Heading>`, `<Image>`, `<Audio>`, `<Video>`, `<Icon>` |
| Interaction | `<Button>`, `<Press>`, `<Link>`, `<Gesture>` |
| Drawing | `<Canvas>` (+ `CanvasRect`, `CanvasCircle`, `CanvasLine`, `CanvasPath`, `CanvasText`) |
| Input | `<Field>`, `<Toggle>`, `<Select>`, `<Modal>` |
| Navigation | `<Tabs>` (with its `<Tab>` entries), `<Split>` |
| Animation (not in the 22) | `<Transition>`, `<TransitionGroup>` |
| Web content (not in the 22) | `<WebView>` |
| Control flow | **Lowers to native:** `<For>`, `<Show>`, `<Suspense>`, `<ErrorBoundary>` (verified against the Swift stub type-check). **Does NOT:** `<Switch>`/`<Match>`, `<Dynamic>`, `<Portal>` — and `<Index>` — which fall through to the generic component emit and reproduce the tag verbatim (`Switch { Match(when:) { … } }`), so the native build fails with "cannot find 'Switch' in scope". Each now WARNS at compile time with a concrete alternative (nested `<Show>`; `<Modal>`; `<For each by>`). This row previously listed all eight as supported, which is how four of them stayed silently broken |

Designed for cross-platform from scratch. Semantic names (`<Stack>` not `<View>` / `<VStack>` / `<div>`). One canonical event name per concept (`onPress` everywhere). Tokens-first styling (`padding={4}` resolves via theme).

#### Layer 3b: `@pyreon/elements` — web-only rich

The existing web primitive layer (`Element`, `Text`, `List`, `Overlay`, `Portal`). Built on rocketstyle + styler + unistyle — rich responsive props, extendCss, full DOM-coupled styling. On native, `Element` lowers to `Stack` and `Text` to `Text`, `styled(Prim)` and rocketstyle chains over a primitive lower, `coolgrid` and `<PyreonUI>` lower, while `Overlay`, `Portal` and `List` slots stay web-only and warn per construct. See the [tier table](/docs/multiplatform-libraries).

Cross-platform apps build on `@pyreon/primitives`. Apps that want rocketstyle's richer styling use `@pyreon/elements`, and the parts listed above still lower to native. The two coexist — no naming collision because imports are explicit.

### Layer 4 — Platform escape hatches

Two different escape hatches, for two different problems. Reach for the right one:

**1. Per-platform BRANCHING — `<NativeIOS>` / `<NativeAndroid>` / `<Web>`.** When one target needs a different *arrangement of canonical primitives* than another:

```tsx
<NativeIOS>
  {/* Rendered on iOS; Compose + web targets render nothing here */}
  <Stack gap="md"><Text>iOS-specific layout</Text></Stack>
</NativeIOS>
```

Note what this is **not**: the children are ordinary PMTC JSX compiled through the normal canonical-primitive path, so this is a platform **conditional** — it does not let you write raw SwiftUI or Kotlin inline. For that, use the second hatch.

**2. User-defined NATIVE MODULES — `useNativeModule`.** When you need a platform capability the framework does not ship (Bluetooth, ARKit, a payments or analytics SDK, any vendor library). PMTC lowers the call to an instance of a class **you** provide, and passes member calls through verbatim:

```tsx
import { defineNativeModule, useNativeModule } from '@pyreon/primitives'

type Bluetooth = {
  isSupported(): boolean
  connect(id: string): Promise<boolean>
}

// The WEB implementation — native targets never run this.
defineNativeModule<Bluetooth>('Bluetooth', {
  isSupported: () => 'bluetooth' in navigator,
  connect: async (id) => { /* Web Bluetooth */ return true },
})

function Pairing() {
  const bt = useNativeModule<Bluetooth>('Bluetooth')
  //  iOS     → @State private var bt = Bluetooth()
  //  Android → val btCtx = LocalContext.current
  //            val bt = remember { Bluetooth(btCtx) }
  return <Button onPress={() => { void bt.connect('cuff') }}>Connect</Button>
}
```

You supply the platform halves as ordinary app code:

```swift
// ios/Bluetooth.swift — a no-argument initialiser; @Observable if its state drives the view
final class Bluetooth {
  func isSupported() -> Bool { true }
  func connect(_ id: String) async -> Bool { /* CoreBluetooth */ true }
}
```

```kotlin
// Android — a SINGLE Context parameter (the emit injects LocalContext.current).
// Declare it in the package the generated sources use (your `--kotlin-package`),
// so the emit's unqualified reference resolves.
class Bluetooth(private val context: Context) {
  fun isSupported(): Boolean = true
  suspend fun connect(id: String): Boolean = true
}
```

The contract is small and checked by the platform compiler, not by PMTC: the **class name** matches the string, the **initialiser** matches the shape above, and **method names/arities** match what the shared source calls. A mismatch is a normal `swiftc` / `kotlinc` error in your own build. `await bt.connect(id)` works with no extra machinery — an awaited module method rides the same async lowering the built-in services use.

Because the module name is emitted verbatim as a native type name and PMTC resolves one file at a time, it must be a **string literal at the call site** (not an imported constant) and a valid identifier; anything else skips the declaration with a warning that says why, and native code that still reads it stops the build.

> **Why this matters.** Before this hatch existed, platform services were recognised by hard-coded hook name inside the compiler, so *every* new capability required a framework PR — an app that needed Bluetooth simply had no path. `useNativeModule` is what makes the platform layer extensible by applications. Device-proven: the counter reference app renders a value produced by an app-provided `DeviceInfo` class on both iOS and Android.

## Canonical primitive vocabulary (Layer 3a)

### Layout

| Primitive | Web | iOS | Android |
|-----------|-----|-----|---------|
| `<Stack direction?="column"\|"row" gap? align? justify?>` | `<div style="display:flex">` | `VStack` / `HStack` | `Column` / `Row` |
| `<Inline gap?>` (sugar for `<Stack direction="row">`) | flex row | `HStack` | `Row` |
| `<Layer>` (z-stack) | `position:relative` + abs | `ZStack` | `Box` |
| `<Scroll axis?>` | `overflow:auto` | `ScrollView` | `Column(verticalScroll)` |
| `<Spacer />` | `flex:1` | `Spacer()` | `Spacer(weight=1)` |

#### `<For>` inside `<Stack>` behaves differently per target

A `<For>` lowers to Compose's `LazyColumn`, which scrolls on its own axis and
renders lazily. Inside `<Scroll>` that is exactly right and the targets agree —
SwiftUI gets `ScrollView { LazyVStack { ForEach } }`, Compose gets a bare
`LazyColumn` (the wrapper is dropped there deliberately: nesting a lazy list
inside `Column(Modifier.verticalScroll())` throws at measure time).

Inside a plain `<Stack>` they diverge:

| | Emit | Behaviour |
|---|---|---|
| iOS | `VStack { ForEach }` | fixed, eager |
| Android | `Column { LazyColumn { items } }` | scrolls, lazy |

For a short list this is not observable — a `LazyColumn` shorter than its
viewport does not scroll. It becomes visible with a long one: Android scrolls
where iOS clips, and iOS materialises every row where Android does not.

**Use `<Scroll>` when the list should scroll.** That is the primitive both
targets agree on. `<Stack>` is a layout box, not a scroller, and the compiler
does not warn here on purpose: the shape is ordinary and usually harmless, and
a warning on every list would be noise.

**A scroller inside an unbounded scroller is named.** Compose requires a
scrollable to be measured with a bounded maximum along its own axis; otherwise
it throws an `IllegalStateException` at measure time ("measured with an
infinity maximum height"). Two things leave that maximum unbounded: the content
of a `<Scroll>` that keeps its scroll modifier (it has more than a lone `<For>`),
along its axis, and each row of a `<For>` (a `LazyColumn` item), vertically.
So a `<For>` or a vertical `<Scroll>` inside either crashes, and so does a
horizontal `<Scroll>` inside a horizontal one. A scroller of the OTHER axis is
fine: a horizontal carousel inside a list row or a vertical page is the
ordinary layout, and is not named.

An element in between bounds the inner scroller when the emit gives it a
definite maximum on that axis: `style={{ height: 240 }}` or `maxHeight` for
vertical, `width` / `maxWidth` for horizontal, in every branch of a conditional
style. A percentage, `minHeight` or a `height` prop on a `<Stack>` lowers to no
native size and bounds nothing. A `<Scroll>`'s own `height` does not bound that
`<Scroll>` (its scroll modifier comes first in the chain); put it on a `<Stack>`
around it. It does bound the `<Scroll>`'s content: the size sits inside the
scroll modifier, so a `<For>` among the children of a `<Scroll style={{ height: 300 }}>`
is measured with a finite height and is not named. The content of a `<Modal open>` (a `Dialog`, a window of its own)
is bounded. An eager list (`<List>` from `@pyreon/elements`) is not a scroller.

`check` names the shape wherever the inner scroller sits: a nested element, a
render-prop callback (`<Data>{(list) => <For …/>}</Data>`, `Data` in the same file), a conditional, a
slot, or a same-file component or view helper that renders one (a helper
wherever it is called, or passed by reference as a render prop), judged by the
same rule as the inline shape (#4970). Content you pass into a same-file
component (`children`, a view slot, a render prop) is judged inside the frames
that component puts around it: a list passed to a wrapper that caps its
children's height is fine, and a list passed to a wrapper that renders its
children inside its own `<Scroll>` is named. The fix it suggests depends on the shape:
a list in a `<Scroll>` gets a `<Scroll>` of its own (or a fixed height); a list
in a `<For>` row gets a fixed height, or `<List>` to lay its rows out without a
lazy list. Content you pass into a component from ANOTHER file is judged as
before (its frames are not known here): a `<For>` reached through the JSX
children of a `<Scroll>` with other children is named, even when that component
caps its height, and anywhere else (a `<For>` row, a render-prop callback, a
conditional, a horizontal `<Scroll>`) it is not. Not yet seen: a component from
another file that renders a list, and a scroller a plugin emits (the charts data
view).

### Content

| Primitive | Web | iOS | Android |
|-----------|-----|-----|---------|
| `<Text>` | `<span>` | `Text` | `Text` |
| `<Heading level={1\|...6}>` | `<h1>`..`<h6>` | `Text(.font(...))` | `Text(style=...)` |
| `<Image src alt fit?>` | `<img>` | `Image` / `AsyncImage` | `AsyncImage` |
| `<Icon name>` | `<svg>` | `Image(systemName:)` | `Icon` |
| `<Audio src autoPlay? loop? muted? volume? onStatusChange?>` | `<audio>` | `PyreonAudioPlayer(url:…)` (AVFoundation engine, no view) | `PyreonAudioPlayer(url = …)` (Media3 engine, no view) |
| `<Video src autoPlay? loop? muted? onStatusChange?>` | `<video playsinline>` | `PyreonVideoPlayer(url:…)` (AVKit `VideoPlayer` over `AVPlayer`) | `PyreonVideoPlayer(url = …)` (Media3 ExoPlayer in an `AndroidView`) |

### Interaction

| Primitive | Web | iOS | Android |
|-----------|-----|-----|---------|
| `<Button onPress>` (styled CTA) | `<button>` | `Button` | `Button` |
| `<Press onPress>` (un-styled wrapper) | `<div onClick role=button>` | `Button { }` no chrome | `Box(clickable)` |
| `<Link to external?>` (router-agnostic) | `<a href>` + SPA-nav when `init({ navigate })` is wired | `PyreonLink(to) { … }` (pushes on the native router) | `Box(clickable + navigate)` |
| `<Gesture onPan onPinch onRotate>` (continuous gestures; cumulative values + `start`/`change`/`end`) | `<div style="touch-action:none">` + pointer events | `PyreonGesture { … }` | `PyreonGesture { … }` |
| `<Canvas width height>` + `CanvasRect` / `CanvasCircle` / `CanvasLine` / `CanvasPath d` / `CanvasText` (vector drawing) | `<div>` + one `<svg>` layer per shape | `PyreonCanvas { PyreonShape(Path) … }` | `PyreonCanvas { PyreonShape(...) … }` (Compose `Canvas`) |

Every primitive also takes `translateX` / `translateY` / `scale` / `rotate`
(reactive): web `transform`, iOS `.offset` / `.scaleEffect` /
`.rotationEffect`, Android `Modifier.offset` / `.scale` / `.rotate`. That is how
gesture values drive content — see [Primitives → Gesture](/docs/primitives#gesture).

### Input

| Primitive | Web | iOS | Android |
|-----------|-----|-----|---------|
| `<Field value onChangeText kind?>` | `<input>` | `TextField` / `SecureField` | `TextField(singleLine = true)` |
| `<Field multiline lines?>` (text area; `lines` = visible rows, default 3; static `multiline`; no `kind`/`onSubmit`) | `<textarea rows>` | `TextField(axis: .vertical)` + `.lineLimit(lines, reservesSpace: true)` | `TextField(singleLine = false, minLines = lines, maxLines = lines)` |
| `<Field kind="date" \| "time" \| "datetime" min? max?>` | `<input type=date \| time \| datetime-local>` | `DatePicker` | Material 3 date / time picker dialogs |
| `<Toggle value onChange>` | `<input type=checkbox>` | `Toggle` | `Switch` |
| `<Select value options onChange placeholder? disabled?>` (`options: { value, label, disabled? }[]`; `''` = nothing selected) | `<select>` + a disabled empty `<option>` (the placeholder) | `PyreonSelect` — a menu-style `Picker` | `PyreonSelect` — a Material 3 `ExposedDropdownMenuBox` |
| `<Modal open onClose>` | `<dialog>` | `.sheet(isPresented:)` | `Dialog` |

## Event model

One canonical event name per concept; the compiler maps it to the platform-native handler:

| Concept | Pyreon canonical | Web | iOS | Android |
|---------|------------------|-----|-----|---------|
| Tap | `onPress` | `onClick` | `action:` | `onClick =` |
| Long press | `onLongPress` | polyfill | `.onLongPressGesture` | `combinedClickable(onLongClick)` |
| Swipe | `onSwipeLeft` / `onSwipeRight` | pointer-delta polyfill | `.highPriorityGesture(DragGesture)` | `pointerInput { detectHorizontalDragGestures }` |
| Pan / pinch / rotate | `<Gesture onPan onPinch onRotate>` | pointer events, `touch-action: none` | simultaneous `DragGesture` / `MagnifyGesture` / `RotateGesture` | one `pointerInput` loop (`calculatePan` / `calculateZoom` / `calculateRotation`) |
| Text change | `onChangeText` | `onInput` | text binding | `onValueChange` |
| Submit | `onSubmit` | form `onSubmit` | `.onSubmit { }` | `keyboardActions onDone` |
| Focus / blur | `onFocus` / `onBlur` | same | `.focused()` | `onFocusChanged` |
| Appear / disappear | `onAppear` / `onDisappear` | `IntersectionObserver` | `.onAppear` | `LaunchedEffect` |

Hover events are deferred (mobile platforms don't have hover).

Handlers may be **multi-statement** — `onPress={() => { a.set(1); b.set(2) }}` emits every statement (including `if` blocks) into the native closure on both targets. (Earlier the compiler silently kept only the first statement.) A single-expression handler (`onPress={() => a.set(1)}`) keeps the compact one-line form.

A handler can be any expression that gives a function: `onPress={save}`, `onPress={auth.signOut}`, `onPress={cart.store.add}`, a name bound to one of them (`const { signOut } = auth`), `onPress={props.onGo ?? close}` or `onPress={isNew ? create : update}`. The last two are decided when the user presses. The web decides them once, when the component is created, so a handler chosen by a signal has a warning: choose inside it, `onPress={() => (isNew() ? create() : update())}`.

## Style system (v1)

**Tokens-first.** No raw pixels in cross-platform code.

| Prop | Type | Resolves to |
|------|------|-------------|
| `padding`, `margin`, `gap` | `number` (theme.space index) OR `"sm" \| "md" \| "lg"` | Web: inline `style` px; iOS: `.padding()`; Android: `Modifier.padding()` |
| `color` | `"text" \| "surface" \| "primary" \| ...` (theme key) | Per-platform color resolution |
| `background` | theme key | Per-platform background |
| `align` | `"start" \| "center" \| "end"` | Per-platform alignment |
| `justify` | `"start" \| "center" \| "end" \| "between"` | Per-platform main-axis |
| `radius` | `"none" \| "sm" \| "md" \| "lg" \| "full"` | Per-platform corner radius |

**No responsive props in v1.** Web has media queries, iOS has size classes, Android has configuration changes — unifying these as per-primitive responsive *props* is a multi-week design problem deferred to a future arc. Apps that need responsive web layouts use `@pyreon/elements` directly (it has full responsive prop support). The one adaptive primitive that HAS landed is the `useSizeClass()` READ hook (M2.2) — a single `'compact' | 'regular'` signal that lowers to iOS `@Environment(\.horizontalSizeClass)` / Android `LocalConfiguration` width / web `matchMedia` — so shared code can branch on width today; the size-class-driven *layout* primitive (Stack↔Inline) is the M2.2b follow-up.

**No animation primitives in v1.** Same reasoning.

**Escape hatch.** `<NativeIOS style={...}>` / `<Web className="...">` for per-platform overrides when the canonical style system doesn't reach.

### Inline `style={{ … }}` on a canonical primitive

A raw inline style — `<Stack style={{ padding: 16, backgroundColor: '#2563eb', borderRadius: 8 }}>` — now **lowers to native modifiers** on both targets (it was silently dropped before — no reader, no warning). This is the CSS-in-JS *connector core*: one flat CSS-in-JS object → SwiftUI `.modifier()` / Compose `Modifier.x()` from a single source, applied at the same cross-cutting seam as the token props above, so it reaches every primitive.

| Inline CSS (camelCase) | iOS | Android |
|------|-----|---------|
| `padding` (number, `'8px 16px'` shorthand), `paddingTop/Right/Bottom/Left`, `paddingX`/`paddingY` (`paddingHorizontal`/`paddingVertical`) | `.padding(…)` | `Modifier.padding(…)` |
| `backgroundColor` / `background` | `.background(Color(…))` | `.background(Color(0x…))` |
| `borderRadius` | `.cornerRadius(n)` | `.clip(RoundedCornerShape(n.dp))` |
| `borderWidth`+`borderColor`, or `border` shorthand (`'1px solid #ccc'`) | `.overlay(RoundedRectangle(cornerRadius: r).stroke(…))` | `.border(BorderStroke(…), RoundedCornerShape(r.dp))` |
| `opacity` | `.opacity(n)` | `.alpha(nf)` |
| `width`, `height` | `.frame(width:/height:)` | `.width(n.dp)` / `.height(n.dp)` |
| `minWidth`/`maxWidth`/`minHeight`/`maxHeight` | one combined `.frame(minWidth:…, maxHeight:…)` | `.widthIn(min=,max=)` / `.heightIn(…)` |
| `aspectRatio` (number or `'16 / 9'`) | `.aspectRatio(r, contentMode: .fit)` | `.aspectRatio(rf)` |
| `color` | `.foregroundColor(Color(…))` | *warns* — set on `<Text>` / `LocalContentColor`, not a Modifier |

Colors accept `#hex` / `#rgb` / `#rrggbbaa` / `rgb()` / `rgba()` (alpha carried through); dimensions accept a unitless number or `"Npx"`. The chain order is idiomatic per target (SwiftUI `.padding().background().cornerRadius()`; Compose `.clip().background().padding()` — clip-first so the fill is rounded). The token props (`padding`/`paddingX`/`paddingY`, `background`, `radius`) are the innermost layer on both targets, inside the `style` modifiers, so a token padding sits inside a `style` background on iOS, Android and the web alike.

**Web-only declarations are stripped with no warning** — `cursor`, `userSelect`, `pointerEvents`, `transition`, `outline`, `appearance`, … are a correct no-op on a touch target. **Any other property is dropped with a NAMED warning** (`margin`, `boxShadow`, `border`, `flex`, `transform`, positioning, `font*`, … — nothing vanishes silently), pointing at the canonical prop or a Layer-4 adapter.

**Reactive `style={cond ? {A} : {B}}` lowers too.** A ternary of two object literals lowers each *shared* property to a **reactive conditional-value modifier** — `.background(active ? A : B)` on iOS, `.background(if (active) A else B)` on Android. Because `cond` reads a signal (→ SwiftUI `@State` / Compose `mutableStateOf`), the style **flips on state change with no extra machinery** — the exact reactive mechanism the canonical-prop ternary emit already ships and the counter example device-proves (tap → re-render). This is the plan's make-or-break "dynamic resolution → reactive emit", proven on a primitive's own inline style before it rides on rocketstyle's dimension props.

- A border set in EVERY branch (`borderWidth` + `borderColor`, or the `border` shorthand) folds piecewise: width, colour and corner radius each become one conditional value (`.stroke(cond ? A : B, lineWidth: 1)` / `BorderStroke(1.dp, if (cond) A else B)`). A padding box folds side by side when every branch sets the same sides (`padding: '10px 14px'` in both), so a per-side or per-axis padding flips too. A value equal in every branch stays a plain value.
- A property present in only ONE branch (asymmetric), a padding box whose branches set different sides (`padding: 4` vs `paddingTop: 8`), and `minWidth`/`maxWidth`/`minHeight`/`maxHeight` can't fold into one conditional value — they're emitted from the first branch statically **with a named warning** (never a silent drop). Give both branches the same property with two literal values for a reactive flip.
- A NESTED ternary whose every leaf is an object literal (`style={a() ? (b() ? {…} : {…}) : {…}}`) lowers the same way, one nested conditional value per property.
- Still out of scope (warned, not silently dropped): a non-ternary dynamic style (`style={obj}`, `cond && {A}`) and any *non-literal field value* (`style={{ padding: n() }}`).

Both the static and dynamic emits are toolchain-validated (`swiftc -typecheck` against the real SwiftUI SDK + `kotlinc` against the Compose stubs) — the dual-toolchain gate is what caught a Kotlin float-suffix bug (`.alpha((if (c) 1 else 0.7)f)` → invalid; fixed to `1f`/`0.7f` per branch).

### `styled(Prim)` components lower too

The connector reaches *component-level* styling, not just inline `style`. A `styled()` wrapping a **canonical primitive** —

```tsx
const Card = styled(Stack)`
  background: #2563eb;
  padding: 16px;
  border-radius: 8px;
`
// <Card><Text>Hi</Text></Card>
```

— lowers each `<Card>` use-site to `<Stack>` with the captured CSS injected as a `style`, so **the whole inline-style connector lowers it unchanged**: `VStack{…}.padding(16).background(…).cornerRadius(8)` on iOS, `Column(Modifier.clip(…).background(…).padding(…))` on Android. kebab-case CSS is normalized to the connector's keys (`border-radius` → `borderRadius`); use-site children/props (`gap`, `onPress`, …) are preserved.

`styled(Prim)` is a **real styler pattern** (`styled`'s tag is `string | ComponentFn`) — it's this component-lowering foundation that rocketstyle's dimension resolution builds on. **Scope (v1):** only `styled(<canonical primitive>)` lowers — `styled('div')` / `styled(NonPrimitive)` warn (no native primitive); a template interpolation that is a **theme token** (`${(p) => p.theme.color.primary}`) is [resolved](#theme-token-resolution) to its value, while any other (a runtime expression) warns + drops; a use-site inline `style` on a styled component is a v1 gap. Both emits are toolchain-validated.

### `rocketstyle` multi-dimensional resolution

The architecture is **per-package native frontends over a shared backend**: each ui-system package owns a module that lowers *its* constructs to a style-object IR, which the connector (the shared backend) lowers to native — mirroring how the runtimes compose. The `rocketstyle-native` frontend is the first non-styler one.

A rocketstyle component over a canonical-primitive base —

```tsx
const Btn = rocketstyle()({ name: 'Btn', component: Stack })
  .theme(() => ({ padding: '8px 16px', borderRadius: '8px' }))
  .states({ primary: { backgroundColor: '#2563eb' }, danger: { backgroundColor: '#dc2626' } })
  .sizes({ medium: { padding: '12px' }, large: { padding: '16px' } })
// <Btn state="primary" size="large">
```

— **resolves at compile time**: at each use-site the frontend reads the `state`/`size`/`variant` attrs, merges `base ∪ matched-dims` into ONE style object (the rocketstyle cascade — dims override base), and reuses the `styled` rewrite (→ `<Stack style={merged}>` → connector). So `<Btn state="primary" size="large">` → `VStack{}.padding(16).background(…blue).cornerRadius(8)` (size=large's `padding` overrode the base). This is what makes **user-authored** multiplatform components real: build your own on ui-system over the primitive bases and it lowers — primitives are the compiler's internal native target, not your authoring constraint.

#### Reactive dimension flips

A dimension prop can be **dynamic** — driven by a signal at runtime:

```tsx
function App() {
  const active = signal(false)
  return <Btn state={active() ? 'primary' : 'danger'} size="large">…</Btn>
}
```

`<Btn state={active() ? 'primary' : 'danger'}>` **resolves both branches** (`base ∪ static-dims ∪ each state's set`) into a **ternary style value** handed to the connector's reactive path — so each property that differs across the branches lowers to a **conditional-value modifier**: SwiftUI `.background((active) ? Color(…blue) : Color(…red))`, Compose `.background(if (active) Color(0xFF2563EB) else Color(0xFFDC2626))`. Any **static** dimension (`size="large"`) + the theme merge into **both** branches. This is what makes a native rocketstyle component **reactive** rather than static-only — the runtime state flip re-styles in place, no remount.

**Scope:** a canonical-primitive base (`component: Stack`); static string dimensions (the `useBooleans: false` default) merge into one object; each dynamic dimension (a ternary of two DECLARED dimension values) lowers to a reactive flip, and several at once lower to a nested conditional over their product, so `state` and `size` can both follow signals. Declaration values may be literals OR [theme tokens](#theme-token-resolution) (`backgroundColor: t.color.primary`). A ternary whose branches aren't both declared dimension values → warns + drops. Both emits are toolchain-validated.

#### Dark mode

Dark mode needs **no new mechanism** — it composes from `useColorScheme()` (which lowers to SwiftUI `@Environment(\.colorScheme)` / Compose `isSystemInDarkTheme()` as a reactive `"dark"`/`"light"` string) + the reactive dimension flip above:

```tsx
const Card = rocketstyle()({ name: 'Card', component: Stack })
  .states({ onLight: { backgroundColor: '#ffffff' }, onDark: { backgroundColor: '#111827' } })
function App() {
  const scheme = useColorScheme()
  return <Card state={scheme === 'dark' ? 'onDark' : 'onLight'}>…</Card>
}
```

→ SwiftUI `.background((scheme == "dark") ? Color(…#111827) : Color(…#ffffff))` with `@Environment(\.colorScheme)` injected; Compose `.background(if (scheme == "dark") Color(0xFF111827) else Color(0xFFFFFFFF))`. The system color-scheme flip re-styles in place.

#### Responsive (size class)

CSS pixel breakpoints (`[xs, sm, md, lg]`) don't map to native, but native has a **2-bucket width class** — SwiftUI `@Environment(\.horizontalSizeClass)` (compact/regular), Compose `LocalConfiguration.current.screenWidthDp`. `useSizeClass()` lowers both to a reactive `"compact"`/`"regular"` string, so — same composition as dark mode — a dimension flip gives a real **mobile-vs-expanded** responsive layout that re-flows on rotation / split-screen:

```tsx
const Panel = rocketstyle()({ name: 'Panel', component: Stack })
  .states({ mobile: { padding: '12px' }, expanded: { padding: '32px' } })
function App() {
  const size = useSizeClass()
  return <Panel state={size === 'regular' ? 'expanded' : 'mobile'}>…</Panel>
}
```

→ SwiftUI `.padding((size == "regular") ? 32 : 12)`; Compose `.padding(if (size == "regular") 32 else 12)`. It's two buckets, not per-pixel breakpoints — matching how native size classes actually work.

### Theme-token resolution

The mainline styler/rocketstyle value is a **theme token**, not a literal — `background: ${(t) => t.color.primary}`, `.states({ primary: { backgroundColor: t.color.primary } })`. The `theme-native` frontend resolves such a token **at compile time** to a concrete value the connector lowers (`#hex` colors → `Color(.sRGB, …)` / `Color(0xFF…)`; spacing / radius → numbers).

Resolution is against your app's **own theme**, declared with `defineTheme`:

```tsx
const theme = defineTheme({
  color:   { primary: '#ff3b30', danger: '#dc2626' },
  spacing: { md: 20, lg: 24 },
  radius:  { sm: 6 },
})

const Card = styled(Stack)`
  background: ${(t) => t.color.primary};   /* → your #ff3b30, not a guess */
  padding: ${(t) => t.spacing.md};          /* → 20 */
`
```

`defineTheme({ … })` is a **compile-time declaration** — the compiler parses its literal tokens and drops the declaration from the native output (there is no native `defineTheme`; the runtime helper is identity on web). The parsed theme is merged **over the bundled defaults per entry**, so overriding only `color.primary` keeps every other default token, and a **zero-config app** (no `defineTheme`) resolves standard tokens against the defaults (which mirror `@pyreon/ui-theme` + the primitive defaults). Both the styler `(p) => p.theme.color.primary` (props) and rocketstyle `(t) => t.color.primary` (theme-directly) shapes resolve; group aliases (`colors`/`space`/`borderRadius`), flat and nested paths are accepted.

**Scope (v1):** the `color` / `spacing` / `radius` groups with **literal** leaf values (a native theme must be static — a runtime-computed token can't be baked). An unknown token (`t.color.doesNotExist`) or a non-token interpolation warns + drops.

> **Device-proven (first for the styling track).** The gated counter app carries a
> `rocketstyle()({ component: Text })` badge whose `state` flips with a signal;
> the iOS XCUITest and the Android Compose test both assert it renders and
> re-renders on the flip. Note precisely what that covers: neither harness can
> read a COLOUR, and a missing colour still compiles — so colour *presence* is
> locked by the emit test (`native-text-reactive-color-parity`), while the device
> tests cover what a unit test cannot, that the lowering survives into a real app
> and reacts. Building the Android app additionally proves the Compose
> `Text(color = …)` constructor arg is type-correct.

### Building ui-system components — coverage

You build your **own** components on the ui-system styling frontends (`styled` + `rocketstyle` + theme tokens) — over the canonical primitives **or over `@pyreon/elements`' `Element`** (the base the 67 `@pyreon/ui-components` use). `<Element>` maps to the canonical `<Stack>` (`direction`/`alignX`/`alignY`/`gap` translated), so a `rocketstyle()({ component: Element })` component — the ui-components authoring pattern — lowers to SwiftUI **and** Compose. (PMTC compiles your *source*; an imported pre-built `@pyreon/ui-components` component doesn't lower — re-author the pattern.) The `Element` / `PyreonUI` / `Container` / `Row` / `Col` alias lowerings are **import-source-aware**: a tag is intercepted only when it is imported from its expected `@pyreon` package (`Element`←`@pyreon/elements`, `Container`/`Row`/`Col`←`@pyreon/coolgrid`, `PyreonUI`←`@pyreon/ui-core`), so a same-named **user** component (`import { Row } from './my-components'`) is never mis-lowered as a coolgrid `Row`. All examples are real `swiftc`/`kotlinc`-validated end-to-end:

- **Interactive** — `rocketstyle()({ component: Button })` with theme tokens + a reactive `state={sig() ? 'a' : 'b'}` flip + `disabled` + `onPress` + `size`.
- **Container** — `rocketstyle()({ component: Stack })` (or `Element`) with theme tokens + dark mode (`state={scheme === 'dark' ? 'onDark' : 'onLight'}`).

| Styling feature | iOS + Android | Notes |
| --- | --- | --- |
| `styled(Prim)` component | ✅ | static CSS + theme tokens |
| `@pyreon/elements` `Element` base | ✅ | `<Element>` → `<Stack>` (direction/alignX/alignY/gap); unlocks rocketstyle-over-Element = the ui-components pattern |
| `@pyreon/ui-core` `<PyreonUI>` provider | ✅ | transparent on native (theme is compile-time-resolved, dark mode is a system read) — renders children, so a whole app root lowers |
| `@pyreon/coolgrid` `Container`/`Row`/`Col` | ✅ | Container→vertical Stack, Row→horizontal Stack (raw-px `gap` → scale); Col→a **fractional** span for a literal `size` (SwiftUI iOS-17 `.containerRelativeFrame(.horizontal, count: 12, span: n)`, Compose `Modifier.fillMaxWidth(n/12f)` — same size/12 absolute fraction, partial rows leave the rest empty), else an equal-fill child. Caveats: only a LITERAL integer `size` (responsive/non-literal → equal + warn); assumes 12 columns (custom `columns` on the Row not threaded); SwiftUI is container-relative (≈ the Row when the Container is full-width) + gutter-agnostic |
| `@pyreon/attrs` `attrs({ name, component }).attrs({…})` | ✅ | default-prop HOC — rewrites `<X …use-site>` to `<Base …use-site …defaults>` (use-site wins); literal + theme-token default attrs. **The options-object form is the only one that lowers, because it is the only one the WEB runtime accepts** — `attrs(Base)` throws at mount (``Parameter `component` is missing in params!``). This row previously claimed the bare form was "the documented" one and that both lower; that was wrong in a way worth recording, because a 2026-07 change taught the compiler to accept the bare form on the strength of it. The README and the package manifest have always shown the options object; the belief came from a PROSE shorthand ("attrs(Base) default-prop HOC lowers…", meaning *attrs over a base*) being read as a call signature. The compiler now REFUSES the bare form with a named warning naming the fix — accepting it produced two green native targets and a blank web page, which is the one outcome a multi-target compiler must never produce silently |
| `rocketstyle` static dimensions | ✅ | `state`/`size`/`variant` cascade → one style |
| `rocketstyle` reactive dimension flip | ✅ | `state={sig ? 'a' : 'b'}` → conditional-value modifier. A flip that changes **text colour** works on both targets: SwiftUI takes `.foregroundColor(cond ? A : B)` (a modifier applies to any View), Compose takes `color = if (cond) A else B` as a `Text()` constructor arg (it has no text-colour modifier). Those are different mechanisms, and the Compose side used to DROP a reactive colour with a warning while iOS rendered it — a parity break behind this ✅, since fixed |
| Theme tokens (`defineTheme` + `t.color.…`) | ✅ | resolved to the app's real values at compile time |
| Dark mode | ✅ | `useColorScheme()` + a dimension flip (composition) |
| `disabled` / `onPress` | ✅ | needs an interactive base (`Button`/`Press`), not a layout `Stack` |
| Text typography | ✅ | `fontSize`/`fontWeight`/`color`/`textAlign`/`fontStyle` in a style object on a Text → SwiftUI `.font(.system(size:weight:))`/`.foregroundColor`/`.multilineTextAlignment` modifiers; Compose `Text(fontSize=…, fontWeight=…, …)` constructor args. `<Heading level={1..6}>` still gives the semantic scale |
| Layout (`direction`/`gap`/`align`) | ✅ | via the canonical primitive |
| Responsive (2-bucket) | ✅ | `useSizeClass()` + a dimension flip → compact/regular (mobile vs expanded), re-flows on rotation/split-screen |
| Responsive breakpoint arrays (`[xs,sm,md,lg]`) | ❌ | full CSS pixel breakpoints have no native map — use the 2-bucket size class above |
| `active` / `pressed` pseudo-state | ✅ | an `active: { … }` block on a `Button` or `Press` base → the platform's own press state: iOS a `PyreonPressStyle` ButtonStyle reading `configuration.isPressed` (no drag gesture, so an enclosing ScrollView still scrolls), Android a hoisted `MutableInteractionSource` + `collectIsPressedAsState()` handed to the same `clickable` / `Button`. Blocks cascade like the web's deep merge (a dimension value's plain colour is still beaten by an earlier block's `active`). A property set only while pressed flips back to its CSS initial value (`opacity` 1, background/border transparent, border width 0); one with no fixed initial (`color`, which inherits) is dropped by name. A non-pressable base warns. Android reads the pressed colour off real pixels on device; iOS asserts the tap still fires through the custom style |
| `hover` / `focus` pseudo-states | ❌ | pointer-only — desktop-web semantics; named in a warning rather than dropped as a "non-literal value" |
| CSS animations / `keyframes` | ❌ | web-only ("no animations v1") |
| `@pyreon/elements` Overlay / Portal | ❌ | web-only-rich (Layer 3b) — native uses sheets/dialogs, a separate model |

The ❌ rows are **architectural boundaries**, not tracked bugs — they're bound to the DOM / CSSOM / a pointer model that doesn't exist natively. The ✅ rows are what makes user-authored ui-system components run on iOS + Android + web from one source.

## Per-platform import resolution

The DX-critical question: how does `import { Stack } from '@pyreon/primitives'` resolve on each target?

- **Web**: `@pyreon/primitives` is a real npm package with real implementations. `Stack` is a `ComponentFn` that renders DOM. Standard module resolution.
- **iOS / Android (via PMTC)**: The PMTC compiler INTERCEPTS JSX with `<Stack>` etc. at compile time and emits platform-native code BEFORE the runtime is involved. The import is type-anchor only — the JSX never calls into `@pyreon/primitives`'s runtime.

The common elements (`Stack`, `Inline`, `Text`, `Button`, `Press`, `Field`, `Toggle`, `For`, `Show`, `TransitionGroup`) need no import on any target. Your own components do: only the web build reads `jsxAutoImport.mappings` of `@pyreon/vite-plugin`. Since 0.63 an iOS or Android build stops at an element that is neither imported nor declared. Where a mapping gives a built-in name such as `Stack` to a component of yours, such a build shows the built-in one.

The same source file works on all three targets. The compiler-side handling for each target is different but the developer doesn't see it.

## Migration

`@pyreon/primitives` is a NEW package. Adding it breaks nothing.

Existing PMTC source using SwiftUI-flavored names (`<VStack>`, `<HStack>`, `<TextField>`) continues to work via the existing per-target emit. The TodoMVC migration to canonical vocabulary is Phase E — a deliberate, additive port. After migration is proven, deprecation warnings land on SwiftUI-flavored tags. Removal happens in a major-version bump LATER.

## Current state + roadmap

The 5-phase implementation roadmap:

Foundation rollout (A–E):

| Phase | Scope | Status |
|-------|-------|--------|
| **A** | Architectural foundation: canonical primitives package + web runtimes | ✅ Done — every canonical primitive has a web DOM runtime |
| **B** | PMTC compiler emit for iOS + Android (extends `canonical-primitives.ts` table) | ✅ Done — every canonical primitive emits for iOS (Swift) and Android (Compose) |
| **C** | `@pyreon/native-router-{swift,kotlin}` runtime adapters + routes emit (path + component) | ✅ Done |
| **D** | Web target for PMTC + `examples/native-todomvc/` consuming the shared source | ✅ Done |
| **E** | TodoMVC migration to canonical vocab — closes the cross-platform contract | ✅ Done |

ONE `TodoApp.tsx` source → THREE example apps (web, iOS, Android), all typecheck-clean.

### Beyond the foundation — toward production-grade

The vocabulary is multiplatform; the road to shipping real production apps continues:

| Step | Scope | Status |
|------|-------|--------|
| Real-device CI | Compile the full apps on real Xcode/Gradle (`native-device` workflow), then boot Simulator/Emulator + assert render | 🟡 build gate + iOS XCUITest + Android Compose-instrumented-test landed (opt-in `native-device` label); promote to required once green across nightly runs |
| Router matching | **redirects**, `:param*` splat, `:param?` optional, `*`/`(.*)` whole-route **wildcard 404**, leading/trailing-slash tolerance | ✅ landed (see [Native routing](#native-routing)) |
| Router parity (advanced) | per-route **guards** (`beforeEnter`), **nested routes** (layout-wrapping), `useParams` **destructuring**, loader-data runtime (`useLoaderData`), per-route **loader auto-emit**, **global** `beforeEach`/`afterEach` guards, **throw-redirect** pattern | ✅ guards, nested routes, `useParams` destructure, `loaderData`/`useLoaderData` runtime, **global guards** (#1108), **`router.redirect()` re-entry-safe throw-pattern** (#1109), and **per-route `loader` auto-emit** (v1 — zero-param expression-body loaders; see note) all landed |
| Data + forms | `useFetch` / `useForm` / `usePermissions` / `useOnline` / `useClipboard` / `useColorScheme` as per-service native runtime ports (runtime + emit) | ✅ six hooks landed — **`useForm` v2 is device-proven** (validators + runtime Field bindings + submit gating; the tasks login's error-path smoke); **`useFetch` is device-proven end-to-end** (the tasks Quotes screen fetches + decodes + renders a real HTTP fixture on the CI Simulator/Emulator; web runs the same call through `@pyreon/hooks`); `usePermissions` incl. web-parity `can.not`; `useOnline`; `useClipboard`; **`useColorScheme` emit-only (no runtime port) but now DEVICE-PROVEN (dark mode, M2.5 — the counter renders `Theme: {colorScheme}` and its iOS XCUITest asserts "Theme: light"/"Theme: dark" track the live Simulator appearance)**. `useValidation` planned |
| Compiler diagnostics | Surface silent-drop shapes as parser warnings instead of failing-silent at runtime | ✅ Round-1 (#1094 — `Icon`/`Image`/`Link` missing required props) + Round-2 (#1099 — `Press` without `onPress`, `Link prefetch={…}` on native, `Stack/Inline/Layer align="<typo>"`) landed; both routes ship as `result.warnings`, emit shape unchanged. Round-3 replaces the hand-maintained required-prop LIST with an outcome check at the generic-emit bail: any canonical primitive reaching generic emit warns, because that emit writes a constructor call for a type neither target has. The list had been missing `<Field>` without `onChangeText`, `<Toggle>` without `onChange` and `<Modal>` without `open` — all three uncompilable, all three silent. The guard is locked against BOTH real toolchains as an equivalence (it fires iff the emit does not build), so it cannot drift into noise or into a false sense of safety |
| Lifecycle | `<Transition>` + `<TransitionGroup>` (landed); `<Suspense>` / `<ErrorBoundary>` (real semantics, Phase 2); `<KeepAlive>` | ✅ transitions + **real `<Suspense>` / `<ErrorBoundary>`** — both compile to an INLINE conditional in the component body (Swift `Group { if <pending/errored> { fallback } else { children } }`, Kotlin `if (…) { … } else { … }`) reading every `useFetch` container's `isPending` / `error` in that component: Suspense shows its fallback until the fetched data settles, ErrorBoundary swaps to its fallback when a container rejects (the realistic native error surface — SwiftUI/Compose have no try/catch around view construction). The read is inline (not passed to a wrapper) so SwiftUI Observation / Compose recomposition tracks it; on iOS the body wraps in a concrete `ZStack` so the fetch `.task` attaches to a stable host (a transparent `Group` makes SwiftUI cancel+restart the task on every flip → the fetch never settles). Device-proven (the tasks Lifecycle screen: good-fetch content + a deliberately-failing fetch's ErrorBoundary fallback both render on a real Simulator). `<KeepAlive>` stays a graceful pass-through (cache semantics inert; the hardest of the three). |
| DX | `pyreon new --native` scaffold (without the CLI installed: `npx @pyreon/create-multiplatform`) (✅), asset pipeline | 🟡 scaffold landed **and produces buildable, launchable native apps end-to-end** — the four `@pyreon/native-*` runtimes wire in as SPM (iOS) / Gradle `srcDir` (Android) deps so the emitted `import PyreonRuntime` / `com.pyreon.runtime.*` resolve; proven scaffold → emit → `gradle assembleDebug` / `xcodebuild` → install → **launch (RUNNING)** on both an Android emulator and an iOS Simulator (#1570, which fixed eight project-wiring bugs a real local build surfaced that compile-only validation could not — web-entry-skip, `--kotlin-package`, serialization-plugin version, `ComponentActivity`, SPM `../` paths, source-path nesting, `App.swift` collision, `SwiftUI.App` shadow). **image asset pipeline landed** (`pyreon-native assets` — the shared `assets/` dir materializes to `Assets.xcassets` / `res/drawable-*` density buckets / `public/assets`, and `<Image src="name.png">` dispatches bundled-vs-remote per target; device-proven via the tasks branded header); SF-Symbols/Material icon mapping + fonts are the next arc |

> **Loader auto-emit — v1 landed (zero-param, expression-body).** A
> route's `loader: () => <expr>` now compiles to a runtime
> `PyreonRouteLoader` host wrapping the route's component: its `.task`
> (SwiftUI) / `LaunchedEffect` (Compose) fires the loader ONCE on the
> route's appear and stores the result via `router.setLoaderData(<active
> path>, …)`, where the already-shipped `useLoaderData<T>()` reads it
> (keyed by the runtime active ROUTE path with the query dropped — the
> web's default loader key — so it matches for both literal and `:param`
> routes and a query-only navigation such as a `useUrlState` write neither
> re-runs the loader nor hides the route; the home route keys by its
> literal path). The store is guarded (`loaderData[path] == nil`) so
> re-renders never re-run it. Realistic native loader bodies are **signal
> / store reads** (`() => globalCache()`) and **sync expressions**
> (`() => buildInitialData()`); both emit correctly.
>
> **Still deferred** (each leaves `loader` undefined + WARNS, so the route
> renders with no loader rather than mis-emitting): a **param-using**
> loader (`(ctx) => fetchUser(ctx.params.id)` — `ctx` has no value source
> in the load closure yet), a **block-body** loader (`() => { … }` — needs
> statement emit), and a truly-**async** body (`async () => await
> fetch(…)` — no `await` lowering / typed-decode generic, the `useFetch<T>`
> territory). `ctx.params` threading + async-loader decode are the next
> arc; until then, fetch-style loaders populate `loaderData` from native
> code (or via a `useFetch` container) as before.

## Production capability matrix (weighted, rung-labeled)

**This table is the denominator for every "N% of usages" claim.** Real
mobile/tablet apps decompose into the weighted usage categories below
(weights = editorial judgment of a typical app's surface, documented so
they can be argued with). Each row states its **verification rung** —
**R1** emit · **R2** `swiftc`/`kotlinc` typecheck · **R3** unit/spec ·
**R4** local simulator/emulator build+run · **R5** the nightly device
gate (XCUITest + Compose `connectedCheck`) — and the **fraction of the
category with an ASSERTED behavior at R4+** (exercised-but-never-asserted
counts as 0; strictness is the point). Coverage numbers are recomputed
whenever a row changes — and GATED: `scripts/check-multiplatform-matrix.ts`
(validate-fast + the CI Fast Gates job) recomputes Σ(weight × fraction)
from this table and fails when the headline disagrees. Edit the table,
then run the gate; never hand-edit the headline to a number the table
does not produce.

| Category | Weight | R4+ fraction | Rung + evidence |
| --- | --- | --- | --- |
| Core UI & layout (16 non-media primitives) | 10 | 1.0 | R4 — Stack/Text/Button/Field/Press/List/Image/Icon asserted across the device apps, and **Modal/Toggle/Scroll/Link are now individually device-asserted** (the four this row previously named as gaps). Toggle flips an observable text, Modal presents + dismisses a sheet body, Scroll's container is queryable with its child still individually queryable, and Link navigates through `PyreonLink` in native-router-demo/ios. Two of the four were BLOCKED by emit bugs only a device could surface: `<Modal>` anchored `.sheet` to `EmptyView()`, which contributes nothing to the render tree, so the sheet NEVER presented on iOS (valid Swift, typechecked clean — invisible below R4); and `<Link>` is a special-case emitter that returned before the generic modifier tail, so `data-testid` never became `.accessibilityIdentifier` and the element was unqueryable, i.e. structurally unassertable. **The Android halves are now device-asserted too** (Compose instrumented tests, local pixel_6 emulator pass + the nightly gate): the Switch click flips the derived state text, the Dialog body exists only between open and close (composed inside `if (open)` — no anchoring requirement, so the Kotlin Modal emit was already correct where the SwiftUI one was not), the Scroll container exposes a LIVE scroll action in the semantics tree (`hasScrollAction` — a dropped `verticalScroll` modifier is visible) with its child individually queryable, and `PyreonLink`'s tagged Box click navigates home → about. Closing them surfaced the THIRD emit bug in this row: `emitKotlinToggle` dropped `data-testid` (a special-case emitter returning before the generic modifier tail — the exact `<Link>` class in its Toggle sibling; the Swift half chained its modifiers), so the Switch was unselectable by `onNodeWithTag` at all. Fixed + device-bisect-verified (reverted emit → `could not find … TestTag = 'core-toggle'` / `'home-link-about'`; restored → 19/19 + 4/4). **`Layer`/`Spacer`/`Heading` are now behaviourally device-asserted on BOTH platforms too** — by GEOMETRY, not existence (they live in native-router-demo, whose home screen holds everything in the first screenful; the counter's overflowing non-scrollable column measures past-the-fold children at ZERO height on Compose, making vertical geometry unassertable there — an empirically-confirmed Compose measure fact, not a test convenience): Heading's glyph box is measurably TALLER than a body-size Text (the level→font/typography lowering is the only source of that delta), Spacer pushes its Inline siblings to the row's edges (gap > 100pt/dp; a dropped Spacer leaves them adjacent), and Layer's children OVERLAP (frame/bounds intersection — a linear-container mis-emit lays them out disjoint). Behaviourally bisect-verified on BOTH platforms in one cycle: swapping Heading→Text, dropping the Spacer, and Layer→Stack in the shared source fails exactly those three tests on iOS AND Android; restored → router-demo 7/7 both platforms. **`<Select>` (#3980) is device-asserted on both from the start**: an option is chosen through the real menu `Picker` (iOS) / Material 3 exposed dropdown (Android) and reaches `onChange`, a signal write moves the control, a disabled option is listed but not enabled, and replacing the options with a list that lacks the value shows the placeholder while the signal keeps it. The row's fraction is 1.0: every one of the 16 non-media canonical primitives (all 18 except `<Video>` and `<Audio>`, which the Media row scores) now has a dedicated behavioural device assertion |
| Lists & keyed rendering | 8 | 0.95 | R5 — todomvc list mutations asserted. **10,000-row list device-proven on both platforms** (router-demo BigListPage, `<Scroll><For>` over `Array.from({length:10000},…)`): creation at scale (Row 0 renders inside the timeout — an eager build hangs), LAZINESS (a deep row is NOT in the semantics/a11y tree at launch: iOS's LazyVStack wrap + Android's LazyColumn compose only visible rows; an eager ForEach-in-ScrollView materializes all 10k), and reachability (Android `performScrollToNode` drives the LazyColumn all the way to Row 9999; iOS asserts scroll advances — XCUITest has no deep-jump primitive, disclosed). Building the page found + fixed a REAL emitter bug: the `Array.from` range-map lowering never seeded its index param into the emit-time inference ctx, so the object-literal record bailed struct synthesis and emitted a labelled TUPLE — uncompilable on BOTH targets (Swift tuple key paths break `ForEach(id:\.id)`; Kotlin named-tuple syntax doesn't exist) while the emit-only probe was green (the wrong-transform-masks class). AND the Android device run caught a SECOND real emitter bug the compile gates structurally cannot see: a `data-testid` on the `<Scroll>` bailed the lazyOnly unwrap, silently emitting `Column(verticalScroll){LazyColumn}` — the documented MEASURE-time IllegalStateException — now fixed by keeping the wrapper's layout WITHOUT the scroll modifier (and the mixed-children nested-lazy warning the code had only ever promised in a comment is now actually emitted). Also surfaced: a top-level helper that fills a `const rows: T[] = []` with `.push` in a loop. It lowers on both targets (`array-push-accumulator.test.ts`). Still absent: reorder-at-scale timing, iOS deep-jump **Keyed reorder is device-proven on both platforms (LST-1, #4601):** moving, sorting and swapping rows keeps each row's local state with its key and draws the rows in model order (`keyedReorderKeepsEachRowsStateWithItsRow` in `ReorderUITests.swift` and `ReorderInstrumentedTest.kt`), and a 10,000-row reverse settles inside 10 s (`tenThousandRowReverseSettles`: 138 ms on Android, about 0.7 s on iOS). Still open: a programmatic scroll vocabulary (LST-2). |
| Navigation & routing | 8 | 0.95 | R5 — nav, typed params, guards, loaders asserted (router-demo). Inbound deep links are device-proven cold and warm on both platforms (`test_deepLinkOpensTheRouteColdAndWarm` in `PyreonRouterDemoUITests.swift`, `deepLinkRoutesToTheAppAndNavigatesTheLiveRouter` in `RouterDemoInstrumentedTest.kt`); that proof is scored in the Platform APIs row, so it does not move this fraction. Top-level tabs (`<Tabs>` → `TabView` / `BottomNavigation` + `NavigationRail`) and the adaptive `<Split>` (#3983) are asserted per tab state and per platform back gesture by `test_tabsKeepEachTabsStateAndSplitPushesDetail` / `tabsKeepEachTabsStateAndSplitHonoursSystemBack`; they close a vocabulary gap rather than this row's remaining 0.2 (wide-window layouts are not device-asserted — the gated simulator and emulator are phone-sized). Per-tab back stacks (`createRouter({ tabs })` + `<Tabs router>`, #4060) are asserted by `test_tabRouterKeepsAStackPerTabAndTheTabBarOnPush` / `TabsDemoInstrumentedTest` (push keeps the tab bar, stacks survive a switch, re-tap pops to root, Android system Back pops the active tab); they also do not move this fraction **Redirects, nested layout routes, the wildcard 404, `replace` and `afterEach` are device-asserted on both platforms (NAV-1, #4602)** by `RouterFeaturesUITests.swift` and `RouterFeaturesInstrumentedTest.kt`. The work fixed nested routers dropping every redirect and loader and a parameterless `afterEach` hook that did not compile, and gave `useRouter()` a native lowering (`push`, `replace`, `back`, `forward`). A redirect is still a compile-time alias: the router's current path stays the source path, where the web rewrites it. Still open: NAV-3. **`useUrlState` query write → read round trip device-proven (NAV-2):** the router demo's `/query` page opens by a deep link that carries a query (deep links now keep it on both platforms), writes a string, integer, boolean and list value, leaves and comes back, and reads every value back from the serialized URL (`UrlStateUITests.swift`, `UrlStateInstrumentedTest.kt`). An iOS system pop now re-resolves query and params, and Android's system Back pops the router. |
| State (signals/computed/stores) | 9 | 1.0 | R5 — counter increment + store mutation asserted both platforms; **`createMachine` state transition device-asserted (M2.6)** — the counter's Toggle button drives an `off`→`on` transition that re-renders on both platforms (iOS `PyreonMachine` is `@Observable`, Compose `mutableStateOf`), proving a Tier-2 state machine actually transitions + reacts on-device, not just compiles. Row already at 1.0 (state machines are a state construct), so this deepens the evidence without moving the fraction |
| Forms & validation | 6 | 0.9 | R5 partial — useForm v2 device-proven (validators, bindings, submit gating). **`useFieldArray` (dynamic form lists) is now DEVICE-PROVEN on both platforms** — and it was built end-to-end, not merely asserted: the vocabulary did not exist natively (the hook was the parser's canonical UN-lowered example). Shipped: `PyreonFieldArray` runtimes (Swift `@Observable`, Kotlin `SnapshotStateList`) with STABLE monotone keys mirroring the web `@pyreon/form` surface one-for-one (append/prepend/insert/remove/update/move/swap/replace/values — byte-aligned contract suites on both platforms pin key stability: a removal never re-keys survivors, replace always re-keys); the PMTC lowering incl. the ACCESSOR-UNWRAP seam (web signal CALLS `tags.items()`/`tags.length()`/`item.value()` are native PROPERTIES — the paren-keeping emit fails both toolchain gates by construction, since the stubs mirror the property shape) and keyed `<For by={i=>i.key}>` integration (`ForEach(_, id: \.key)` / `items(_, key = { it.key })`). Device proof (router-demo about page): add renders the appended row, REMOVE-FIRST drops exactly row 0 with the survivor still rendered, count text tracks length — bisect-verified on BOTH platforms by no-oping the runtime `remove()` (iOS `count did not drop after remove-first`; Android `Text + EditableText = [Tags: 1]` assert — the first Android bisect attempt failed VACUOUSLY on a dead emulator (`0 of 1 devices compatible`) and was re-run for real, which is why the failure REASON is always read). Honest scope: text-level device assertions prove the mutation→re-render chain; key IDENTITY is pinned at the runtime-contract layer. Residual 0.25: dynamic per-field registration (`registerField`/`unregisterField`) has no native vocabulary, and the field-array rows are not yet driven through `<Field>` inputs on device (display-list proof, not input-list) **Newly recorded open gap (found by the auth-rehydration arc, Kotlin only):** an `onSubmit` body that references the form ITSELF — `onSubmit: (values) => form.setFieldValue(...)`, the "clear the field after submit" shape — does not compile on Android: the emit passes `onSubmit` as a CONSTRUCTOR argument, so `form` is a self-reference in its own initializer ("unresolved reference 'form'"). Swift is unaffected; it assigns `form.onSubmit` post-init from `.onAppear` precisely to avoid this, and the Kotlin fix is to mirror that (a `var onSubmit` assigned after `remember`). Recorded rather than fixed in the same pass so the arc's regression tests each lock ONE bug. Reading a field OFF the submit payload (`values.username`) IS fixed and locked on both targets. **The Kotlin-only `onSubmit` self-reference gap recorded above is now FIXED and device-asserted.** `onSubmit: () => form.setFieldValue(…)` — clearing the field after submit, the most common reason a submit handler exists — did not COMPILE on Android: the emit passed `onSubmit` as a constructor argument inside `remember { PyreonForm(…) }`, so the body was a self-reference in the form's own initializer. The emit now assigns `form.onSubmit` AFTER the declaration, mirroring what Swift already did from `.onAppear`, and `PyreonForm.onSubmit` is a settable `var` (the validate stub too — a stub stricter than the runtime rejects correct code). Bisect-verified at the level that matters: restoring the constructor path reproduces the recorded error verbatim (`unresolved reference 'form'` at the handler's first line) and the fix compiles. The device assertion is deliberately placed on the finance dashboard's add-transaction form rather than the login form, and the first draft that used the login form is the reason: a handler that NAVIGATES away can only be asserted after a round trip, where a remount with fresh initial values satisfies the assertion just as well as the clear does — it would have passed with the handler deleted. The add form clears IN PLACE, so an empty field is reachable only through the self-reference; both platforms assert it (Android reads `EditableText`, because an empty Compose `TextField` publishes its PLACEHOLDER in `Text` and the text-equality form fails on a correctly-empty field; iOS accepts empty-or-placeholder for the same reason). Residual, unchanged: dynamic per-field registration has no native vocabulary. **Field-array rows driven through `<Field>` inputs (FRM-1):** each row edits itself through the array by key, so an edit lands in its row after a removal shifted the indices (`FieldArrayUITests.swift`, `FieldArrayInstrumentedTest.kt`). **`useWatch`, `useFormState` and `resetField` lower and are device-asserted (FRM-3, first half)** on the router demo's `/form-state` page (`FormStateUITests.swift`, `FormStateInstrumentedTest.kt`); `focusOnError` and async debounced validators are still owed. |
| Networking (fetch/ws/http) | 8 | 0.95 | fetch R5 (success + error path asserted). **`useWebSocket` is now DEVICE-PROVEN on both platforms** — a full frame ROUND TRIP through the real network stacks (iOS URLSessionWebSocketTask, Android OkHttp) against a loopback echo server (`router-demo/scripts/ws-echo-server.ts`; iOS shares the host loopback, Android reaches it via `adb reverse` so the shared-source URL stays ONE literal). The ECHO is the load-bearing assertion — deliberately not the `isConnected` gate, because the Swift runtime marks connected OPTIMISTICALLY on `task.resume()` before any handshake (a dead server still reads open for a beat; a disclosed runtime-accuracy follow-up), while Kotlin's flips in OkHttp's real `onOpen`. Bisected by KILLING the server: both platforms fail at the echo (iOS's diagnostic even names the live state `WS: closed / Echo: none`); restored → full unions 10/10 both. Getting here surfaced TWO real gaps: the Swift emit produced `ws.isConnected()`/`ws.lastMessage()` CALLS against runtime PROPERTIES (uncompilable — Kotlin had the unwrap since the hook landed, Swift never did; invisible to the typecheck matrix because its usage only ever SENT), and the Android manifest lacked INTERNET + cleartext (`ws://` is cleartext; Android 9+ blocks it by default, so the OkHttp handshake failed silently). **http VERBS are DEVICE-PROVEN on both platforms (R4).** `useFetch(url, { method, headers, body })` is the shape an author reaches for, and every field of that init object was previously READ BY NOBODY: the parser only looked at `arguments[0]`, so both targets emitted a plain GET and the app silently performed the WRONG VERB with no diagnostic — worse than not supporting verbs, because nothing said so. It now lowers to `PyreonHttp`, a runtime that had shipped on BOTH targets with full verb support and nothing calling it (Swift had a live URLSession edge no emit reached; Android had an executor INTERFACE whose real OkHttp implementation this arc had to write). Verified: both emits compile under `swiftc`/`kotlinc`, 13 compiler specs, and non-literal method/body/headers now WARN loudly instead of degrading to GET. Device-run on a real iOS Simulator and a real Android emulator against a fixture that REFLECTS the request, so a degraded GET renders `Method: GET` instead of passing quietly. Bisected on BOTH: reverting the Swift emit fails with `Method: GET / Body: <empty> / Id: srv-1` — the request succeeded and decoded, only the verb was silently wrong — and reverting the Kotlin decode fails with `Method: none / Id: none`; restored → both pass. **The Android run earned its keep**: everything below R4 was green there (emit correct, executor typechecks against exactly-mirrored okhttp3 stubs, whole app compiles) and it STILL failed, because kotlinx.serialization's default `Json` THROWS on a JSON key the target type does not declare while Swift's `JSONDecoder` ignores it — so the same shared source against the same server worked on iOS and threw on Android. That is PRE-EXISTING and hit the plain GET path too; it stayed invisible because the only device-proven fetch fixture is a hand-written `quotes.json` whose shape matches its type exactly, i.e. the one case that never trips it. Fixed by decoding through `PyreonFetchJson` (`ignoreUnknownKeys = true`). Isolating it needed a CONTROL — the websocket test on the same emulator, same port, same `adb reverse` — to prove the network path before suspecting the code. Probing it surfaced two PRE-EXISTING breaks in the same container, both invisible because every device-proven example fetches an ARRAY and reads `data() ?? []`: a single-object `data()?.field` read emitted `data.field` on Swift (uncompilable — the inference reported the container's `data` as non-optional when all three layers declare it optional, so the member emit stripped the author's `?.`), and `error()` in CALL form inferred `unknown`, so `{f.error() ? … }` emitted a bare `Throwable?` as a Kotlin condition. Residual 0.35: the device runs for the above, wss/TLS + reconnect/backoff undemonstrated. **Streams (SSE / NDJSON) now LOWER** (`useStream` → `PyreonStream`) — and are now **DEVICE-PROVEN on both platforms** (tasks app `/streams` against `examples/native-tasks/scripts/stream-server.ts`, reached on 127.0.0.1:8791 — the Simulator shares the host loopback, the emulator via `adb reverse`): an SSE stream whose server destroys the socket mid-event reconnects with `Last-Event-ID` (the server echoes the header into the payload, so the assertion cannot pass without the resume), and an `enabled`-gated NDJSON stream stays `idle` until tapped, then its `onEvent` runs once per row. That is the first ON-DEVICE reconnect of any transport, which bears on the "reconnect/backoff undemonstrated" residual above — the fraction is deliberately NOT moved in the same PR that adds the evidence (a review call), and wss/TLS stays undemonstrated. **Re-scored 0.8 → 0.85 (Road to Stable, NET-1)** on evidence already running in the device lanes on both platforms: the SSE reconnect with `Last-Event-ID` plus the `enabled`-gated NDJSON stream (`test_streamsReconnectWithLastEventIdAndGatedNdjson` / `streamsReconnectWithLastEventIdAndGatedNdjson`, #3732), multipart and raw-file uploads (`test_uploadsAMultipartFormAndARawFile` / `uploadsAMultipartFormAndARawFile`, #4061) and `useInfiniteQuery` (`test_hooksInfiniteQueryLatestMediaQueryKeyboard` / `hooksInfiniteQueryLatestMediaQueryKeyboard`, #4182), all in `examples/native-tasks` (`ios/UITests/PyreonTasksUITests.swift`, `android/…/TasksAppInstrumentedTest.kt`). The "Residual 0.35" above predates them; the remainder is wss/TLS (NET-2). **`createHttp` middleware on a device (NET-3):** retry over a fixture that answers 503 then 200, and the bearer header the fixture echoes (`HttpMiddlewareUITests.swift`, `HttpMiddlewareInstrumentedTest.kt`). **A request timeout and an unreachable host each end in the error state (NET-4):** `@pyreon/http`'s `timeoutMs` lowers to the native request deadline, decided as the web decides it (`NetErrorsUITests.swift`, `NetErrorsInstrumentedTest.kt`). |
| Storage (kv/secure/db) | 7 | 1.0 | kv persistence ASSERTED (M1.2a): iOS terminate+relaunch (R4, local Simulator pass) + Android activity-recreation. **The Android kv half was passing over a hole**: `PyreonStorageRegistry` defaulted to an in-memory map, the `DataStoreBackend` the docs pointed at for "actual cross-launch persistence" did not exist in the repo, and no app assigned the registry — so nothing persisted past process death, and the gated test (activity recreation, which keeps the PROCESS) could not see it. Fixed 2026-07: `FileStorageBackend` installs itself on first `rememberPyreonStorage`, unless the app chose its own backend. secure-storage still R2. **`useDatabase` is now DEVICE-PROVEN** — iOS taps Save Note, asserts the rendered count advanced (so `db.insert` ran and the record landed), then TERMINATES the app, relaunches, and asserts the count survived; on the relaunched process `onMount`'s `db.count()` is the only source of that number, so an in-memory backend renders 0 (bisect-verified: it does). Android asserts the same write plus the DISK round trip (a cold `PyreonDatabase` over the app's `filesDir` reads what the UI wrote). **`useSecureStorage` is now DEVICE-PROVEN on both platforms** — and it took the whole vertical to get there, because the sub-capability was three-quarters missing, not merely unasserted: the emit was a warn-drop (deferred v1), the Kotlin runtime had NO real backend (only in-memory, with an app-injection requirement PMTC could not satisfy), and the web half did not exist (the shared import resolved on neither web app — the useGeolocation gap again). Closed end-to-end: a real `KeystoreSecureBackend(context)` (AndroidKeyStore AES-256-GCM over app-private prefs, no new gradle dep — androidx security-crypto is deprecated and wrapped exactly this surface) resolves the stated blocker the same way FileStorageBackend did; the API went KEY-FIRST everywhere (`write(key, value)` — the old `write(value, key)` was a live hazard: both params are String, so a positional emit of the natural TS call would have COMPILED with the arguments crossed; the Swift emit now labels `write(key:value:)`, making the crossed call unrepresentable); and `useSecureStorage()` lowers on both targets (Swift Keychain default; Kotlin Context-threaded, the PyreonDatabase shape). Device proof (router-demo): iOS writes then survives a genuine terminate+relaunch — on the fresh process the mounted `read` is the only source of the rendered secret, so only the real Keychain explains it; Android proves the round trip PLUS a cold `PyreonSecureStorage(context)` decrypting what the UI wrote PLUS **encryption at rest** (the raw SharedPreferences value is iv:ciphertext, asserted NOT to contain the plaintext — a plaintext-persisting backend would pass every other check and fail exactly there). Bisect-verified on both platforms: swapping the defaults to `InMemorySecureBackend` fails exactly the durability halves (iOS post-relaunch reads none; Android cold-instance reads null) while the same-process round trips still pass — the discriminator between works and persists. Fraction 0.45 → **0.7** = (kv ≈0.9: iOS genuine relaunch, Android activity-recreation only) + (secure-storage ≈0.75: iOS relaunch-proven, Android cold-instance + encrypted-at-rest, no Android process death) + (database ≈0.5: iOS relaunch-proven, Android disk-proven but no cold-launch re-read), over three sub-capabilities. Still owed: real process death on Android — its instrumented tests share the app process, so an `am force-stop` kills the runner **Android real process death is proven (STO-1, #4576):** `examples/native-router-demo/scripts/process-death-android.sh` writes kv, secure storage and a database note, force-stops the app, and `ProcessDeathInstrumentedTest#verifyPhase` reads all three back in a new process. It found and fixed scalar `useStorage` lowering to `rememberSaveable` on Android, which reset the value on every cold launch. **Database get, find, update and delete are device-asserted on both platforms (STO-2, #4584)** by `test_databaseGetFindUpdateDeleteRunOnDevice` and `databaseGetFindUpdateDeleteRunOnDevice`, which fixed `delete` returning `true` for an absent id on both runtimes. These two proofs supersede the Android activity-recreation-only and no-process-death sub-scores above. **Secrets stay on the device (#4981):** iOS stores them `AfterFirstUnlockThisDeviceOnly` by default and re-protects items an older version wrote; the class and the upgrade are unit-tested over a model of the Keychain (a command-line binary cannot reach the data-protection Keychain), not asserted on a device. |
| Auth | 5 | 0.6 | gate/login flow R5. **`useAuth` device-proven** — the finance real-app gate renders the `PyreonAuth` container's live `status` and drives `beginSignIn()` through a sign-in that reaches the guarded dashboard. **SESSION REHYDRATION is now device-proven on both platforms too**, in both directions: signing in persists to the platform secret store, and a relaunch restores the session through the whole chain (secret store → auth container → the store flag the route guard reads → the dashboard) with no typing — iOS across REAL process death (`app.terminate()` then a cold launch), Android across an activity relaunch PLUS a cold `PyreonSecureStorage` instance decrypting what the UI wrote (the documented in-process ceiling; the iOS half carries the cross-process claim). The INVERSE is asserted with it: sign-out must clear the persisted token, or a "signed-out" user is silently signed back in on the next launch — bisected by disabling the clear, which turns out to be visible immediately (the login screen bounces straight back to the dashboard as the launch read re-authenticates). Building this found THREE real emit bugs, none visible to any prior gate: (1) `secrets.read()` is `String?` on both runtimes but inference had no model for service METHOD returns, so the natural `if (token)` emitted a bare optional as a condition and compiled on NEITHER target; (2) Swift additionally needed the `if let` BINDING, not just a nil-test, or the then-body still read `String?` where `String` was expected; (3) `onSubmit: (values) => values.username` — reading a field off the submit payload — passed the member access through verbatim against a string-keyed dictionary, uncompilable on both targets, hidden because every gated app named the parameter `_values` and never read it. **Re-scored 0.55 → 0.6 (Road to Stable, AUT-1): `useOidc` (#3950) is device-asserted on both platforms** — `test_ssoSignInReportsNetworkErrorWithoutAProvider` (`examples/native-tasks/ios/UITests/PyreonTasksUITests.swift`) and `ssoSignInReportsNetworkErrorWithoutAProvider` (`TasksAppInstrumentedTest.kt`) construct the container at launch (reading any stored session), render `signedOut`, and drive the real async flow — discovery over the auth transport against an RFC 2606 `.invalid` issuer — to `error` / `network_error`, the code the web reports for the same failure. The successful code flow (PKCE, token, refresh, sign-out) is NOT device-proven; it needs no provider credentials, because the runtime accepts loopback http and a local mock identity provider can serve discovery, authorize, token and JWKS. Only interop against one real hosted provider is credential-blocked |
| Platform APIs (haptics/share/link/notifs/camera/biometrics/files/deep links/lifecycle) | 10 | 0.9 | clipboard/geolocation/push/payments/permissions/**haptics**/**share**/**link**/**notifs** exist at R2+. **share** (`useShare()`, M3.2) + **link** (`useLinking()`, M3.2b) each reach a **BEHAVIORAL R4** (XCUITest asserts the share sheet appears / the app leaves the foreground on `UIApplication.shared.open`). **haptics** (`useHaptics()`, M3.1) + **notifs** (`useNotifications()`, M3.3 — LOCAL notifications, iOS UNUserNotificationCenter / Android NotificationManager+channel+POST_NOTIFICATIONS) each reach a **NON-BEHAVIORAL R4** (the tap fires the call without crashing; haptics have no observable UI on the Simulator, and a notification's permission-prompt + auto-dismissing banner make a reliable springboard assert infeasible — so the honest ceiling is build+run+tap-no-crash). Android: `Intent.createChooser(ACTION_SEND)` / `Intent.ACTION_VIEW` / `NotificationManagerCompat`. **biometrics** (`useBiometrics()`, M3.5) reaches a **BEHAVIORAL R4 on the deterministic path** — the counter's Unlock button awaits `bio.authenticate(...)` inside an `async` handler that PMTC wraps in a native `Task`/coroutine scope (the M4.5 async-lowering, the FIRST async-result service); on an unenrolled Simulator/emulator the gate resolves false with NO prompt (`canEvaluatePolicy` guard), so the observable outcome flips `Lock: idle` → `Lock: denied` (iOS XCUITest + Android Compose test assert it), proving the async scope RUNS on-device + the post-`await` re-render fires — the SUCCESS path (enrolled → unlocked) is asserted on an Android emulator with a real `BiometricPrompt` (`BiometricPromptInstrumentedTest`) and is still open on iOS. **camera/photo-picker** (`useImagePicker()`, M3.4) reaches a **BEHAVIORAL R4 on iOS** — the counter's Pick Photo button awaits `picker.pick()` in an `async` handler (the second async-result service, riding the same M4.5 lowering); the XCUITest taps it, asserts the system `PHPickerViewController` PRESENTS, dismisses it, and asserts `Photo: idle` → `Photo: cancelled`, proving the picker presented AND its async result flowed back across the dismissal into a re-render. Needs NO photo-library permission on either platform (both system pickers run out of process). The Android emit is REAL, not a scaffold (`rememberLauncherForActivityResult` + `PickVisualMedia` + a `CompletableDeferred` callback→suspend bridge), but its device test asserts **registration + render only** — `PickVisualMedia` launches a separate system activity the Compose test framework cannot drive or dismiss, so the pick ROUND TRIP is iOS-proven only. Picking a real asset (vs cancelling) is not device-asserted on either platform. **files/documents** (`useFilePicker()`, M3.8) reaches a **BEHAVIORAL R4 on iOS**, the document sibling of the photo picker (any file — PDF/csv/zip — not just photos): the counter's Pick File button awaits `files.pick()` in an `async` handler (the THIRD async-result service), the XCUITest taps it, asserts the system `UIDocumentPickerViewController` PRESENTS, dismisses it, and asserts `File: idle` → `File: cancelled`, proving the picker presented AND its async result flowed back across the dismissal. Needs NO storage permission (both system pickers run out of process). The Android emit is REAL (`rememberLauncherForActivityResult` + SAF `OpenDocument` + a `CompletableDeferred` bridge) but — like the image picker — its device test asserts **registration + render only** (OpenDocument launches a separate system activity the Compose test framework cannot drive), so the round trip is iOS-proven only; picking a real file (vs cancelling) is device-asserted on neither platform, and SAVING/exporting a file is a separate native flow that is a tracked follow-up (M3.8b). **INBOUND deep links exist and are device-proven on both platforms** — previously there was no vocabulary at all: `useLinking()` is OUTBOUND only (`openUrl`), so an app could not be opened at a route, which rules out universal links, notification taps and share targets. Both routers already accepted an `initialPath`; the missing piece was a channel from the platform URL callback to the router, so the fix is RUNTIME-ONLY — `PyreonDeepLink` (the live routers on iOS, a single-slot listener on Android, plus a pending value) feeds `PyreonRouter.init` through a DEFAULT ARGUMENT, needing no compiler change and no change to emitted code. Both arrival shapes are asserted (iOS `test_deepLinkOpensTheRouteColdAndWarm`, Android `deepLinkRoutesToTheAppAndNavigatesTheLiveRouter` in the router-demo apps), because they take different paths and a cold-only test would pass on an implementation that drops every link after launch (the more common real interaction): COLD (launched BY the URL, no router yet, the pending path is consumed by the first router) and WARM (already running, delivered to the live router). iOS drives the FULL OS path — a real Safari address-bar hand-off — for both shapes. Android splits the claim by instrument: the manifest intent-filter is asserted by resolving the real VIEW intent through `PackageManager` (a missing filter means the OS can never deliver), and the store→router chain by two successive warm links (one link would pass on a listener that fires once and detaches). Disclosed: Android drives the chain through the store rather than `activity.onNewIntent`, because calling that from the test leaves ActivityScenario unable to destroy its activity and reds the run with every assertion already passed; the two-line host forwarding it skips is covered by the routing assertion plus the iOS end-to-end. On iOS the router on screen receives a link. Each router leaves the list when it ends, so the list cannot grow. On Android one slot holds the newest live router. **App LIFECYCLE is now DEVICE-PROVEN — and it was the THIRD member of the never-wired class** (after `useOnline`'s NWPathMonitor and `usePush`'s notification-center delegate, all found in one sweep of the remaining `start(register)` seams): `PyreonAppState.start()` wired real UIApplication notifications from inception and NO emit called it; the Kotlin container had an injected seam and no Android edge at all — `useAppState()` reported its initial "active" forever on both targets. The emit now self-starts observation (`.onAppear { app.start() }` on the stable host; `rememberPyreonAppState()`'s `LifecycleEventObserver` on the hosting Activity — stated plainly: in a single-Activity app the Activity lifecycle IS the app lifecycle for these transitions, and a multi-Activity app that needs process-level semantics wires the seam itself). The assertion surface is a STICKY `wasBackgrounded` flag — an end-state a frozen container can never reach, independent of how many transition events a backgrounding path fires: iOS backgrounds via a real Home press and re-activates (`BG: false` → `BG: true` + `Phase: active`, local Simulator); Android drives the activity CREATED→RESUMED through the scenario rule (rides this PR's required gate). The flag is a native-only member read (the web hook is a bare accessor) — same footing as the legacy `net.isOnline` shape, disclosed on the page. **Android share, link and notification behaviour is asserted (API-1, Android half, #4595):** `PlatformIntentsInstrumentedTest` checks the share chooser's `ACTION_SEND` text, the `ACTION_VIEW` URL and one delivered notification's title and text. **Android biometrics shows a real `BiometricPrompt` (#4600, fixes #4569)**, accepted and rejected on an emulator; no fraction is claimed for it, because its share sits in API-2 together with the iOS enrolled match. **iOS delivered notification (API-1, iOS half):** a local notification that fires while the app is open is now presented (the runtime installs a foreground presenter when the app has no delegate), and `NotificationDeliveryUITests.swift` asserts the banner and the Notification Center entry. |
| Animations & transitions | 6 | 0.75 | **`<Transition show>` device-proven (M2.7)** — the counter's Toggle Box flips a signal and the animated child ("Animated Box") shows/hides through the platform animation path (iOS `.transition(.opacity)` on an `if show` gate + `.animation(.default, value:)` on a stable ZStack; Android `AnimatedVisibility(visible = show)`); the device gate asserts it disappears then reappears (`waitForNonExistence` / `assertDoesNotExist`), bisect-verified. BEHAVIORAL on the show/hide — the fade TIMING itself is not asserted (an opacity curve isn't queryable). **Plus `<TransitionGroup>` (animated keyed list) device-proven (M2.8)** — todomvc wraps its todo `<For>` in `<TransitionGroup>`, lowered to an animated list (iOS `VStack { ForEach }.animation(.default, value: list.count)`; Android `Column(Modifier.animateContentSize())`); the device gate adds a todo (a row ENTERs the animated list) then removes it (LEAVEs). This ALSO fixed a real emit bug the device gate caught: the Swift emit drove `.animation` off the whole list, which is uncompilable (a PMTC struct isn't `Equatable`) — fixed to drive off `.count` (Equatable, changes on enter/leave). Like the show/hide: behavioral on the enter/leave + compile-load-bearing, NOT on the animation timing. Still absent: configurable duration/easing, enter≠leave, spring/keyframe, gesture-driven, shared-element + reorder/layout animations **Configurable `duration`/`easing` now LOWER on both targets and are DEVICE-TIMING-PROVEN on Android** — `<Transition show duration={2500} easing="linear">` emits `.animation(.linear(duration: 2.5), value:)` / `AnimatedVisibility(enter/exit = fade(tween(2500, LinearEasing)))` (CSS easings mapped to the canonical curves: ease-in→FastOutLinearInEasing, ease-out→LinearOutSlowInEasing, ease-in-out/default→FastOutSlowInEasing; absent props emit byte-identically to the M2.7 shape, spec-locked). The Android proof runs on the compose rule's VIRTUAL clock (deterministic): mid-exit the slow box still exists at +1000ms — bisected by stripping the config, which fails exactly that assertion (default ≈300ms has removed it) — and is gone once the configured duration elapses. **iOS timing is honestly NOT device-assertable**: measured, SwiftUI drops the view from the ACCESSIBILITY tree the moment the `if` gate flips — the fade is visual-only, the same instrument class as rendered colours (screenshot-diff stays the tracked follow-up); the iOS device test pins the configured path's show/hide behaviour, and the config emit is locked by emit specs + the real-SDK typecheck gate. Closing this also hit the stub-masked-symbol class AGAIN on cue (fadeIn/tween/easings are sub-package symbols; the real gradle build caught the missing conditional imports, now in the CLI table with specs) AND the `<Inline>` overflow gotcha (a 4th nav button clipped off-screen, its click silently no-oping — split into two rows, documented in-source). **ASYMMETRIC enter/leave now has vocabulary on ALL THREE targets and is device-proven** — `enterDuration` / `leaveDuration` (+ `enterEasing` / `leaveEasing`), each falling back to the symmetric `duration` / `easing`. "Quick in, slow out" is the common real shape and had no expression anywhere before this. Swift lowers to `.transition(.asymmetric(insertion:removal:))` with a per-side `AnyTransition.animation(_:)`; Compose to separate `fadeIn`/`fadeOut` tween specs. **The WEB half was the bigger gap**: kinetic never typed `duration`/`easing` at all, so the numeric timing that both native targets had honoured since the config arc was silently ignored in a browser — one source, two behaviours (the documented web-`defineTheme`-did-not-exist class). kinetic now types the timing vocabulary and synthesizes the CSS shorthand from it, with an explicit `enterTransition`/`leaveTransition` still winning. The Android proof is TWO boxes with OPPOSITE configs driven by ONE signal, read at ONE instant on the virtual clock: 1000ms into the exit the 2500ms box is present and the 200ms box is gone — an outcome no symmetric emit can produce whichever duration it picks (bisected: disabling the branch collapses both to 300ms and the assertion fires). iOS asserts the BEHAVIOUR of the `.asymmetric` shape (mounts and unmounts); its fade timing stays unreadable through the accessibility tree, as this row already records. **Known iOS limitation, measured in BOTH directions and disclosed rather than papered over:** on a page with ONE `<Transition>`, hide-then-immediately-re-show works. On a page with THREE driven by the same signal, a re-show issued while a leave is still in flight leaves every transition child absent from the iOS accessibility tree and it does not return (15s). Verified by removing and restoring the extra boxes: the pre-existing symmetric-duration gate PASSES at one transition and FAILS at three, so this is not specific to the asymmetric emit. Compose recovers from the identical interruption on the virtual clock (`reShowingDuringAnInFlightLeaveRecovers`), so the shared source and both emits are sound — this is SwiftUI transition-interruption behaviour. Whether the iOS view is truly gone or merely dropped from the a11y tree is not determinable with XCUITest, and the screenshot-diff instrument this row already tracks is what would settle it. The asymmetry proof therefore lives on its OWN route (`/anim`) so the single-transition gate on `/motion` stays honest instead of being loosened to accommodate the wedge; a real app hitting this shape is a tracked follow-up, not a closed question. Still absent: spring/keyframe curves, gesture-driven, shared-element, and reorder/layout animations. **A gesture-driven transform, the slide and scale presets and `useReducedMotion` are device-asserted (ANI-1, #4589):** on Android by `panGestureMovesTheCanvasWhileTheFingerIsDown`, `slideAndScalePresetsMoveAndResizeMidAnimation` and `reducedMotionFollowsTheAnimatorDurationScale`. On iOS the test checks that the presets gate the view through show, hide and show, and that `useReducedMotion` reads `false`, because XCUITest can neither hold a touch while it reads a frame nor read a running transition. The work fixed the Kotlin build missing the imports for every slide and scale transition builder. Still open: ANI-2 (keyframe curves), ANI-3 and ANI-4. **`<Transition easing="spring" bounce>` (ANI-2, spring half):** the same physical spring on every target (`.spring(duration:bounce:)`, Compose `spring(dampingRatio, stiffness)`, a sampled CSS `linear()` on the web); `SpringInstrumentedTest.kt` reads its timing on the compose clock and `SpringUITests.swift` hides and shows the spring-configured transitions. Keyframe curves are still owed. |
| Gestures | 4 | 1.0 | tap R5; **long-press** `<Press onLongPress>` R4 (M2.3 — counter reset via a simultaneous LongPressGesture, iOS Simulator pass; Android `combinedClickable(onLongClick)` proven by the device run); **swipe R4 both platforms** — `<Press onSwipeLeft/onSwipeRight>` lowers to a HIGH-priority `DragGesture(minimumDistance: 20)` with a horizontal-dominance guard (iOS) / `pointerInput { detectHorizontalDragGestures }` with a per-gesture accumulator reset (Android) / a pointer-delta polyfill that suppresses the same gesture's click (web, unit-locked). Device tests inject REAL gestures (XCUITest `swipeLeft()` / Compose `performTouchInput`) against a three-way-separable status ('left'/'right' vs 'tap' vs 'none'), and that separability caught a REAL bug on the first run: a `.simultaneousGesture` drag let the Button's touch-up-inside action fire on a real swipe (status read 'tap') — a SwiftUI Button fires on up-inside regardless of drag distance, so swipe must be `.highPriorityGesture` (claims drags >20pt; taps fail the drag and pass through — the final tap step proves coexistence). Emit-neuter bisected on both platforms. **Continuous pan and pinch are device-asserted on both platforms** (`<Gesture onPan onPinch>`, #4062): `test_continuousGesturesReportPanAndPinch` (iOS, a real press-and-drag plus a two-finger `pinch(withScale:)`) and `continuousGesturesReportPanAndPinch` (Android, `performTouchInput` `swipeRight` plus a two-pointer `pinch`) assert the end-phase verdict `Pan: right` / `Pinch: in`, so start→change→end reaches the shared source with the right sign. This row listed both as absent after they landed; 0.8 → 0.9 corrects that. **`onRotate`, vertical swipe (`onSwipeUp` / `onSwipeDown`) and live pan, pinch and rotate values asserted on both platforms (GES-1)** on the router demo's `/gestures` page (`GesturesUITests.swift`, `GesturesInstrumentedTest.kt`). |
| Adaptive / tablet layout | 5 | 1.0 | **`useSizeClass()` READ (M2.2)** + **adaptive LAYOUT (M2.2b)**. The size-class READ is a BEHAVIORAL R4 (counter XCUITest asserts `Size: compact` on iPhone, `Size: regular` on iPad — reflects the REAL environment). The size-class-driven **Stack↔Inline** switch now works: a view-branch ternary (`sizeClass() === 'regular' ? <Inline> : <Stack>`) lowered to `? :` was INVALID Swift (ViewBuilder rejects a ternary between different view types), now lowers to `if cond { HStack } else { VStack }` (`swiftc -typecheck`-proven FAIL→PASS; Kotlin already emitted if/else). Device-proven: the counter carries an adaptive Stack↔Inline and its iOS XCUITest COMPILES + renders the compact branch (a pre-fix `? :` emit would fail `xcodebuild`). iOS `@Environment(\.horizontalSizeClass)` / Android `LocalConfiguration.screenWidthDp` / web `matchMedia`. Full responsive PROPS + tablet-optimized components still absent **RESPONSIVE PROP VALUES are now DEVICE-PROVEN** — `gap={sizeClass() === 'regular' ? 6 : 2}` (any value-level per-class prop; the ternary-of-literals form lowers on both targets with the scale tokens applied: compact 2→8dp/pt, regular 6→24). The Android proof is the strongest shape yet: a live CLASS FLIP on ONE device — measure the gap at phone width (8dp), `wm size` the display to tablet width, `LocalConfiguration` recomposes, the SAME nodes re-measure 24dp (the emulator restored in a finally). iOS asserts the compact half on the iPhone sim (three-way separable: 8 = compact token, 24 = wrong class, ~12 = adaptive prop dropped for the Stack default); the regular-class READ on iPad was already device-proven (M2.2). Branch-swap bisected: both platforms read exactly 24 at their compact gates. Residual 0.4: tablet-optimized COMPONENTS and a declarative responsive-prop vocabulary (arrays/objects) remain absent | **The wide halves are device-asserted (ADP-2 and ADP-1, #4586):** Android `tabsBecomeARailAndSplitShowsTwoPanesInAWideWindow` resizes the window past 600dp and measures the navigation rail and the two Split panes by bounds. A new iPad lane in `native-device.yml` runs `test_sizeClassReadsRegularOnPad`, `test_adaptiveLayoutRendersRegularBranchOnPad` and `test_splitShowsTwoPanesAndTabsMoveToTheTopOnPad`, and fails if any of them skips. The iPad lane had not yet run in CI when this was scored. **Two-element responsive arrays and the Stack↔Inline swap device-asserted (ADP-3)** on the router demo's `/adaptive` page (`AdaptiveUITests.swift`, `AdaptiveInstrumentedTest.kt`); the web now resolves a `[compact, regular]` style pair too. |
| Media (image display/picker/AV) | 4 | 0.7 | bundled image display R5 (tasks branded header); **remote image now DEVICE-PROVEN at the PIXEL level on both platforms** — `<Image src="http…">` lowers to SwiftUI `AsyncImage(url:)` / Coil `AsyncImage(model=)`, and the router-demo tests render a solid-red fixture PNG served over real HTTP (host loopback on the iOS sim; `adb reverse` on Android) then assert the RENDERED pixels are red (iOS: element screenshot averaged to 1×1; Android: `captureToImage` center pixel) — fetched, decoded, drawn, not merely composed. Bisects: iOS fixture-server-down + app-uninstalled (URLSession cache cleared) → "never rendered red"; Android AsyncImage-emit-stripped → the generated code does not even compile. Building the page surfaced TWO missing infra pieces that made remote images dead-on-arrival in real apps: iOS had no ATS exception (`NSAllowsLocalNetworking` — URLSession cleartext is ATS-gated even to localhost; the ws test never saw it because the ws runtime rides Network.framework, outside ATS) and the Android example lacked the `io.coil-kt:coil-compose` ARTIFACT (the conditional import resolved against nothing — the dependency half of the stub-masked-symbol class). `fit` maps on both targets and its GEOMETRY is device-asserted (MED-2): the square fixture in two 96x48 frames reads empty at the edges under `contain` and red under `cover`, and on iOS the area above and below the `cover` frame stays clear, which is what found that a sized cover image was not clipped to its frame (fixed in the same PR). Remaining: load/error state has NO vocabulary (an `onLoad`/`onError` arc); picker is tracked under Platform-APIs (`useImagePicker`); AV playback absent **AV playback now EXISTS and is DEVICE-PROVEN at the playback-STATE level: the `<Video>` canonical primitive** (web `<video>` / AVKit `VideoPlayer` over `AVPlayer` / Media3 ExoPlayer in an `AndroidView`) plays the fixture server's 1s clean-room clip with autoPlay+muted+loop, and `onStatusChange` — KVO `timeControlStatus` on iOS, `Player.Listener` on Android, the media events on web, ONE three-value vocabulary — drives a status text both device tests assert flips to "playing": bytes fetched over real HTTP, buffered, playback entered. Stated plainly what that is NOT: rendered video FRAMES are asserted on NEITHER platform — video draws on a surface layer XCUITest cannot capture and `captureToImage` cannot read; picker round-trips (pick-a-real-file, Android) remain open. **Audio playback status is device-asserted on both platforms (MED-1):** the media page's `<Audio autoPlay loop>` reaches "Audio: playing" through the real iOS and Media3 pipelines. **Re-scored 0.6 → 0.7 (MED-1, MED-2).** Building it also surfaced that the create-multiplatform Android template was MISSING the okhttp artifact the runtime srcDir has required since the networking arc — masked because scaffolds install the runtime from npm, which lagged the workspace; the next release would have shipped every scaffolded Android app uncompilable (fixed in the same PR, with media3 added alongside). |
| Accessibility | 3 | 0.6 | **roles + hidden now DEVICE-PROVEN.** `accessibilityRole="button"` on a PLAIN `<Text>` — the discriminating shape, since a Button carries the trait natively — is queryable under `XCUIApplication.buttons` by its `accessibilityLabel` on iOS (XCUITest derives an element's TYPE from its traits, so the query succeeds only if `.isButton` actually landed; bisect: trait stripped from the emit → "not queryable as a button") AND carries `Role.Button` + the contentDescription on the SAME semantics node on Android. `accessibilityRole="header"` device-asserted on Android (`SemanticsProperties.Heading` key defined — the TalkBack rotor signal). `accessibilityHidden` device-asserted on Android: the decorative text is ABSENT from the semantics tree BY TEXT (`clearAndSetSemantics` clears text semantics too) with a visible sibling as the positive control proving the query works (bisect: emit stripped → `Failed: assertDoesNotExist`). `accessibilityLabel` was already proven on both platforms. Disclosed limits: iOS `.isHeader` + `.accessibilityHidden` stay emit-locked (XCUITest surfaces neither as a queryable property — tooling, not an emit gap); `image` role emit-locked on both; focus order has NO vocabulary yet. **Re-scored 0.55 → 0.6 (Road to Stable, A11Y-1): live announcements DO exist and are device-asserted on Android** — `announce()` shipped with politeness in #4034 (`packages/fundamentals/a11y/native/{swift,kotlin}`), and the tasks toolkit's "Saved" toast is asserted in `TasksAppInstrumentedTest.kt` as a node carrying `LiveRegionMode.Polite` with the announced text as its content description, the TalkBack signal. iOS announcements stay unasserted (`UIAccessibility.post` is invisible to XCUITest and the Swift runtime has no recorder seam), as do assertive politeness and focus order |
| i18n | 3 | 0.7 | **`createI18n` translation DEVICE-PROVEN (M2.4)** — the counter renders `<Text>Greeting: {i18n.t('hello')}</Text>` with `createI18n({ locale: 'de', … })`; its iOS XCUITest asserts the render tree shows the CONFIGURED-locale value "Greeting: Hallo!" (NOT the raw key "hello", NOT the English "Hello!"), so `PyreonI18n.t` genuinely resolved `messages["de"]["hello"]` at runtime AND honored the configured locale (bisect-verified: flip `locale` to `'en'` → the render becomes "Hello!" and the query fails with "did not look up messages['de']['hello']"). Behavioral R4 on iOS (local Simulator pass); the Android half asserts the same node in Compose (`onNodeWithText("Greeting: Hallo!")`, CI-gated). Single-arg `t(key)` + locale selection are the device-proven core; **Interpolation + plural-rule selection are now DEVICE-PROVEN on both platforms** (counter, driven by the EXISTING count signal): `t('welcome', { name })` renders the substituted configured-locale string ("Hallo Vit!" — a dropped interpolation shows the raw `{{name}}` template, a wrong-locale lookup the English), and the plural text follows Increment across the _other→_one→_other boundary ("0 Stücke" → "1 Stück" → "2 Stücke"). Bisected by no-oping the runtimes' `_one` selection — both platforms fail exactly at the count==1 assertion (NOTE: the FIRST bisect attempt replaced `count == 1` in the DOC COMMENTS and passed vacuously — caught because an expected-fail that passes is always investigated; the script now asserts on the code-line strings). No emit change was needed: the object-literal→dictionary lowering for `i18n.t` already existed (component-scope createI18n is the v1 contract; module-scope declarations are un-lowered). **Switching language is device-asserted on both platforms too**: `i18n.locale()` lowers to the container's `locale` property and `i18n.locale.set('en')` to an assignment, and the counter's locale-switch test taps a button and checks every `t()` read re-translates in place (both forms previously compiled to code neither toolchain accepted). Full CLDR plural categories (zero/one/two/few/many/other, one shared CLDR 48 rule table on both runtimes, unit-tested against `Intl.PluralRules`) are unit-tested on both runtimes, and a four-category locale is now DEVICE-ASSERTED on both platforms: the counter renders the same count through a Polish table and its tests check `_many` at 0 ("0 plików"), `_one` at 1 ("1 plik") and `_few` at 2 ("2 pliki"), with a different word under `_other` so a fallback is visible. The other categories (zero, two) stay unit-tested only. Still R2: `<Trans>`, async namespaces. **Re-scored 0.65 → 0.7 (I18N-2).** **Re-scored 0.55 → 0.65 (Road to Stable, I18N-1): locale formatting is device-asserted on both platforms and was never counted here** — `Intl.DateTimeFormat`, `NumberFormat` and `toLocaleString` (#4050) render a date, a currency, a grouped de-DE number, a long weekday and a percent exactly as the web does, and a runtime switch of the time zone re-renders the date two hours earlier (`test_intlFormatsLikeTheWebAndFollowsARuntimeTimeZone` in `examples/native-tasks/ios/UITests/PyreonTasksUITests.swift`, `intlFormatsLikeTheWebAndFollowsARuntimeTimeZone` in `TasksAppInstrumentedTest.kt`). `preferredLocales()` and `matchLocale()` give the best match for the languages of the device, unit-tested on both runtimes. Still absent: right-to-left layout |
| Styling & design system | 6 | 0.95 | PARTIAL, and worth reading precisely — this row exists because its ABSENCE was silently inflating every percentage on this page. `styled()`, `@pyreon/elements` `Element`, `@pyreon/coolgrid`, `@pyreon/attrs`, rocketstyle static + reactive dimensions, `defineTheme` tokens and text typography all LOWER (see the styling table above — 14 supported features, 4 architectural non-goals). **What IS device-proven: the rocketstyle-over-`Text` authoring pattern with a REACTIVE dimension flip** — the counter's `StatusBadge` takes `state={count() > 2 ? 'warn' : 'ok'}`, and both device gates assert the badge RE-RENDERS across the threshold (`Badge:ok` → `Badge:warn`), so a reactive dimension genuinely resolves and re-renders in a real app. Note precisely what that is NOT: **neither gate asserts the rendered COLOUR** — XCUITest and the Compose test tree cannot read it, and the device tests say so in their own comments rather than implying otherwise; colour PRESENCE is locked by an emit test (`native-text-reactive-color-parity`), which is a compile-level claim. The STATIC cascade is now asserted too, but on ANDROID only: a `size` dimension driving `width` lowers to `Modifier.width(120.dp)` / `width(240.dp)` and Compose's `getBoundsInRoot()` reads real layout bounds, so a dropped or ignored modifier is visible. iOS cannot make that assertion — XCUITest exposes an element's ACCESSIBILITY frame, which hugs the content: the same shape measured 52.7/36.0pt with the ids on Texts (the glyph widths of "narrow" and "wide") and 9.7/13.0pt on Stacks, never the 120/240 the modifier requested, so any band wide enough to pass would admit a dropped modifier. That limitation is recorded in the iOS test file rather than papered over, and a screenshot-diff instrument is the tracked follow-up. So two of roughly five substantial mechanisms have device evidence — reactive dimension re-render on both platforms, static cascade geometry on Android — hence 0.2, not 0. **What is NOT: `styled()`, `Element`, `coolgrid`, `attrs`, static-only dimension cascades, `defineTheme` tokens and typography have no native example and no device assertion at all**, so theme-token resolution and the static style pipeline have never rendered on a device. Compile-proven is the weaker claim here: a token resolving to the wrong colour compiles perfectly. Weight 6 = less than Core UI (10, the primitives themselves), equal to Forms and Animation **`defineTheme` tokens + `styled(Prim)` are now DEVICE-PROVEN on both platforms by GEOMETRY** (router-demo `/styles`): two styled cards take their padding from DIFFERENT token leaves (`spacing.sm`=8, `spacing.xl`=40), and the assertions pin the token VALUES — Android measures the start-aligned child offsets (delta = xl−sm = 32dp exactly); iOS measures the stack's VERTICAL gaps (title→sm = spacing+smPad = 20pt; sm→xl = smPad+spacing+xlPad = 60pt), because a live frame dump showed iOS a11y frames HUG glyphs — container padding is horizontally invisible to XCUITest (the #2593 lesson, remeasured before asserting), while padded boxes consume vertical space exactly. Token-flip bisected on BOTH platforms (xl 40→8: Android delta collapses to 0.0dp, iOS gap reads exactly 28 = 8+12+8); restored → full unions 11/11 both. Closing this also surfaced that the documented web `defineTheme` ("identity on web") did not EXIST — no package exported it, so a shared source using the styling vocabulary could not build for web at all (the useGeolocation resolvability class); it now ships from `@pyreon/styler`, typed.s **`@pyreon/coolgrid` and `@pyreon/elements` `Element` are now DEVICE-PROVEN by geometry on both platforms** — the two named gaps that had no native example at all. The router demo's `/styles` page lays out an ASYMMETRIC 3/9 twelve-column split (asymmetric on purpose: a 6/6 split cannot distinguish a correct grid from a dropped or defaulted span). Android reads the columns' real widths as fractions of the row (0.25 / 0.75); iOS reads each column's glyph CENTRE against the screen (12.5% / 62.5%), which pins both spans at once — a container's WIDTH stays invisible to XCUITest a11y frames, but where a glyph sits is a real layout fact. `Element padding={4}` is asserted by the marker-to-child vertical offset (12pt stack gap + 16pt padding) on both. Bisected per platform: span ignored → Android reads 0.5 of the row; padding modifier dropped → iOS reads 12.0pt instead of 28. **Building it found TWO real Compose bugs the emit tests could not see, both of which made the grid silently wrong in real apps:** (a) a span lowered to `fillMaxWidth(size/12f)`, but a Row measures each child against the REMAINING width, so fractional fills COMPOUND — 3/12 then 9/12 lays out as 25% + 56% and the row never adds up; it now lowers to RowScope `weight(size)`, an exact division and the semantic twin of Swift's `containerRelativeFrame(count:span:)`. (b) a `<Col>`'s `data-testid` landed on the INNER stack while the width lived on the wrapper Box, so the sized node was unaddressable and the column measured 7.2dp of a 308dp row — the `<Link>` identifier-drop class again. The emit test asserted the OLD fillMaxWidth string and passed throughout, which is exactly what a compile-level assertion can do: confirm the code agrees with itself. **Typography-from-tokens is now DEVICE-PROVEN by glyph geometry, and reaching it meant fixing TWO compiler gaps, not writing a missing example**: `GROUP_ALIAS` knew only color/spacing/radius — a `fontSize`/`fontWeight` group in `defineTheme` was structurally unresolvable, so `font-size: ${(t) => t.fontSize.display}` warn-DROPPED while the padding token beside it resolved; and `collectTheme` hand-enumerated the three old groups, so even after the groups joined the table the app's parsed entries were silently discarded before merge — `fontWeight.bold` kept "working" only because the DEFAULT scale carries bold:700, the masked-by-default shape. The proof: two lines render the SAME glyph at sizes from different token leaves (body=16, display=34, both deliberately absent from the DEFAULT scale so the rendered sizes can only be the app's declaration), and the glyph-box HEIGHT ratio pins both values — iOS a11y frames hug glyphs, so height is real geometry there even though container widths are not. Token-flip bisected on device: display 34→16 collapses the ratio to exactly 1.0 (19.33/19.33pt) with the diagnostic naming it; restored, ~2.1 passes. **Rendered COLOUR is now asserted on ANDROID** — the earlier "unreadable by both harnesses" claim was stale the day the Media row shipped its pixel instrument: `captureToImage` reads the accent chip's drawn background (~#ff3b30 at the centre), so "a token resolving to the wrong colour compiles perfectly" is closed on one platform. iOS colour remains existence-only (XCUITest cannot read pixels; the screenshot-diff instrument stays the tracked follow-up). Still absent: `attrs` and static-only dimension cascades have no native example. **`@pyreon/attrs` — the row's last named absent with no native example at all — is now DEVICE-PROVEN by geometry on both platforms.** `attrs(Stack).attrs({ gap: 5 })` accumulates a DEFAULT prop over a base; the use site passes only `padding`, so the card's measured child spacing (20pt/dp) can ONLY be that default surviving the merge, and the use-site padding proves the merge ORDER (use-site wins). Bisected on device: renaming the default key so the chain contributes nothing collapses the gap to 2.0pt and the test names it ("~12 means the attrs chain was dropped and the parent page's gap applied"); restored, ~20 passes. Android reads the same geometry through `getUnclippedBoundsInRoot` and rides the required gate. What remains genuinely open in this row: static-only rocketstyle dimension cascades, and iOS rendered COLOUR (XCUITest cannot read pixels — the Android pixel instrument covers that half; a screenshot-diff instrument stays the tracked follow-up). **iOS rendered colour and static-cascade geometry are now read from screenshots (STY-1 and STY-2, #4592):** `test_rocketstyleRenderedColourOnDevice` reads the badge's `ok` and `warn` colours and the chip's fill with `colorPixels`, and `test_rocketstyleSizeDimensionMeasuredFromScreenshotBand` measures the `size` dimension's 120pt and 240pt bands. This closes the iOS colour and static-cascade gaps named above. The pressed colour is still asserted on Android only. What remains is STY-C1, out of native scope by architecture. |
| Offline / sync | 3 | 0.75 | **The CRDT layer runs natively and converges on a device, on both platforms** — this row said `@pyreon/sync` was web-only while a native engine (`packages/fundamentals/sync/native/{swift,kotlin}`: `PyreonCrdt`, `PyreonSyncedSignal`, `PyreonSyncTransport`, `PyreonSyncWebSocketChannel`, wire-compatible with the web `pyreonAdapter`, not Yjs) had shipped and been device-asserted since #3642: the tasks toolkit renders a `syncedSignal` (`toolkit-synced`) and merges a peer document's ops through `doc.applyOps(peer.encodeState())`, and both device tests assert the key written ONLY on the peer is visible through the map handle (`toolkit-crdt-map` = `true`, iOS `PyreonTasksUITests.swift`, Android `TasksAppInstrumentedTest.kt`) — reading back one's own write would pass against a plain Map. 0.35 → 0.5 corrects the row. The OFFLINE-FIRST half, which is the part a real app actually depends on, is now DEVICE-PROVEN and was the reason this row read 0.0 while the capability half-existed. **Durability:** a record written with no network survives and is re-read from the database — iOS across REAL process death (`app.terminate()` then a cold launch), Android across an activity relaunch. **Connectivity:** `useOnline()` is asserted as a live FLIP on one Android device (radios down → `Online: false` → radios up → `Online: true`); asserting only the online state would pass on a hook hard-wired to `true`, which is exactly what Android's was. The iOS Simulator has no supported per-app network toggle, so that half is Android-only by tooling, not by omission. **Two real bugs fell out of writing it.** (1) `useOnline()` on Android had NO live monitor at all: `PyreonNetworkStatus` shipped as a pure container defaulting to `true` with a `start(register)` seam the app was expected to wire, and nothing wired it — so the hook reported online forever regardless of the device. Fixed with a self-installing `rememberPyreonNetworkStatus()` that registers a real `ConnectivityManager.NetworkCallback` and tears it down on leave (the same shape, and the same lesson, as the geolocation registry: a default that requires a step nobody takes is not a default). Bisected on device — reverting to the inert container times out waiting for the flip. (2) `const found = db.get(c, id); if (found)` — read a row, branch on whether it exists, the single most common database shape — compiled on NEITHER target until `database.get` joined `SERVICE_METHOD_RETURNS`. Remaining: a replay-on-reconnect queue, Android durability across real process death, and `syncedText` / `syncedList` / `syncedStore`, which have no native lowering **Offline durability across real Android process death (OFF-3, #4576):** the offline page's database write survives the force-stop in `process-death-android.sh` and is read back in a new process. **Convergence over the native WebSocket channel (OFF-1):** `connectPyreonSync(doc, webSocketChannel(url))` lowers to `PyreonSyncTransport`; against a local relay (`examples/native-tasks/scripts/sync-relay.ts`) a relay write updates the synced value on the device, a device write reaches the relay, and after `disconnect()` a later relay write no longer arrives (`SyncRelayUITests.swift`, `SyncRelayInstrumentedTest.kt`). |
| Maps / geolocation | 3 | 0.7 | **`useGeolocation` BEHAVIORAL R4 on iOS** — the counter renders `<Text>Geo: {geo.latitude()}</Text>` and its XCUITest taps Locate, then asserts the RENDERED coordinate matches a `simctl location`-injected fix. That requires the whole chain to have run on-device (tap → real CLLocationManager watch → CoreLocation fix → `@Observable` update → SwiftUI re-render), which is a stronger claim than the biometric gate's denied-path proof. Bisect-verified AT THE DEVICE LEVEL: injecting London (51.5074) makes it fail after polling 25s; restoring 37.3349 makes it pass — so it genuinely reads the fix rather than passing vacuously. **LOCAL Simulator pass, NOT CI-gated** — the same disclosed footing as the i18n row. CI cannot make it deterministic: `simctl privacy grant location` only sticks for an ALREADY-INSTALLED app, and xcodebuild installs during the test run, so on a clean runner the grant is a no-op and iOS prompts. An interruption monitor did not close it either. The assertion is therefore gated on `PYREON_GEO_FIX_INJECTED`, which `examples/native-counter/scripts/geo-device-test.sh` sets after installing the app and injecting a location; the CI run proves emit + launch + tap-without-crash and claims nothing more. Stated plainly because for three rounds this test passed locally, failed in CI, and was described as proof. Raising this row needed THREE fixes before a line of the test could be written: the web half did not exist so the import did not resolve at all; `geo.start()` did not build on Android (Swift's is 0-arg, Kotlin's took a host closure) and `native-counter/android` compiles the SAME source; and an interpolated `Double?` rendered `Optional(37.3349)`. Only the last would have been visible from the test. **The Android device test now EXISTS AND PASSES (0.3 → 0.5)** — and writing it surfaced that the Android half was not merely unasserted but BROKEN: nothing ever installed `AndroidLocationSource`, so `geo.start()` errored “assign PyreonGeolocationRegistry.source” on every real device while the emit compiled green. Fixed structurally with `rememberPyreonGeolocation()` (the emit's new lowering), which SELF-INSTALLS the platform LocationManager source exactly like `rememberPyreonStorage` (“a default that requires a step nobody takes is not a default”); guarded, so an app-chosen registry source wins. The instrumented test is fully self-contained — it grants ACCESS_FINE_LOCATION + the mock-location appop via UiAutomation, registers a TEST GPS provider, taps Locate through semantics (below the API-33 fold), and injects fixes inside the wait loop — then asserts the RENDERED “Geo: 37.422”, the same full-chain claim as the iOS twin (start → LocationManager → AndroidLocationSource → Compose re-render). Emit-revert bisected (bare `remember { PyreonGeolocation() }` → the test fails; restored → passes). `PyreonGeolocationAndroid.kt` also joined the verify-kotlin gate (it had NO Linux-PR typecheck coverage at all — a pre-existing hole its siblings didn't have). **Outstanding:** **`useMap` — the web half now EXISTS (`@pyreon/hooks`, state-only: camera + markers + selection, mirroring `PyreonMapState` exactly, so it needs no mapping library), and `map.moveTo(…)` / `map.removeMarker(…)` now COMPILE on Swift (they emitted positionally against labelled Swift signatures — the same defect #2514 fixed for `PyreonDatabase`, which had been fixed in a database-shaped way that left every other service exposed). This does not move the fraction, which measures device proof: there is **no device test for `useMap` on Android**, and on iOS `MapViewUITests.swift` covers the map view that draws its state.** **A map view on iOS (MAP-2):** `<MapView>` renders a `useMap` state with SwiftUI `Map` (no key needed), and the nominal camera and marker calls now lower (`MapViewUITests.swift`). The Android view is MAP-3. |
| Payments | 2 | 0.4 | **A StoreKit 2 edge on iOS, proven against a local store (PAY-1, #4904).** `usePayments().connectStore(productIds)` loads products in the given order, `purchase(id)` runs `Product.purchase()` and finishes the verified transaction, and ownership is read from `Transaction.currentEntitlements` at connect and on `restore()`. A hosted unit-test target in native-router-demo drives the real container against `PyreonPayments.storekit` with `SKTestSession`: load in order, purchase then owned, a fresh container restores, an unloaded id fails by name. No Apple account is involved, and nothing is proven against the live App Store. **Android has no store edge:** Play Billing needs a Play Console account (PAY-B1), so `connectStore` sets a named error, the compiler warns when the source calls it, and `PaymentsInstrumentedTest.kt` asserts that error rather than an invented purchase. Web reports that there is no platform store. |
| Background / push | 3 | 0.45 | The RECEIPT half is now device-proven on both platforms, and reaching it meant fixing the same never-wired class `useOnline` had: both runtimes shipped pure containers with a `start(register)` seam the app was expected to wire, nothing wired it, and `usePush()` rendered its initial state forever — with zero warnings. The runtime file's own header argued the whole capability had to be injected because the APNs token lands in the AppDelegate; that is true of the token and only the token. **iOS:** the no-arg `start()` the emit now calls from `.onAppear` installs a container-owned `UNUserNotificationCenter` delegate + requests authorization — and `xcrun simctl push` injects a REAL APNs payload through exactly that pipeline, credential-free, so the assertion covers system delivery → delegate → container → SwiftUI re-render (`scripts/push-device-test.sh`; the plain CI run proves render + start-without-crash and claims nothing more, the geo-script footing). **Android:** `rememberPyreonPushNotifications()` registers a NOT_EXPORTED BroadcastReceiver on `PYREON_PUSH_ACTION` — the app-internal delivery seam an FCM service forwards into — and the instrumented test (same UID) broadcasts through the real Binder path and asserts the Compose re-render, with the action string imported from the runtime's constant rather than retyped. **Not proven, stated plainly:** the APNs/FCM TRANSPORT itself (needs store credentials — `start(register:)` stays the app-wired path and the first start of either kind wins), the device token (nil on the self-owned path), background execution on iOS (see below). **Background work has a vocabulary and an Android runtime (BG-1, #4904):** `useBackgroundTasks()` (`schedule`, `schedulePeriodic`, `cancel`, `isScheduled`, `runs`, `lastRun`) runs on WorkManager on Android, device-asserted by `BackgroundTasksInstrumentedTest.kt` with `androidx.work.testing`, which reads WorkManager's own `WorkInfo` so a runtime that skipped WorkManager fails by name. WorkManager is opt-in wiring: `pyreon-native wire` adds the dependency and the R8 keep rules only for an app that uses the hook. On iOS the tasks run in-process while the app is alive (`BackgroundTasksUITests.swift`) and the compiler names the limitation; `BGTaskScheduler` is not wired. |
| Release & distribution (archive/signing/store) | 5 | 0.6 | **The ANDROID release path is now device-proven two ways and rides the required Android job** (this row was added at 0.0 one PR earlier — it had been missing from the denominator entirely). Lane 1, the exact-bytes claim: `release-smoke.sh` boots the UNTOUCHED release APK (full R8 shrink+obfuscate+optimize, signed with a SELF-GENERATED keystore — credential-free by design, Play App Signing re-signs store uploads; a real upload key drops into the same `keystore.properties`) and asserts a REACTIVE Compose text landed in the accessibility tree via uiautomator, with no instrumentation relationship at all. Lane 2, the behavioral claim: `gradle -PpyreonReleaseTests connectedCheck` re-runs the FULL instrumented suite against the signed release build; the tested build applies `-dontshrink` + scoped `-keepnames` (the test frameworks resolve the stdlib/coroutines/tracing/compose hooks from the APP's classpath, which R8 strips — found FOUR classes deep, one NoClassDefFoundError at a time, before the shape was recognized; the app's own code and the `com.pyreon.*` runtime stay fully OBFUSCATED, the half of R8 that exercises Pyreon's claim). `assert-release-lane.sh` closes three silent-vacuity holes (minify dropped / toggle removed → silent debug retest / runner crashed at startup with 0 tests — all observed shapes), and the debug→release signed-install transition (`INSTALL_FAILED_UPDATE_INCOMPATIBLE`) got uninstall boundaries after the local bisect hit it. All three arms bisect-verified with restore. **iOS: the repo's first DEVICE-SDK compile** — `archive.sh` builds the app + both Pyreon Swift runtimes for real arm64-ios via `xcodebuild archive` (generic/platform=iOS) and asserts the `.xcarchive` contains an arm64 executable; UNSIGNED by design (exporting an .ipa needs an Apple Developer account), so the archive is never RUN — the iOS half contributes compile-proof, not R4, and the fraction counts it as 0. Scaffolded apps ship the same Android lane (`npm run release:android`; the scaffold also gained the `.gitignore` it never had — signing material was committable). Still absent: iOS signed export + on-device run (Apple Developer account), Play/App Store submission (both store accounts), any versioning surface beyond static versionCode. 0.3 = the Android signing+release-run share of this row, proven; everything else is the open remainder **An Android App Bundle is built and installed the way Play delivers it (REL-1, #4596):** `examples/native-todomvc/scripts/aab-smoke.sh` runs `bundleRelease`, checks that the bundle carries its R8 mapping, builds split APKs with `bundletool build-apks --local-testing`, installs base plus config splits and runs the release launch check against them. Nothing is uploaded to Play (REL-B3). The CI step had not yet run when this was scored. **The iOS UI suite in the Release configuration (REL-2):** the TodoMVC suite runs against the Release build on the Simulator, the twin of the Android release lane, and `assert-ios-release-lane.sh` refuses a vacuous pass (no Release product, a Debug-shaped one, an `.xctestrun` outside Release-iphonesimulator, no passing test). The CI step had not yet run when this was scored. **One version source (REL-3, #4904):** one version source drives `versionCode` / `versionName` on Android and `CFBundleShortVersionString` / `CFBundleVersion` on iOS (`version.xcconfig` plus a Gradle reader), locked by `version-source.test.ts`. It has no device step of its own; the keys reach the built apps in the CI builds. |
| Crash reporting & observability | 3 | 0.7 | **The credential-free half now EXISTS and lowers to both targets — this row read `0.0 / ABSENT — no vocabulary at all. No useCrashReporter` while `useCrashReporter()` shipped, was exported from `@pyreon/hooks`, and was wired in BOTH emitters.** The matrix gate only checks that the headline equals the column sum, so it is structurally unable to catch a false ROW; this one was caught by reading the table against the code. What exists: capture (web `window.onerror`/`unhandledrejection`, iOS `NSSetUncaughtExceptionHandler`, Android `Thread.setDefaultUncaughtExceptionHandler` chaining to the previous handler), persistence (localStorage / Application Support / app files dir), and rehydration of the previous session's report on next launch — and the emit auto-starts it on the stable host, the same never-wired-class fix `useAppState` needed. **Symbolication now exists and is proven with the real tools on real release artifacts (0.2 → 0.3):** the release lanes RETAIN the symbols per build — Android `symbols/android/<versionName>-<versionCode>/mapping.txt` after every `assembleRelease`/`bundleRelease` (proven: a real R8-minified `native-todomvc-android` release APK, whose dex carries `r8-map-id-<id>` as every class's SourceFile, filed its 27 MB mapping there), iOS `symbols/ios/<version>-<build>/<App>.app.dSYM` from the device-SDK archive with a UUID check against the binary (proven on `native-todomvc-ios`); every report carries the build identity (`build` app id/version/build number; Android `mappingId` lifted from the R8 frames; iOS `image` LC_UUID + load address + arch and the raw `addresses`); and `pyreon-native symbolicate` picks the matching mapping/dSYM by that identity and runs R8 `retrace` / `atos`, refusing another build's symbols. Proven end to end on the HOST: the shipped `PyreonCrashReporter.kt`, R8-minified, threw uncaught on the JVM and its persisted `at b.a.a(r8-map-id-…:3)` retraced to `CheckoutService.rejectCode(ProofApp.kt:15)` (inlined frame recovered); the shipped `PyreonCrashReporter.swift` caught a real NSException in a stripped binary and `atos` resolved its frames to `main.swift:13`; an address inside the archived app's dSYM resolved to `TodoApp.addTodo() (TodoApp.swift:32)`. **Capture is device-asserted since CRA-3 (below), and a release-build device crash is symbolicated end to end since CRA-5 (#4904):** the release crash lanes crash a Release build of native-todomvc on a Simulator and an emulator and symbolicate the persisted report to the throwing line in `ReleaseCrashLane.swift` and `ReleaseCrashLane.kt`; each lane fails if the raw stack already names the source or the symbolicated one does not. Frames resolve to the generated Swift/Kotlin, not to the `.tsx` line (no per-line source map). Still absent: background execution telemetry, and signal (iOS) / NDK (Android) crashes, disclosed out of v1 scope. The vendor TRANSPORT is app-wired by design via `setCrashTransport` / `PyreonCrashTransportRegistry` — the framework never fakes an upload — so it is not counted as missing here. **An uncaught exception captured on a device and reported on the next launch (CRA-3):** an `NSException` on iOS (`CrashCaptureUITests.swift`) and a JVM crash on Android (`CrashCaptureInstrumentedTest.kt`, driven by `examples/native-tasks/scripts/crash-device-test.sh`). **A handled error recorded on a device (CRA-2, a re-score of evidence in the required device jobs since #3642):** in native-tasks, `recordError` returns and the next statement runs on both platforms; on iOS the report is back after a real process restart that keeps the app's files (`PyreonTasksUITests.swift`), and on Android the report is on disk with the recorded message, in a directory the orchestrator cleared before the test (`TasksAppInstrumentedTest.kt`).
| Charts (plot engine) | 5 | 0.7 | **`@pyreon/charts` renders natively.** Every engine module (bar/line/area/points and their stacks, pie, funnel, treemap, sunburst, tree, river, polar, sankey, graph, chord, heat, candlestick, boxplot, calendar, gantt, parallel, single-axis, geo, the chrome, the a11y description, decimation, zoom, brush, the visualMap strip) is generated into `PyreonChartEngine.swift/.kt`, byte-locked against a fresh generation and compiled by real `swiftc` and `kotlinc`. Every host lowers to `PyreonChartCanvas` — the data-prop, accessor and frame hosts, `<PlotChart marks>`, the `<Chart>` grammar, and `<MapChart>` from a precomputed `GeoShape[]`. Device-asserted on both platforms in the required `native-device` job: 20 of the 22 hosts render, with behavioural reads for funnel and radar taps, boxplot picks, gauge and dataZoom state, map roam (pixel diffs), toolbox zoom, `saveAsImage` and the universal-transition row toggle. **Why not 1.0:** the web-only-by-mechanism props (`keyboard`, `accessibleTable`, hover events, `crosshair`, `link`, `facet`) warn by name; `<ChordChart>` and `<SingleAxisChart>` have no device test; the heatmap `visualMap` drag and candlestick zoom have no device assertion since the option gallery was removed |

**Weighted totals (2026-07-08 baseline; M2.3 + M3.1 + M3.2 + M3.2b + M3.3 + M2.2 + a11y-label + M2.2b + M2.4-i18n + M2.5-colorScheme + M2.6-machine + M2.7-animations + M2.8-transitiongroup + M3.5-biometrics applied):** device-proven (R4+) coverage
**≈ 85%** (107.2 / 126 — gated: `scripts/check-multiplatform-matrix.ts` recomputes Σ(weight × fraction) from the table above and fails validate-fast + CI when this headline disagrees; before the gate this page carried three disagreeing self-ratings at once (a 66/100 status, a ≈72% headline, and a table that actually summed to 83.0 / 113 ≈ 73%). **+0.6 from correcting a FALSE ROW (Crash reporting 0.0 → 0.2): the row read `ABSENT — no vocabulary at all. No useCrashReporter` while `useCrashReporter()` shipped, was exported, and was wired in both emitters. The gate compares the headline against the column SUM, so it is structurally unable to catch a row that misdescribes itself — only reading the table against the code does. A row claiming a capability is absent is as wrong as one claiming it is proven.** **+1.25 from re-scoring four rows on evidence already in the device lanes (Road to Stable NET-1, AUT-1, A11Y-1, I18N-1): Networking 0.8 → 0.85, Auth 0.55 → 0.6, Accessibility 0.55 → 0.6, i18n 0.55 → 0.65 — each row's text now names the tests and PRs.** **+0.85 from correcting two more rows against their own tests (Road to Stable audit): Gestures 0.8 → 0.9 (pan and pinch had been device-asserted on both platforms since #4062 while the row still listed them as absent) and Offline / sync 0.35 → 0.5 (a native CRDT engine converges on both devices since #3642 while the row called `@pyreon/sync` web-only).** **+0.3 for Crash reporting (0.2 → 0.3): release builds retain R8 mappings and dSYMs per build, reports carry the build identity, and `pyreon-native symbolicate` turns a release stack back into source names — proven with real R8 retrace and atos on real release artifacts, still with no device-captured crash.** **+7.7 from the 2026-11-17 native batch's device proofs, each scored only as far as its PR proves: Lists 0.85 → 0.95 (LST-1, #4601), Navigation 0.8 → 0.9 (NAV-1, #4602), Storage 0.7 → 1.0 (STO-1 #4576, STO-2 #4584), Offline / sync 0.5 → 0.55 (OFF-3, #4576), Adaptive 0.6 → 0.85 (ADP-2 and ADP-1, #4586), Animations 0.6 → 0.7 (ANI-1, #4589), Styling 0.75 → 0.95 (STY-1 and STY-2, #4592), Platform APIs 0.85 → 0.88 (the Android half of API-1, #4595) and Release & distribution 0.3 → 0.4 (REL-1, #4596). Storage, Adaptive and Styling become Beta; Release & distribution becomes Experimental.** **The denominator grew again, and the headline fell (≈73% → ≈69%): two rows a shippable app cannot skip — Release & distribution (weight 5) and Crash reporting & observability (weight 3) — were missing from the table entirely, both at 0.0.** Omitting the shipping path made every percentage flattering rather than true; the drop is a correction to the measurement, not a regression in the product. Increment history: **+1.5 for the Release & distribution row (0.0 → 0.3): the Android release path device-proven two ways — the untouched fully-R8'd artifact boots and renders reactively, and the full instrumented suite passes against the signed obfuscated release build — plus the repo's first iOS device-SDK compile (unsigned arm64 .xcarchive; compile-proof only, counted 0). Building it surfaced five real defects, including a four-class-deep cross-APK linkage chain and a scaffold with no .gitignore at all**, on top of **+0.6 for the Styling row (0.65 → 0.75): `@pyreon/attrs` device-proven by geometry on both platforms — the row's last named absent with no native example, closed with a default-prop merge whose gap is measurable and whose neutered form fails decisively**, on top of **+0.3 for the Forms row (0.75 → 0.8): the Kotlin-only onSubmit self-reference gap — the "clear the field after submit" idiom that did not compile on Android at all — fixed by mirroring Swift's post-init assignment, compile-bisected against the recorded error and device-asserted in the finance app**, on top of **+0.5 for the Platform-APIs row (0.8 → 0.85): app lifecycle device-proven on both platforms, and the THIRD member of the never-wired class — PyreonAppState wired real OS lifecycle notifications nothing ever started; the sticky wasBackgrounded flag makes the fix an end-state assertion no frozen container can fake**, on top of **+0.3 for the Forms row (0.75 → 0.8): the Kotlin-only onSubmit self-reference gap — the "clear the field after submit" idiom that did not compile on Android at all — fixed by mirroring Swift's post-init assignment, compile-bisected against the recorded error and device-asserted in the finance app**, on top of **+0.6 for the Media row (0.45 → 0.6): the `<Video>` canonical primitive exists — AV playback had NO vocabulary at all — and playback STATE is device-proven on both platforms through the real AVPlayer/ExoPlayer pipelines; building it surfaced that the create-multiplatform Android template was missing the okhttp artifact the runtime srcDir already required, which the next npm release would have turned into every scaffolded app failing to compile**, on top of **+0.9 for the Styling row (0.65 from 0.5): typography-from-tokens device-proven by glyph geometry on both platforms and rendered COLOUR asserted at the pixel on Android — and reaching typography meant fixing two compiler gaps (the fontSize/fontWeight groups did not exist in the token resolver, and collectTheme's hand-enumerated group copy silently discarded app-declared entries — masked because fontWeight.bold rode the DEFAULT scale)**, on top of **+0.9 for the Background/push row (0.0 → 0.3): the push-receipt half device-proven — a real `simctl push` APNs payload through the system pipeline on iOS, the broadcast delivery seam on Android — and building it found the same never-wired class as `useOnline`: both runtimes shipped pure containers whose `start(register)` seam nothing wired, so `usePush()` rendered its initial state forever with zero warnings; the APNs/FCM transport, the device token, and background execution stay honestly at zero (credentials / no vocabulary)**, on top of **+1.05 for the Offline/sync row (0.0 → 0.35): offline-first durability + connectivity device-proven, closing the last true zero not blocked on credentials — and it found that `useOnline()` on Android had no live monitor at all, plus a database presence check that compiled on neither target**, on top of **+1.0 for the Platform-APIs row (0.7 → 0.8): inbound deep links shipped and device-proven on both platforms, cold and warm — a capability that had no vocabulary at all, closed with a runtime-only change that needs no compiler or emit change**, on top of **+0.9 for the Styling row (0.35 → 0.5): coolgrid + Element device-proven by geometry on both platforms, per-platform bisected — and building it found TWO real Compose layout bugs (compounding fractional widths in a Row; a test id on the wrong node) that every emit-level assertion had passed straight over**, on top of **+0.75 for the Auth row (0.4 → 0.55): session rehydration device-proven on both platforms and in both directions (restore across iOS process death / Android activity relaunch + cold-instance decrypt; sign-out clearing the persisted token), each half bisected on device — and building it found THREE real emit bugs that made the natural authoring shapes uncompilable on both targets**, on top of **+0.9 for the Animations row (0.45 → 0.6): asymmetric enter/leave shipped across all three targets and device-proven by an opposite-configs-at-one-instant assertion on Android — and the arc found that the numeric timing vocabulary had never existed on WEB at all, so one shared source animated differently in a browser than on a phone**, on top of **+0.8 for the Media row (0.25 → 0.45): remote images device-proven at the RENDERED-PIXEL level on both platforms (a red fixture PNG over real HTTP; server-down/emit-strip bisected) — and the page surfaced that remote images were dead-on-arrival in real apps (no ATS exception on iOS, no Coil artifact on Android)**, on top of **+0.75 for the Accessibility row (0.3 → 0.55): roles + hidden device-proven — the button ROLE lands in both real accessibility trees (iOS trait→element-type derivation, Android Role.Button semantics), the header role + hidden land in Android's semantics tree, both emitter-stripped bisected on device**, on top of **+1.2 for the Lists row (0.7 → 0.85): the 10k-row list device-proven on both platforms (creation, laziness, deep reachability) — and the page found a real Array.from-lowering bug (unseeded index param → tuple emit, uncompilable on both targets)**, on top of **+0.6 for the Maps/geolocation row (0.3 → 0.5): the Android geolocation device test exists and passes — and surfaced that the Android half was BROKEN (empty source registry), fixed structurally with the self-installing `rememberPyreonGeolocation()`**, on top of **+0.8 for the Gestures row (0.6 → 0.8): the swipe vocabulary shipped end-to-end and device-proven with REAL injected gestures on both platforms — and the three-way status separability caught a real SwiftUI coexistence bug (simultaneous drag lost the write race to the Button's touch-up-inside action) on the first device run, fixed with `.highPriorityGesture`**, on top of **+1.0 for the Adaptive row (0.4 → 0.6): responsive prop values device-proven — Android's live wm-resize class FLIP on one device, iOS compact half, branch-swap bisected**, on top of **+0.75 for the i18n row (0.3 → 0.55): interpolation + plural-rule selection device-proven on both platforms, runtime-bisected**, on top of **+0.9 for the Animations row (0.3 → 0.45): duration/easing config lowers on both targets, device-timing-proven on Android's deterministic clock, config-strip bisected** (iOS timing disclosed as un-assertable through the a11y tree), on top of **+0.9 for the Styling row (0.2 → 0.35): `defineTheme` tokens + `styled(Prim)` device-proven by geometry on both platforms, token-flip bisected** (and the missing web `defineTheme` shipped), on top of **+1.2 for the Networking row (0.5 → 0.65): `useWebSocket` echo round trip device-proven on both platforms** (the send→server→receive→re-render chain through URLSession/OkHttp; server-kill bisected), on top of **+1.5 for the Forms row (0.5 → 0.75): `useFieldArray` built end-to-end and device-proven on both platforms** (runtimes + lowering + keyed-For integration; the accessor-unwrap seam makes a paren-keeping emit uncompilable), on top of **+1.75 for the Storage row (0.45 → 0.7): `useSecureStorage` device-proven on both platforms** (iOS Keychain terminate+relaunch survival; Android cold-instance decrypt + encrypted-at-rest — closing a sub-capability that was three-quarters missing: warn-drop emit, no real Android backend, no web half), on top of **+2.0 for the Core-UI row closure (0.8 → 1.0, now COMPLETE: all 15 non-media canonical primitives behaviourally device-asserted, Layer/Spacer/Heading by geometry on both platforms)**: the four canonical primitives this table had named as gaps (Modal/Toggle/Scroll/Link) are now device-asserted, and TWO of them were blocked by emit bugs that only a real simulator could surface — `<Modal>` anchored `.sheet` to an `EmptyView()` host so it never presented on iOS, and `<Link>` dropped `data-testid` before it became `.accessibilityIdentifier`, making the element unqueryable and therefore unassertable. Both emitted valid, typechecking Swift the whole time, which is precisely the class R1–R3 cannot see. Prior increments follow:  — the Platform-APIs row's +1.0 each for haptics/share/link/notifs, +1.0 for `useSizeClass()` (M2.2), +0.45 for the `accessibilityLabel` device assertion, +1.0 for the adaptive Stack↔Inline layout (M2.2b), +0.9 for the `createI18n` translation device assertion (M2.4), +1.2 for the `<Transition show>` animation device assertion (M2.7), +0.6 for the `<TransitionGroup>` animated-list device assertion (M2.8), plus **+1.0 for the `useBiometrics()` async-lowering device assertion (M3.5)** (the Platform-APIs row moved 0.4 → 0.5 as the M4.5 `await hook.method()` lowering — the keystone for the whole async-platform-API tier — was proven to RUN on-device, not just compile, via a biometric gate whose deterministic denied path flips an observable text; the biometric SUCCESS path + Android real `BiometricPrompt` stay follow-ups) and **+1.0 for the `useImagePicker()` device assertion (M3.4)** (the row moved 0.5 → 0.6 as the first CAMERA/photo-library capability landed with a behavioural iOS round trip and a real — not scaffolded — Android launcher emit) and **+1.0 for the `useFilePicker()` device assertion (M3.8)**: the row moves 0.6 → 0.7 as the files/documents capability lands (the document sibling — UIDocumentPicker / SAF OpenDocument), same behavioural iOS round trip + real Android launcher emit, leaving the pick-a-real-file path, the Android round trip, and file SAVING (M3.8b) as disclosed follow-ups. `useColorScheme` (M2.5) + `createMachine` (M2.6) landed device-proofs that deepened already-recorded rows so neither moved the fraction. **The denominator grew, and the headline fell: ≈53% → ≈51%.** A `Styling & design system` row (weight 6) was added because it had been missing entirely — the whole `styled` / `elements` / `coolgrid` / `attrs` / rocketstyle / theme-token surface lowers to both targets and is documented as supported, yet had no row and so sat outside the denominator. Its fraction is **0.2**: the rocketstyle-over-`Text` pattern with a reactive dimension flip IS device-asserted on both platforms at the RE-RENDER level (the counter's `StatusBadge` flips `Badge:ok` → `Badge:warn`; the rendered COLOUR is not asserted — the harnesses cannot read it, and those tests are explicit about that), while `styled()` / `Element` / `coolgrid` / `attrs` / `defineTheme` tokens / typography have no native example at all. (Drafted as 0.0 and corrected on review — the "nothing is proven" reading was true of the branch it was written on and false of main, where the badge had already landed. Overstating a gap is as wrong as hiding one.) Omitting a track a real app leans on heavily made every percentage here flattering rather than true, and this table is supposed to BE the denominator. The drop is a correction to the measurement, not a regression in the product. Before that, Then **+1.05 for `useDatabase` (Storage 0.3 → 0.45)** — the first device assertion for structured storage, and the one that required THREE emitter/runtime fixes before the test could be written at all: `get`/`delete`/`find` had no argument labels (never compiled), `db.insert({ id, fields })` lowered the record to an anonymous tuple (so the only WRITE never compiled either), and the default backend was in-memory (so nothing survived a relaunch). "No gated app renders FROM the database" turned out to have a cause rather than being an absence of effort. Before that, **+0.5 for `useAuth` (Auth 0.3 → 0.4)**, from the first REAL-APP device gate — `examples/native-finance/ios`, which asserts a COMPOSED flow (useForm validation → the useAuth transition → a store-backed route guard → a computed balance → a keyed `<For>` mutation) rather than one hook at a time. That gate immediately earned its place by catching a locale-formatting bug four demo apps could not: `Text("\(balance)")` selects SwiftUI's LocalizedStringKey overload, which formats numbers per locale, so a 2700 balance rendered "2 700" and disagreed with the web and Android builds of the same source — invisible below 1000, hence invisible to `Count: 0`); plus **+0.9 for the `useGeolocation` device assertion** (Maps/geolocation 0.0 → 0.3 — the row's first non-zero score; the fraction stays low because `useMap` has no DEVICE test at all and the Android half is compile-only, so 0.3 buys iOS geolocation and nothing else. `useMap`'s web half now exists and its `moveTo`/`removeMarker` now compile on Swift, which moves it from unbuildable to unproven-on-device — that is a real change but NOT a fraction change, because this number measures device proof. The headline does not move off ≈52% at this precision, which is the honest reading: one hook's device proof is a small share of a 113-point denominator). compile-proven (R2+) upper bound ≈ 71% — editorial, NOT machine-derived (the table has no R2 column): the prior ≈75%-of-113 estimate (~84.8 pts) plus the Android minified `assembleRelease` build proof (~1.5 of Release & distribution's 5) and nothing for Crash reporting, over the new 121-point surface — **+2.0 for a NEW Charts (plot engine) row (weight 5 at 0.4) — a track that had no row at all while every engine family and every host crossed; the denominator grows to 126 and the headline moves with it.** **+6.0 from the 2026-11-30 native batch** (98.5 → 104.5): NAV-2, FRM-1, the first half of FRM-3, NET-3, NET-4, the iOS half of API-1, the spring half of ANI-2, GES-1, ADP-3, OFF-1, MAP-2, REL-2 and CRA-3, each device-proven on its own branch; Crash reporting & observability moves from Not ready to Experimental.
i.e. roughly three-quarters of the weighted surface already *exists and
typechecks*, and about two-thirds is now *proven to behave* on a device —
the residual between the two columns is the assertion debt this table
exists to burn down.
**The production goal is 70–90% at R4+**; the gap between the two
numbers is, precisely, the roadmap: assert what exists (storage, auth,
services), then build what doesn't (platform APIs, animations, adaptive
layout, gestures beyond tap). The self-rating moves only on device
evidence — this table is where that evidence is ledgered.

### Per-hook device-behavior audit (M1.2)

The service-hook layer at per-hook granularity — same rung vocabulary,
same strictness (a hook that *runs* inside a green device test but has
no assertion on its behavior earns nothing). "In device app" names which
of the nightly-built apps (todomvc / counter / router-demo / tasks, plus
**finance** — the first REAL app in the gate rather than a demo) uses the
hook at all.

| Hook | In device app | Behavior asserted | Rung |
| --- | --- | --- | --- |
| `useFetch` | tasks | ✅ success (`lc-quote`) + error (`lc-error`) render | **R5** |
| `useForm` | tasks | ✅ validators, field bindings, submit gating (login error path) | **R5** |
| `useParams` / router nav + guards | router-demo | ✅ nav, typed params, auth gate | **R5** |
| `useStorage` | todomvc | ✅ persistence: `test_todosPersistAcrossRelaunch` (iOS, genuine terminate+relaunch) + `todosPersistAcrossActivityRecreation` (Android, activity recreation — honest scope: not full process death, and until 2026-07 there was nothing BEHIND that scope: the Android backend was an in-memory map, so the test was measuring the one form of persistence that needs no persistence layer. `FileStorageBackend` now backs it by default; the process-death assertion is still owed) | **R4→R5** |
| `useLoaderData` (loader auto-emit) | — | ❌ | R2 |
| `useAuth` | **finance** | ✅ the container's initial `status` renders (`signedOut`), and `beginSignIn()` drives the sign-in flow that reaches the guarded dashboard; **session rehydration device-proven both platforms, both directions** (#2620): sign-in persists to the platform secret store and a relaunch restores the session through the whole chain (secret store → auth container → the store flag the route guard reads → dashboard) with no typing — iOS across REAL process death, Android across activity relaunch + a cold `PyreonSecureStorage` decrypt — and sign-out provably CLEARS the persisted token (bisected: disabling the clear bounces the login screen straight back to the dashboard) | **R4** (iOS + Android) |
| `useDatabase` | **counter** | ✅ `db.insert` lands on-device (the rendered count advances by one) AND the record survives a genuine `terminate()` + relaunch — on the relaunched process `onMount`'s `db.count()` is the only source of that number. Asserted RELATIVE to the count at launch, because the Simulator keeps the app container between runs and an absolute assertion would pass once and fail forever after. Android asserts BOTH the write path (tap → the rendered count advances) and DURABILITY: a freshly-constructed `PyreonDatabase` over the app's own `filesDir` reads what the UI just wrote, and a fresh instance carries no in-memory state, so the record demonstrably came off the device's disk. The remaining delta vs iOS is narrow and named: AndroidJUnitRunner executes instrumented tests INSIDE the app process, so `am force-stop` would kill the runner too — the cold-launch `onMount` re-read is therefore iOS-only | **R4** (iOS relaunch; Android disk round-trip) |
| `useSecureStorage` | **router-demo** | ✅ write→read round trip renders; iOS: the secret survives a genuine terminate+relaunch (Keychain — the fresh process's mounted read is its only source); Android: a COLD `PyreonSecureStorage(context)` decrypts the UI's write AND the raw prefs value is ciphertext, not plaintext (encryption at rest). Both halves bisect-verified via an in-memory-default swap | **R4** (iOS relaunch; Android cold-instance + encrypted-at-rest) |
| `useWebSocket` | router-demo | ✅ echo ROUND TRIP on both platforms (#2614): send → live loopback echo server → receive → re-render, through the real transports (URLSession on iOS, OkHttp on Android); server-kill bisected. The device workflow boots the echo server for both the iOS and Android suites | **R4→R5** (both platforms) |
| `useGeolocation` | counter | ✅ behavioral on iOS (#2570) — the device workflow grants location privacy + injects a Simulator fix (`simctl location set`), and the rendered coordinates assert against the injected value; Android's device test exists and passes (#2569 made the Kotlin half real: the empty source registry was replaced by the self-installing `rememberPyreonGeolocation()`, killing the manual-`.start()` asymmetry for this hook) | **R4** |
| `useMap` | router-demo | ✅ iOS only: `<MapView>` renders the `useMap` state with SwiftUI `Map`, and `MapViewUITests.swift` asserts it (MAP-2). No Android map view yet (MAP-3) | **R4** (iOS) |
| `usePush` | — | ❌ (manual `.start()`) | R2 |
| `usePayments` | — | ❌ (manual `.start()`) | R2 |
| `usePermissions` | — | ❌ (unit-tested; no device use) | R2–R3 |
| `useClipboard` | — | ❌ | R2 |
| `useOnline` | — | ❌ (unit-tested emit + swiftc/kotlinc compile-proof of the shared `net()` accessor; no device use) | R2–R3 |
| `useAppState` | — | ❌ (unit-tested emit + swiftc/kotlinc compile-proof of the shared `state()` accessor + runtime state-machine tests; no device use) | R2–R3 |
| `useColorScheme` | counter | ✅ (M2.5) — `Text("Theme: \(colorScheme)")` reads `@Environment(\.colorScheme)`; the counter XCUITest asserts "Theme: light" under the default Simulator appearance and "Theme: dark" under `simctl ui appearance dark` (proven locally), so the read reflects the LIVE system appearance, not a constant (a constant would render the same string in both). Still emit-only (no runtime port); Android asserts the same node in Compose (`isSystemInDarkTheme()`, CI-gated) | R4 (iOS local + Android CI) |

**Assertion queue** (the follow-up PR order; each moves a row to R5 and
re-scores the matrix). Done: `useStorage`, `useAuth` (incl. #2620 session
rehydration), `useDatabase` (iOS relaunch + Android disk round-trip),
`useWebSocket` (#2614 echo, both platforms), `useGeolocation` (#2570
iOS behavioral + Android). Remaining: 1. `useClipboard`, 2. `useMap`
(no device test on either platform), 3. `usePermissions` device use.
`usePush`/`usePayments` stay gated on M3.9 auto-start parity first.

`useDatabase` deserves a note. Two things blocked it, and the second was
worse than "unproven":

1. Its emitted Swift did not *compile* — the `get`/`delete`/`find` calls
   were missing the argument labels the runtime declares (see the type
   gate).
2. **It did not persist.** Both runtimes' `PyreonDatabase` defaulted to an
   in-memory backend, and the emit constructed exactly that default — so
   an app that inserted records and relaunched found them gone, with no
   warning, no error, and nothing failing. The entire reason
   `useDatabase` exists over `useStorage` is *structured data that
   outlives the process*, so an ephemeral default was not a conservative
   starting point; it was silent data loss wearing the word "default".

Both are now fixed. `FileDatabaseBackend` (one JSON file per collection,
atomic writes, `Application Support` on iOS / `filesDir` on Android) is
the default on both platforms, and the Kotlin emit threads
`LocalContext.current` into the constructor because Android cannot resolve
app-private storage without a `Context`. The spelling is deliberately
asymmetric — Swift's no-arg initialiser *is* the persistent one, Kotlin has
no no-arg form at all — and the on-disk bytes are identical, locked by a
cross-language format test that asserts the same string from Swift's
`JSONSerialization` and Kotlin's hand-written codec.

Deliberately Foundation/JVM-only, no SQLite: a record is an id plus string
fields, and a SQLite module map differs between Apple platforms and Linux —
the exact toolchain split that has broken this runtime's CI before. Apps
that outgrow the file store inject Room / SQLDelight / Core Data through
the same constructor.

A third defect surfaced while writing the device test, and it explains
the other two: **`db.insert(collection, { id, fields })` lowered the
record to an anonymous tuple**, so the only way to WRITE to the store did
not compile. With no writes possible, nothing downstream was reachable —
"no gated app renders FROM the database" had a cause. Fixed in both
backends.

With all three closed, the capability is **device-proven on iOS**: the
counter taps Save Note, asserts the rendered count advanced, then
terminates and relaunches and asserts the record survived. Still owed:
the same assertion on Android (its emit and persistence are unit-proven,
but nothing has run it on an emulator).

**M2.3 — gestures (long-press) SHIPPED.** `<Press onLongPress={fn}>` now
lowers on native (the type + web 500ms-polyfill already existed; only the
native emit was missing). **Swift uses a SIMULTANEOUS `LongPressGesture`,
not `.onLongPressGesture`** — a bare long-press modifier on a `Button`
does NOT fire (the button's tap recognizer swallows it; found on a real
Simulator, invisible to `swiftc`). Android uses `combinedClickable(
onClick, onLongClick)`. Device-proven: `examples/native-counter/ios`'s
XCUITest holds a `<Press>` reset zone >=0.5s and asserts the counter
resets (R4 local pass); the Android `longClick()` sibling is proven by
the device run. First gesture beyond tap. Deferred: `onSwipe` / drag
(M2.3b).

## Native routing

`createRouter({ routes })` compiles to native dispatch — SwiftUI
`NavigationStack` + `.navigationDestination(for:)` on iOS, a Compose
`when (router.currentPath)` block on Android. One route table, both targets.

```tsx
export function App() {
  const router = createRouter({
    routes: [
      { path: '/',            component: Home },
      { path: '/users/:id',   component: User },          // path param
      { path: '/files/:rest*', component: Files },         // splat / catch-all
      { path: '/old',         redirect: '/app/settings' }, // redirect (alias)
      { path: '/admin',       component: Admin, beforeEnter: () => isAuthed() }, // guard
      { path: '/app',         component: AppLayout, children: [   // nested layout
        { path: 'dashboard',  component: Dashboard },
        { path: 'settings',   component: Settings },
      ] },
      { path: '*',            component: NotFound },        // wildcard 404
    ],
    beforeEach: [requireAuth],                              // global guards run before every nav
    afterEach: [logAnalytics],                              // global hooks fire after every nav
  })
  return <RouterProvider router={router}><RouterView /></RouterProvider>
}
```

**Persistent siblings.** Content beside `<RouterView />` (a header, a nav bar,
a `<Toaster />`) persists across navigation natively, as it does on the web:
`<RouterView />` becomes the routed slot (the NavigationStack on iOS, the
route dispatch on Android) wherever it sits, and its siblings render around it
with the router in scope.

**Per-tab back stacks.** `createRouter({ routes, tabs: routerTabs([{ name, root }]) })`
with a `<Tabs router={router}>` and a `<RouterView />` in each `<Tab>` gives
every tab its own stack. iOS lowers each tab to its own `NavigationStack`
inside the `TabView` (`PyreonRouterTabs` / `PyreonTabStack`), so a push from
inside a tab stays in the tab and the bar stays visible; Android keeps a stack
per tab and the system Back pops the active tab first, then returns to the
first tab. Switching tabs keeps every stack, re-tapping the active tab pops it
to its root, and a deep link selects the tab whose root prefixes it and
pushes. See [Tab stacks](/docs/router#tab-stacks).

Inside a route component, read path params via destructuring:

```tsx
function User() {
  const { id } = useParams<{ id: string }>()   // → id reads the active route's param
  return <Text>{id}</Text>
}
```

**Path matching** (mirrors `@pyreon/router`'s `match.ts`, verified by the
native router runtime's own `swift test` / kotlinc smoke):

| Pattern | Matches | Captures |
|---------|---------|----------|
| `/users/:id` | `/users/42` | `id = "42"` |
| `/blog/:rest*` (splat) | `/blog/a/b/c` (one-or-more tail) | `rest = "a/b/c"` |
| `/users/:id?` (optional) | `/users` **and** `/users/42` | `id` absent or set |
| `*` / `(.*)` (wildcard) | any unmatched path | — (renders the 404 component) |

Leading/trailing slashes are tolerated (`/about/` matches `/about`).

**Which route answers** is the same on every target, whatever the order in the
table: a path without parameters first, then one that starts with a fixed
segment (`/docs/:slug`), then the rest (`/:page`), and the wildcard last. A
nested route comes before its parent, so an index child (`path: ''`) is the
page of its layout's own path. Between two routes for one path the first wins.

**Redirects** are compile-time aliases: `{ path: '/old', redirect: '/new' }`
makes the `/old` dispatch branch render `/new`'s component directly (no
runtime push). Chains (`/a → /b → /c`) resolve transitively. A redirect that
leads to no route with a fixed path (a cycle, a path no route has, or one with
a parameter filled in, such as `/users/1`) is left out with a warning.

**Wildcard 404**: a `*` / `(.*)` route's component becomes the dispatch
**else-branch** — the canonical not-found page for any unmatched path.

**Guards** (`beforeEnter`) stand in front of a page: an inline function, a
function by its name, or an array of them that must all allow it.

```tsx
const closed = signal(false)

function isOpen(): boolean {
  return !closed()
}

function AdminLayout() {
  return <Stack><Heading>Admin</Heading><RouterView /></Stack>
}

export function App() {
  const router = createRouter({
    routes: [
      { path: '/account', component: Account, beforeEnter: () => useAuth().store.signedIn() },
      {
        path: '/admin',
        component: AdminLayout,
        beforeEnter: [isOpen, () => useAuth().store.role() === 'admin'], // covers /admin/users and /admin/logs
        children: [
          { path: 'users', component: Users },
          { path: 'logs', component: Logs },
        ],
      },
    ],
  })
  return <RouterProvider router={router}><RouterView /></RouterProvider>
}
```

Read a store in the guard itself, as above: a plain function that calls
`useAuth()` is a compile error, because native code runs a hook only in a
component, in a `use*` hook or in a guard.

A parent's guard covers its descendants at any depth, parents first. The page a
stack opens on passes its own guards too, and a redirect passes those of the
page it leads to. A refused page shows
the wildcard page, or an "access denied" text when there is none (or when the
wildcard has a guard of its own).

**A guard that cannot be lowered is a compile error.** It names the route, the
reason and the form that works, and `pyreon-native check` and `build` fail with
it. A guard decides on the device, so everything it runs has to lower too:
functions, computeds and store methods, in this file or in another one. What
does not work natively:

- an async guard, or one that calls a function that waits: load the state
  first, and read it in the guard;
- a guard that returns a path, or throws a `redirect(…)`: return a boolean, and
  navigate with `router.replace(…)` where the state changes;
- a `loader`, `serverLoader` or `search` that can end with
  `redirect(…)`, `notFound()` or a `throw`, itself or in what it calls or hands
  a function to, such as `queryClient.fetchQuery(…)`: guard the route instead.
  What a handler catches for good is no exit: `api.items().catch(() => [])` and
  a `try` whose `catch` cannot throw compile. A `catch` that throws the error
  again (`catch (e) { log(e); throw e }`) is one, also in a helper around the
  loader, so return the failure as data there;
- `redirect(…)`, `notFound()` or a `throw` in a component's body, itself or in
  what it calls: guard the route instead, or return what the page shows then.
  That includes the check for a missing provider (`if (!ctx) throw …`): a
  context has no native form, so pass the value as a prop or keep it in a store.
  What `onMount`, `effect`, `watch`, a query or a mutation runs is no part of
  the body, and a helper or a `computed` that throws an `Error` lowers;
- a statement of a component's body that has no native form and returns, such
  as an `if` whose block does more than return: return what the page shows from
  the `if` itself (`if (!isReady()) return <Text>…</Text>`). An early return of
  nothing (`return null`) shows nothing;
- a statement of a component's body that opens another page, such as
  `if (!authed()) router.replace('/login')`: guard the route, or navigate in an
  inline function of `onMount` or `effect`. A function that they get by its name
  does not lower;
- a guard that reads what the code of a module writes when it loads
  (`locked.set(true)` at the top level of a file, or `const ready = lock()`):
  such code does not run natively, so give the value where it is declared, or
  set it in `onMount`;
- `!`, `!!` and `Boolean(…)` on a string union with an empty member
  (`'' | 'admin'`): compare it, as in `role() !== null && role() !== ''`;
- a `switch` case that runs on into the next: end it with `break` or `return`;
- a read of `to.params`, `to.query` or `from`: a native guard receives the
  target path, so read `to.path`;
- `middleware` on a route or on the router, and a function as `redirect`: write
  a `beforeEnter`;
- routes, guards or router options the compiler would have to look up: a
  variable, a spread or a computed key in place of the literal;
- `router.beforeEach(…)`, also through another name for the router, or in a
  function that is given it or finds it (`useRouter()`, `getActiveRouter()`):
  list the guard in the config;
- a name the component declares, in a guard that reads the path: move that state
  to module level or a store;
- a router created outside the component that renders it.

**Decide who sees a page in its guard, not in its loader.** On iOS and Android a
loader brings data, and the page opens whatever the loader does. The build
follows a loader, a guard and a component's body through the files of the app,
also to a function that is set or passed on somewhere else, and stops at an exit
that it finds. It also stops, with the reason, at:

- an import that is not found: a missing file, or an alias only the bundler
  knows (add it to the `paths` of `tsconfig.json`). The same holds for
  `import(…)` with a variable and for `import.meta.glob` of code;
- a function of another package that is called only for what it does, such as
  `requireUser()` from `@acme/auth` as a statement, and a `loader` that a
  package makes (`withUser(load)`): guard the route instead. A call that only
  reports belongs in `onMount`;
- a file with a syntax error, when it could set a function that is called there.

Your web entries (`entry-web.tsx`, `main.ts`) have no native file, but a handler
they set, such as `onExpired(() => redirect('/login'))`, counts for the code
that calls it. The build reads every script of the app's package for this,
except tests, stories, tooling and build output. If none of them sets the handler, the
build warns and goes on: an entry in another package may set it, and that one
has to be checked by hand.

Two calls of a package compile with a warning. One that is given a caught error
(`captureException(e)`) reports it, and does not run natively. In a loader, one
whose result is used (`const user = await requireUser()`) is taken as it is: if
it decides who sees the page, guard the route too.

A `beforeLeave` or `afterEach` hook decides nothing about access, so one that
cannot be lowered is left out with a warning.

Run `tsc` on the app as well: a guard that uses a name no file declares or
imports is a type error there, and the compiler writes that name as it is.

**Nested routes** (`children: [...]`) compile to a flattened full-path
dispatch where each leaf is wrapped in its layout chain via a **content
slot**: a layout component (a route parent) is emitted with a
`@ViewBuilder content` closure (SwiftUI) / `content: @Composable () -> Unit`
(Compose), and its `<RouterView />` becomes that slot. So `/app/dashboard`
renders `AppLayout { Dashboard() }`; the layout's own `/app` index renders
`AppLayout { EmptyView() }`. Three-plus levels nest outermost-first
(`AppLayout { TeamLayout { Members() } }`). Flat route tables keep the
original dispatch unchanged.

**`useParams()` destructuring** — `const { id } = useParams()` (and
`{ id: userId }` aliasing) binds each field to the active router's param
map: a computed `private var id: String { useParams(router:)["id"] ?? "" }`
on SwiftUI (computed, not stored — it reads `@Environment`), `val id =
useParams()["id"] ?: ""` on Compose.

**Typed `params` prop** — a route component may instead declare
`props: { params: { id: string } }` (the web router's prop-injection
shape). PMTC synthesizes a named type per component — `UserPage` →
`struct UserPageParam: Codable` (SwiftUI) / `data class UserPageParam`
(Compose) — and the dispatcher **constructs** it from the matched path
segments: `UserPage(params: UserPageParam(id: params["id"] ?? ""))` /
`UserPage(params = UserPageParam(id = params["id"] ?: ""))`. `number` /
`boolean` fields coerce from the string segments with safe defaults
(`Int(...) ?? 0`, `== "true"`). If the params shape structurally matches
a struct you declared yourself (`type RouteParams = { id: string }`),
your name is reused instead of synthesizing. Components without a
`params` prop are dispatched with no arguments. A layout takes `params` the
same way, from the whole path that is open.

An optional field, `{ id?: string }` for `/users/:id?`, is absent when the path
leaves the segment out. A field with a type a path cannot hold (a list, an
object) is named: declare it as a text, a number or a boolean. The component
may be declared in another file than the route table, and so may a layout.

**Loader data** — `PyreonRouter` exposes a `loaderData` store +
`useLoaderData<T>()`; a route's loaded data is keyed by the active path
and read back, typed, by the current route. A route's
`loader: () => <expr>` is now **auto-emitted** (v1): the compiler wraps
the route in a runtime `PyreonRouteLoader` host that fires the loader once
on appear (`.task` / `LaunchedEffect`) and calls `setLoaderData`, so
`useLoaderData<T>()` reads it with no manual wiring. As on the web,
`useLoaderData<T>()` returns an accessor: bind it once
(`const data = useLoaderData<Post>()`) and read through the call
(`data().title`), which lowers to the native value read (`data.title` on a
Swift computed property / a Kotlin `val`), typed by `T`. v1 covers zero-param,
expression-body loaders (signal/store reads + sync expressions);
param-using, block-body, and truly-async loaders WARN and emit unloaded —
see the loader-auto-emit note in the roadmap.

**Global guards** (`beforeEach` / `afterEach`) — pass arrays of guard/hook
functions, named or inline, on the `createRouter({ ... })` config. Both go
into the native router's constructor, so the guards cover the page the app
opens on as well as every later one, as on the web. Any guard returning `false`
stops the navigation, and so does a guard that throws; every `afterEach` hook
runs after a successful commit:

```tsx
const requireAuth = (to: { path: string }) => isAuthed() || to.path === '/login'
const logAnalytics = (to: { path: string }) => trackPageView(to.path)

export function App() {
  const router = createRouter({
    routes: [{ path: '/', component: Home }, { path: '/login', component: Login }],
    beforeEach: [requireAuth],   // any → false blocks the nav
    afterEach: [logAnalytics],   // all fire after successful commit
  })
  return <RouterProvider router={router}><RouterView /></RouterProvider>
}
```

A guard receives the path the page is chosen by: `/admin`, without the query,
the fragment, a trailing slash or a doubled one. A per-route `beforeEnter` and
an `afterEach` hook receive the same path. The global guards run first, then
the matched routes' `beforeEnter` from parent to child, and the first one that
refuses ends the navigation: [the order of the web
router](/docs/router#guard-execution-order).

A link that launches the app goes through the same guards as a link the
running app receives. When a guard refuses it, the app opens at its root (the
first tab of a tab-bar router).

**The start page is guarded too.** The page a stack opens on, `/` or a tab's
root, passes the global guards before it shows. Refused, it shows what every
refused route shows (the wildcard page, or the "access denied" text) until a
navigation the guards allow: every allowed navigation asks about it again, and
a navigation to it opens it in its own place. While it is refused there is
nothing to go back to, so a page opened over it has no back button and the
Android system Back leaves the app. The page an app opens on is not a
navigation, so no `afterEach` hook runs for it.

An app that starts signed out therefore leads the user to its login page
itself, when it mounts:

```tsx
const signedIn = signal(false)

function LoginPage() {
  const router = useRouter()
  const signIn = () => {
    signedIn.set(true)
    router.replace('/')
  }

  return <Button onPress={signIn}>Sign in</Button>
}

export function App() {
  const router = createRouter({
    routes: [
      { path: '/', component: HomePage },
      { path: '/login', component: LoginPage },
    ],
    beforeEach: [(to) => to.path === '/login' || signedIn()],
  })
  onMount(() => {
    if (!signedIn()) router.replace('/login')
  })

  return (
    <RouterProvider router={router}>
      <RouterView />
    </RouterProvider>
  )
}
```

`router.replace('/')` after the sign-in opens the home page with no login page
behind it. Signing out is the reverse, `signedIn.set(false)` and
`router.replace('/login')`. It replaces the page on screen and asks about the
start page again, so Back does not lead to a start page the guards refuse.
Wrap what only a signed-in user may see in `<Show when={() => signedIn()}>`.
`examples/native-router-demo/src/SignInApp.tsx` is this app, run on a simulator
and an emulator in CI.

A guard appended to a router that already exists
(`router.beforeEachGuards.append(…)`) covers the navigations after it, not the
page the app opened on.

**Throw-redirect pattern** (`router.redirect(path)`) — the native
equivalent of web's `throw redirect("/login")` from a loader/guard,
without the guard-return-type redesign. Inside a `beforeEach`,
`router.redirect(path)` queues a `replace` AND returns false-equivalent
short-circuit semantics; an internal `_inGuard` re-entry flag prevents
the redirect's own navigation from infinite-recursing through the same
guard chain:

```swift
router.beforeEachGuards.append { path in
    if !isAuthed() && path != "/login" {
        router.redirect("/login")  // queues replace, re-entry-safe
        return false               // blocks the original push
    }
    return true
}
```

Same shape on Kotlin (`router.beforeEachGuards.add { path -> … }`). The
runtime addition is ~30 LOC per target; no compiler changes.

> Status: path matching, redirects, wildcard 404, **per-route guards**,
> **nested routes**, **`useParams` destructuring**, the **loader-data
> runtime**, **global `beforeEach` / `afterEach` guards** (#1108), the
> **`router.redirect()` throw-pattern** (#1109), and the **typed
> `params` prop** (synthesized per-component struct/data class +
> dispatcher construction from the matched segments) are all **landed**.
> Route loaders auto-run on native too (see "Loader auto-emit" above). A typed `useParams<T>()` hook generic is planned.

## Bundled images — the asset pipeline

One `assets/` directory next to your shared `src/` carries the app's
images; the `pyreon-native assets` build step materializes it per
target:

| Target | Output | Mechanism |
|---|---|---|
| iOS | `Assets.xcassets/<name>.imageset` (1x/2x/3x from `@2x`/`@3x` suffixes) | `<Image src="logo.png">` → `Image("logo")` |
| Android | `res/drawable-{mdpi,xhdpi,xxhdpi}` (names sanitized to resource rules) | → `Image(painterResource(pyreonDrawable("logo")))` — a name-keyed runtime lookup, so the generated code never references the host's `R` class |
| Web | `public/assets/` | the web `<Image>` primitive prefixes bare names with `/assets/` |

Every canonical primitive is built by a native example (`scripts/check-native-primitive-coverage.ts`
enforces it), so all of them compile on a REAL Android build, not just
the kotlinc-validate subset: the emit's androidx symbols that live
outside the star-imported packages (`Color`, `RoundedCornerShape`,
`verticalScroll`/`rememberScrollState` for `<Scroll>`, `Dialog` for
`<Modal>`, Coil's `AsyncImage` for remote `<Image>`) each get a
content-keyed conditional import — the kotlinc stubs would otherwise
MASK a missing import (green validate, red `gradle assembleDebug`).

The `src` dispatch is canonical across targets: `http(s)://…` is
remote (`AsyncImage`/Coil/`<img>`), a BARE name (`logo.png`) is a
bundled asset, and a path-style src (`/img/x.png`) is web-only — the
compiler warns and native falls through to the remote emit (visible
failure, never silent). `fit` maps to
`scaledToFill/scaledToFit` (SwiftUI) and `ContentScale.Crop/Fit/
FillBounds/None` (Compose); the web default `cover` holds everywhere.

Asset-name collisions after Android sanitization (`my-logo.png` vs
`my_logo.png` → both `my_logo`) abort the build loudly.

### Icons — the canonical name map

`<Icon name="star">` uses ONE semantic name everywhere: iOS maps it to
an SF Symbol (`Image(systemName: "star.fill")`), Android to a
COMPILE-TIME Material reference (`Icons.Filled.Star` — hosts need only
the small `material-icons-core` artifact, never `-extended`), and web
to the app sprite's symbol id. The curated ~37-glyph map lives in
`canonical-primitives.ts` (`ICON_MAP`: navigation, actions, status).
An UNMAPPED name warns at compile time and stays visible: iOS passes
it through raw (direct SF ids keep working), Android renders the
`warning` placeholder glyph — never a silent blank.

### Custom fonts

Drop `.ttf`/`.otf` files in the same `assets/` dir; the assets step
copies them per target (iOS bundle + `UIAppFonts`; Android `res/font`;
web `public/fonts`). `<Text font="Brand">` / `<Heading font="Brand">`
renders the bundled family. The load-bearing detail iOS gets wrong by
default: `Font.custom` needs the font's POSTSCRIPT NAME (its internal
`name`-table id), NOT the filename — a filename-keyed `Font.custom`
silently falls back to the system font on-device. The CLI reads the
PostScript name from the sfnt table (no dependency) and bakes it into
the emit, so `<Text font="Brand">` → `Font.custom("Trattatello", …)`
even when the file is `Brand.ttf`. Android resolves `res/font` at
runtime via `pyreonFont(name)` (a missing font throws loudly).

## Native data & services

Data hooks compile to native via per-service **runtime ports** behind the
shared TS API (the `PyreonStorage` pattern — each service has a Swift +
Kotlin runtime the emitted code drives):

- **Platform prerequisites for networked apps** (both device-CI
  findings): Android needs `<uses-permission
  android:name="android.permission.INTERNET" />` in the manifest —
  without it socket creation fails with the opaque
  `SocketException: socket failed: EPERM` — plus a
  network-security-config exception if the endpoint is plain http
  (scope it to loopback/dev hosts only). iOS needs an ATS exception
  for non-HTTPS endpoints (`NSAllowsLocalNetworking` for
  loopback/dev). The `create-multiplatform` scaffold ships the
  INTERNET permission by default.
- **`useFetch<T>('/url')`** → a `PyreonFetch<T>` reactive container
  (`{ data, error, isPending, refetch }`). The compiler emits a mount-time
  `.task { }` (SwiftUI) / `LaunchedEffect` (Compose) that runs the request
  through the container's `begin → resolve | reject` state machine and
  decodes into `T`. Field reads (`x.data`, `x.isPending`) are `@Observable`
  properties on iOS, Compose `MutableState` on Android.
- **`useForm`** → a `PyreonForm` container (per-field values / errors /
  touched + submit state). `const form = useForm({ initialValues })` emits
  `@State PyreonForm(initialValues:[...])` (SwiftUI) / `remember {
  PyreonForm(mapOf(...)) }` (Compose); MutableState field reads append
  `.value` on Compose (except the derived `isValid` getter).
  **v2 (form-binding arc) — device-proven.** `useForm({ initialValues,
  validators, onSubmit })` lowers fully: per-field validators emit as
  native closures ('' = valid), `<Field value={form.values.x}>` binds
  through the runtime (`form.binding("x")` on SwiftUI — a real
  `Binding<String>` whose setter re-validates after an error; a
  value/onValueChange pair through `setValue` on Compose), per-field
  dict access subscripts with typed defaults (`form.errors.x` →
  `form.errors["x"] ?? ""`), and `submit()` gates on `validateAll`
  before invoking `onSubmit`. The web-parity names (`setFieldValue`,
  `handleSubmit`) exist on both runtime ports. SwiftUI nuance handled
  by the emit: an `onSubmit` capturing instance members (navigate,
  store writes) attaches via `.onAppear { form.onSubmit = … }` — a
  @State property initializer runs before `self` exists. The tasks
  showcase's login is the canonical validated form; its device smokes
  assert the ERROR path before the happy path. Open: block-body +
  async validators, schema validation (`@pyreon/validation`
  reachability), `<Form>`/`<Submit>` wrappers.
- **`usePermissions`** → a `PyreonPermissions` container (RBAC
  `can`/`cannot`/`all`/`any` with `"x.*"` wildcards). `const can =
  usePermissions([...])` seeds the grant set; reads are method calls (no
  `.value` rewrite).
- **`useOnline`** → a `PyreonNetworkStatus` container with a reactive
  `isOnline` flag (real `NWPathMonitor` on iOS; the Compose side takes the
  app's connectivity callback). Because the WEB `useOnline()` returns an
  ACCESSOR (`() => boolean`), ONE shared source reads it as `net()` — the
  emit lowers that accessor call to the container's `isOnline` read
  (`net.isOnline` on SwiftUI, `net.isOnline.value` on Compose). The direct
  `net.isOnline` member read also compiles on native (a native-only shape
  with no web equivalent), so both idioms work — prefer `net()` for
  cross-platform parity.
- **`useAppState`** → a `PyreonAppState` container with a reactive `phase`
  String (`"active"` | `"inactive"` | `"background"`), driven by
  `UIApplication` lifecycle notifications on iOS and an app-injected
  `ProcessLifecycleOwner` source on Android (the same injected-source shape
  `PyreonNetworkStatus`/`PyreonStorage` use to stay Android-SDK-free for the
  kotlinc stub gate). The WEB `useAppState()` returns an ACCESSOR
  (`() => 'active' | 'inactive' | 'background'`), so ONE shared source reads it
  as `state()` — the emit lowers that accessor call to `state.phase` (SwiftUI
  `@Observable`) / `state.phase.value` (Compose `MutableState`). The direct
  `state.phase` member read also works. Use it to pause a live poll while
  backgrounded or dim UI while inactive — identical source on all three targets.
- **`useClipboard`** → a `PyreonClipboard` container with a `copy(text)`
  method + a reactive `copied: Bool` flag that auto-resets to false ~2s
  after each copy (matches the web `@pyreon/hooks` contract). Wraps
  `UIPasteboard.general.string` on iOS (cross-platform UIKit/AppKit —
  #1096 split out the macOS `NSPasteboard` path so the Swift runtime
  builds on both Apple platforms) and the system `ClipboardManager` on
  Android. Reads are plain method calls + a plain Bool/Boolean field
  — no `.value` rewrite. Kotlin emit is a two-line shape — `val cbCtx =
  LocalContext.current` hoisted out of the `remember { … }` lambda (the
  lambda is non-Composable; `LocalContext.current` can't be read inside
  it) + `val cb = remember { PyreonClipboard(cbCtx) }`. The Swift
  container's `deinit` now cancels the in-flight reset Task (#1107 —
  Class I leak fix) so a view that disappears mid-copy doesn't leak a
  pending 2-second timer. BOTH the single-binding shape `const cb =
  useClipboard()` AND the destructure form `const { copy, copied } =
  useClipboard()` compile (PR1 — destructure lowers to a synthetic
  single-binding container + per-field aliases; see "Binding idioms").
- **`useColorScheme()`** → returns `"light"` | `"dark"` reactively from
  the platform's preferred-color-scheme channel. **No runtime port
  needed** — both SwiftUI (`@Environment(\.colorScheme)`) and Compose
  (`isSystemInDarkTheme()`) ship the primitive directly, so PMTC emit is
  a thin per-target wrapper: Swift injects `@Environment(\.colorScheme)
  private var pyreonColorScheme` on the View struct + a computed `private
  var <name>: String { pyreonColorScheme == .dark ? "dark" : "light" }`;
  Kotlin emits `val <name> = if (isSystemInDarkTheme()) "dark" else
  "light"` inline. Same `"light" | "dark"` string contract the web hook
  uses — `scheme === 'dark'` works identically across all three targets
  (#1103).
- **Data/services hooks (Phase 5 — #1689):** seven more `@pyreon/*` hooks
  now compile to their runtime containers, instantiated + read exactly like
  `useOnline` (Swift `@State private var x = PyreonX()` with bare
  `@Observable` reads; Kotlin `val x = remember { PyreonX() }` with `.value`
  on the `MutableState` fields, bare on `Bool` getters + methods):
  `useAuth<User>()` → `PyreonAuth<User>` (status / user / error +
  `isAuthenticated`); `useDatabase()` → `PyreonDatabase` (insert / get / all
  / find / delete / count); `useGeolocation()` → `PyreonGeolocation` (lat /
  lon / accuracy / isAuthorized); `useMap()` → `PyreonMapState` (camera /
  markers / selectedMarkerId); `useWebSocket('wss://…')` → `PyreonWebSocket`
  (lastMessage / messages / isConnected; URL must be a string literal);
  `usePush()` → `PyreonPushNotifications` (token / lastNotification /
  isAuthorized); `usePayments()` → `PyreonPayments` (products /
  ownedProductIds / purchasing). This unblocks **writing** the finance,
  analytical, maps, and realtime/uber archetypes from one `.tsx` — verified
  at the compile rung: an archetype component using all seven emits
  typecheck-clean Swift (`swiftc`) **and** Kotlin (`kotlinc`).
  **Two honest limits:**
  (1) **WebSocket lifecycle auto-start is EMITTED** — `useWebSocket(url)`
  now auto-connects on mount on BOTH targets, matching the web hook: the
  compiler synthesizes a mount-time `ws.connect()` (Swift `.onAppear` on the
  stable host / Kotlin `LaunchedEffect(Unit)`), url-threaded to the faithful
  `connect(to: URL(string: …)!)` (Swift) / `connect("wss://…")` via the
  `@pyreon/native-runtime-kotlin` OkHttp transport extension (`fun
  PyreonWebSocket.connect(url: String)`, Kotlin). An EXPLICIT
  `onMount(() => ws.connect())` is respected — the auto-connect is skipped
  when the component already calls `.connect()`, so there's no double-connect.
  Both auto-connect shapes are proven by real `swiftc -typecheck` + `kotlinc`.
  `geolocation.start()` / `push.start()` still LOWER only via the EXPLICIT
  `onMount(() => …)` escape hatch (their Kotlin containers need an
  app-injected source — `FusedLocationProvider` — that the compiler can't
  synthesize, so their zero-call auto-start stays a host-wiring follow-up).
  (2) **`useSecureStorage()` now lowers on both targets** (the v1 warn-drop
  is closed): Swift `PyreonSecureStorage()` (Keychain default), Kotlin
  `PyreonSecureStorage(ctx)` (AndroidKeyStore AES-GCM via
  `KeystoreSecureBackend` — the stated blocker, an app-injected backend
  requirement, was resolved the same way `FileDatabaseBackend` was). Calls
  emit KEY-FIRST with Swift labels (`write(key:value:)`), so a crossed
  positional call is uncompilable rather than a silent wrong-key write.
  As with every native service, the **runtime behavior is compile-verified,
  not device-proven** — the nightly device gate + example apps are the
  runtime-proof layer.

> Status: `useForm` (v2 — validated forms, device-proven via the tasks
> showcase's error-path smoke), `useFetch` (device-proven — the
> networked Quotes screen), `usePermissions`,
> `useOnline`, `useClipboard`, and `useColorScheme` are **landed**
> (runtime port + compiler emit — `useColorScheme` is emit-only
> because the platform primitive is enough). `useFetch`'s open item is
> a device-scope NETWORK proof (the UITest gates don't run a backend
> yet). `useValidation` reachability planned.

### Secret storage stays on the device

`useSecureStorage` (and the `@pyreon/auth` session store, which uses the same backends) keeps secrets on the device they were written on:

- **iOS**: Keychain items default to `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`. They are readable from the first unlock after a boot (so background refresh and push handlers can read a token while the screen is locked), are never restored onto another device from an encrypted backup or a device-to-device transfer, and are never synced to iCloud Keychain. `useSecureStorage({ accessibility: '…' })` picks another class (see [`useSecureStorage`](/docs/hooks)); `'afterFirstUnlock'` is the 0.55 behaviour. Items written by 0.55 and earlier (`AfterFirstUnlock`) are re-protected in place with `SecItemUpdate` the next time they are read or written. An item is never deleted to change its class, so an upgrade the Keychain refuses leaves the secret readable and is retried on the next access.
- **Android**: values are AES-GCM-encrypted in app-private preferences (`pyreon_secure.xml`) under an AndroidKeyStore key. The key is never backed up or transferred, so a secret cannot move to another device whatever `accessibility` says (the `whenUnlocked…` classes are not enforced on Android). The `create-multiplatform` scaffold also excludes the encrypted file from backups and device transfer, so the ciphertext is not copied either. An app scaffolded before 0.56 adds the two rule files and points the manifest at them:

```xml
<!-- AndroidManifest.xml -->
<application
    android:allowBackup="true"
    android:fullBackupContent="@xml/backup_rules"
    android:dataExtractionRules="@xml/data_extraction_rules">

<!-- res/xml/backup_rules.xml (Android 11 and below) -->
<full-backup-content>
    <exclude domain="sharedpref" path="pyreon_secure.xml" />
</full-backup-content>

<!-- res/xml/data_extraction_rules.xml (Android 12 and above) -->
<data-extraction-rules>
    <cloud-backup>
        <exclude domain="sharedpref" path="pyreon_secure.xml" />
    </cloud-backup>
    <device-transfer>
        <exclude domain="sharedpref" path="pyreon_secure.xml" />
    </device-transfer>
</data-extraction-rules>
```

  If your app already has backup rules, add the `<exclude>` lines to them; an `<exclude>` with no `<include>` keeps everything else in the backup.
- **Web**: secrets live in process memory only, so no backup copies them; the option is ignored.

What changed for existing apps: a user who restores an iPhone backup onto a new device, or transfers to one, signs in again there. To keep the old behaviour, pass `accessibility: 'afterFirstUnlock'` (`sessionAccessibility: 'afterFirstUnlock'` on `useOidc`).

**The worse case: an encryption key for backed-up data.** An app that keeps the key of data that IS backed up (an encrypted database, end-to-end encryption keys) in `useSecureStorage` gets the data back after a restore or device transfer WITHOUT the key, and that data is permanently unreadable. Choose deliberately: `accessibility: 'afterFirstUnlock'` so the key travels with the iOS backup, or exclude the encrypted data from backup as well (on Android the Keystore key never travels, so excluding the data is the only consistent choice there).

**A class the Keychain refuses.** Neither call reports a class it did not apply. `read` still returns the value; `write` over an existing item returns `false` when the requested class is stricter than the one the item keeps (it writes nothing, and the previous value stays readable); one `[Pyreon]` warning per key per process names the service, the account and both classes, never the value. `'whenPasscodeSetThisDeviceOnly'` cannot be stored on a device without a passcode, which includes most simulators.

### The supported TypeScript surface

PMTC compiles a deliberate SUBSET of TypeScript — the shapes the
canonical examples exercise, enumerated here so you know where the
boundary is BEFORE the compiler tells you. Outside the subset, the
contract is: a **warning naming the construct** + either a conservative
passthrough (the native compiler then errors loudly at the site) or a
whole-decl bail — never silent misbehavior. `pyreon-native build` prints
every warning; treat any warning as "this construct is outside v1."

**Declarations (component body)**
| Shape | Notes |
|---|---|
| `const x = signal(init)` / `signal<T>(init)` | un-annotated literals infer string/number/boolean; enum-typed signals get native enums |
| `const c = computed(() => expr)` | expression OR block body (block: `let` + `if`/`return`) |
| `const f = (args) => …` | functions; expression or block body |
| `effect(() => { … })` (and an `onMount` whose cleanup closes over a mount-body local) | The body becomes a component function, so locals, branches, loops and `try` lower as a handler's do, and a returned cleanup closure keeps the locals it reads. It runs when the view appears and again whenever something changes that it reads WHILE IT RUNS ITSELF: a signal, computed, prop or field of a store or model, in its own body or in a function it calls (of the component, the file, another `.tsx` file, a store or a model, and a callback for a function that calls it at once, or for one whose body is not in the source and that can do so). What runs later is no trigger, as on the web: `setTimeout`, `.then(…)`, an event listener, the code after the first `await`, and a function that is only defined there. Swift `.onAppear` + one `.onChange(of:)` per read (a struct read gets `extension X: Equatable {}`; a read Swift cannot compare, such as a closure, is named in a warning), Compose a `DisposableEffect` keyed by the same reads. The returned cleanup runs before each re-run and when the view goes away. Two differences from the web, both deliberate: the reads are found in the SOURCE, so a signal read only in a branch that did not run still re-runs it (the body checks its own condition again, so a guarded effect does the same work, at most once more than on the web); and the first run is after the first frame, not during setup, so a write it makes shows one frame later. An effect that writes what it reads settles before the view is drawn again; one that never settles is stopped after 64 rounds, the web's number, with a message that names the component, file and line. Two things the compiler cannot look into: a function that comes in as a prop, which is a warning when the effect uses its answer, and the calls of a library's own object (`can('edit')`, a machine's `matches(…)`, a form's `values()`), which are not followed yet and give no message. Reads in the cleanup, in `untrack(…)` and through `.peek()` are not triggers, as on the web; `untrack(() => x)`, `batch(() => { … })` and `sig.peek()` themselves lower to their plain evaluation (native has no tracking or flushing for them to steer; a `batch` / `untrack` block body that returns a value warns). An `onMount` whose cleanup reads a mount-body local (`const id = setInterval(…); return () => clearInterval(id)`) runs the same way, once, never re-run. Verified: R2 (`native-effect.test.ts` — stub swiftc, real-SDK swiftc, kotlinc; `native-effect-triggers.test.ts` — each shape measured on the web and compared; `native-effect-rings-execute.test.ts` — effects that write what they read, run in Swift and Kotlin) |
| `const x = <expr>` (plain value) | non-call / non-arrow inits — string / number / boolean / arithmetic / member / signal-read — emit as a body-local `let` (Swift, in `body`) / `val` (Kotlin); captures-once like a JS const (#1691) |
| `useStorage<T>('key', default)` | literal string key required |
| `createRouter({ routes })` / `useNavigate()` / `useParams()` / `useLoaderData<T>()` | literal route arrays, in the component that renders the router; guards as inline or named functions |
| `useFetch<T>(url)` / `usePermissions([...])` / `useOnline()` / `useClipboard()` / `useColorScheme()` | see the services section for per-hook status |
| `useAuth<User>()` / `useDatabase()` / `useGeolocation()` / `useMap()` / `useWebSocket('wss://…')` / `usePush()` / `usePayments()` | Phase 5 (#1689) — container + reactive reads; `useWebSocket` needs a literal URL; `useWebSocket` auto-connects on mount (both targets, synthesized — no `.connect()` call needed); `usePush` auto-starts on both targets; `useGeolocation` / `usePayments` are deliberately MANUAL — call `.start()` / `.connect()` from a user action (the sensor is permission-gated and a purchase flow is user-triggered; `scripts/check-native-lifecycle-wiring.ts` holds each rationale). The options of `useGeolocation`, `useMap`, `useWebSocket` and `useClipboard` lower to the constructor of the container; an option that cannot be kept stops the build with its name (see [Hooks](/docs/hooks#options-in-an-app-for-ios-or-android)) + `useSecureStorage` lowers with a real encrypted default on both targets (device-proven — see the per-hook table) |
| `useStream<SseEvent<T>>((ctx) => openEventStream((c) => ep({ …, signal: c.signal, headers: c.headers }), { signal: ctx.signal, onStatus: ctx.onStatus }))` (or `openNdjsonStream` + `useStream<T>`) | lowers to the co-located `PyreonStream` runtime (`@pyreon/http/native`) — same wire parser (byte-parity with `@pyreon/http/stream` proven by EXECUTION over a seeded corpus), reconnect with backoff + `Last-Event-ID`, keyed on the URL so a runtime `:param` reopens it; `events` / `lastEventId` / `reconnect` / `data: 'text'` / `maxEvents` lower; so do `enabled` (in the harness key: a flip stops or re-opens the stream, `false` reads `idle` and keeps the events) and an inline `onEvent: (event) => …` (runs after each event lands, on the MAIN thread on both targets — the Kotlin loop reads on its own thread and hands every state write and `onEvent` call to the main looper, as the web runs the whole hook on its one thread; one that reads the QueryClient argument keeps the stream web), and a RUNTIME `json` body (serialized per run through the `JSON.stringify` lowering — byte-identical to the web's, key order included — and keyed, so an explicitly triggered POST stream is `enabled: () => sent()`; Lathe generates exactly this shape for a non-GET stream); `parse` is ignored with a named warning. **Device-proven on both platforms** (tasks app `/streams`, `examples/native-tasks/scripts/stream-server.ts`): the server destroys the socket mid-event and echoes the `Last-Event-ID` it receives into each payload, so the rendered `1:1@,2:2@,3:3@2,4:4@2` exists only if the reconnect resumed; an `enabled`-gated NDJSON stream reads `idle` until a tap and its `onEvent` sums the rows. Bisected on device: dropping the resume header (Swift and Kotlin runtimes) re-reads events 1–2 forever, dropping the gate opens it on mount (iOS), dropping `onEvent` leaves the sum at 0 (Android) |
| `createI18n({...})` / `createMachine({...})` / `defineStore(id, setup)` / `model({...}).create()` | literal configs; store setup bodies take signals + computeds (expression OR block body — `computed(() => { const x = …; return … })` lowers to a multi-statement getter; annotate `computed<T>(…)` when the return type cannot be inferred) + arrow methods |
| `preferredLocales()` / `matchLocale(requested, supported, default)` (`@pyreon/i18n`, #4966) | lower to the co-located `PyreonLocales` runtime: iOS `Locale.preferredLanguages` (a per-app language from Settings comes first), Android `LocaleList.getDefault()` (a per-app locale comes first); the matcher is a line-for-line port held to the web one by a shared case table. `createI18n({ locale: matchLocale(preferredLocales(), [...], 'en') })` seeds `PyreonI18n` with the device's best match; any other non-literal `locale` still declines with its named warning. `matchLocale` returns a String natively, as on the web; a string-union list or default (an enum natively) is passed as its member strings, and writing the result into a `signal<Lang>` converts it into the enum by its raw value. Stub- and real-SDK-typechecked, the union lowering executed on the JVM and macOS against the real runtimes; not device-asserted (I18N-5) |
| `rx.METHOD(source, …)` | 21 collection methods (Strategy-A lowering) |

**Binding idioms — one requirement, one convenience that now lowers:**

- **Hook results → single-binding OR destructure (both work now).** Bind
  the hook's result to one name and read fields off it (`const q =
  useFetch<T>(url); q.data()` / `q.pending()`), OR destructure it directly
  (`const { data, pending } = useFetch<T>(url)`). The destructure form
  **lowers** (PR1) to a synthetic single-binding container
  (`const __pyHookN = useFetch<T>(url)`) + one field alias per key, so each
  local rewrites to `__pyHookN.<field>` at its use sites — producing
  **byte-identical native output to the single-binding form** on both
  targets, with the call form preserved (`data()`,
  `pending()`). Covers `useFetch` / `useForm` / `useClipboard` /
  `useStorage` / `usePermissions` / `useOnline` / `useColorScheme` /
  the seven Phase-5 data/services hooks. `useParams`
  keeps its own per-key lowering (router section). **Still warn-drop:** a
  rest element (`const { data, ...rest } = …`) or a nested pattern
  (`const { user: { id } } = …`) — v1 lowers all-simple destructures only.
  `useLoaderData<T>()` is NOT destructured: it returns an accessor on the web, so
  `const { title } = useLoaderData<Post>()` reads fields off a function and warns
  with the fix — bind it (`const data = useLoaderData<Post>()`) and read
  `data().title`. Its reads are NON-optional, as on the web: the component renders
  only once its loader data exists (Kotlin returns early, Swift gates the body, and
  `PyreonRouteLoader` holds the route's component back until the loader has run), so
  `onMount` sees the data too.
- **Destructured function/arrow params → lowered.** A helper with a
  destructured param — `const dist = ({ x, y }: Point): number => x + y`,
  `const apply = ({ id }: T) => { remove(id) }` — synthesizes a positional
  param `__pN` (typed from the pattern's annotation — a named type resolves
  to the declared struct) + prepends `let x = __pN.x` per key, so the body
  references `x`/`y` as written. Works for **void handlers** and functions
  with an **explicit return-type annotation**. A value-returning destructured
  function WITHOUT a return annotation should annotate it
  (`({ x }: P): number => x`) — an unannotated value return infers `Unit` on
  Kotlin (a separate, pre-existing return-inference limit, not specific to
  destructuring). Rest / nested patterns warn + stay un-destructured.
- **Store reads → inline OR aliased (both work).** Read store state
  inline through the hook (`useApp().store.tasks()`) OR bind the hook to a
  local first (`const app = useApp(); app.store.tasks()`) — the alias
  **lowers** to a `useApp()` call at every use site, producing
  byte-identical native output to the inline form. (Aliasing previously
  failed the native build with `Unresolved reference 'app'`; it now
  compiles.)
- **Static attrs → literal OR module-level `const`.** A native-mapped
  static attribute (`<Image src=…>`, `<WebView src=… />` / `html=`, font,
  background, …) accepts an inline string literal OR a **module-level
  `const` string/number/boolean binding** referenced by name:

  ```tsx
  const CHART_URL = "https://x.example/c.png"
  // both emit AsyncImage(url:) / Coil AsyncImage(model=) identically:
  <Image src="https://x.example/c.png" alt="chart" />
  <Image src={CHART_URL} alt="chart" />
  ```

  A `let` (mutable) binding, a non-literal init (`const x = f()`), or a
  component-scope / unknown identifier is NOT resolved — it falls through
  to the normal "needs static" emit path. (Component-scope const +
  transitive `const B = A` resolution are tracked follow-ups.)

**Expressions**
| Shape | Notes |
|---|---|
| literals, identifiers, calls, member access | |
| string / array methods → native idioms | `map` / `filter` / `find` / `findIndex` / `some` / `every` / `reduce` / `sort` / `includes` / `indexOf` / `join` / `concat` / `flatMap` (arrays) and `startsWith` / `endsWith` / `split` / `repeat` / `trim` / `toUpperCase` / `toLowerCase` (strings) lower to the platform idiom — e.g. `join`→`joined(separator:)` / `joinToString`, `findIndex`→`(firstIndex(where:) ?? -1)` / `indexOfFirst` (JS `-1`-sentinel preserved), `split`→`components(separatedBy:)` / native split. `replace` lowers to a FIRST-only replace (Kotlin `replaceFirst`; Swift an IIFE over `replacingOccurrences(of:with:options:range:)` bounded to the first match) — distinct from `replaceAll`, which stays replace-ALL on both. `slice` and `Number()` lower too — with one honest divergence on `Number()`: a non-numeric string is `NaN` in JS but lowers to `?? 0` / `?: 0.0` (no clean native NaN in an Int-inferred context), so guard the input rather than relying on NaN propagation. `indexOf` / `lastIndexOf` / `includes` on an array of numbers compare by VALUE, as on the web's one `number` type (`pyreonNumIndexOf` / `pyreonNumLastIndexOf` / `pyreonNumIncludes`): on Kotlin for every numeric list, on Swift wherever the element type or the needle is fractional, so `[1, 2.5].indexOf(1)` is 0 and `includes(NaN)` finds a NaN while `indexOf(NaN)` does not. (An older note here said `slice` / `replace` / `Number()` were unmapped; only `replace` still was, and leaving it unmapped meant it was emitted VERBATIM — a hard swiftc error and a silently replace-ALL Kotlin build from one source line.) |
| `xs[i]` index access | arrays/lists; element-typed inference. A read the code only uses as present (`xs[i] * 2`) is the native subscript, which traps out of range (as dereferencing `undefined` fails on the web). A read the code **tests for absence** — `xs[i] ?? d`, `xs[i] === undefined` / `== null`, `xs[i]?.x` — is a **bounds-checked optional read** on both targets: Swift `(xs.indices.contains(i) ? xs[i] : nil)` (the runtime's single-evaluation `pyreonAt(xs, i)` when the receiver or index cannot be named twice, or the index is a number), Kotlin `xs.getOrNull(i)` (`pyreonAt` for a number index). A number index names an element only when whole and in range, as on the web (`xs[0.5]`, `xs[NaN]`, `xs[Infinity]` are absent, never truncated). Only an array receiver is affected (a `Record` / `Map` read is already optional). **A local** `const v = xs[i]` (or a ternary of indexed reads) becomes optional only when every use of THAT binding — resolved by scope, so an inner `v` or a `(v) =>` parameter is another binding — is an absence test or narrowed the way TypeScript narrows it: after an early `if (v === undefined) return / continue / break / throw` (a compound `if (v === undefined \|\| !ok(v)) continue` included), in the `else` of `if (v === undefined)`, the body of `if (v !== undefined)`, or the matching branch of `v === undefined ? a : b`. `let v = xs[i]; if (v === undefined) v = d` folds to `const v = xs[i] ?? d`. Any other use — a closure, an unguarded `v.length` next to a `v ?? d`, a reassignment — keeps the plain subscript (what it compiled to before) and the compiler **names it**, because natively that read still traps out of range. A truthiness test (`if (!xs[i])`) of a plain indexed read is NOT an absence test — it cannot be told from a test of a `boolean[]` element — so write `=== undefined` |
| `+ - * / %`, comparisons, `&& \|\|`, `!`, ternary | `===`/`!==` coalesce to native `==`/`!=`; `/` is always float division (→ `Double`, like JS). `&&` / `\|\|` lower for **boolean operands only**: with a string, number or optional operand (`b && v`, `v \|\| undefined`) there is no native lowering, and the compiler warns by name; write a ternary (`b ? v : undefined`) |
| `typeof x` | Lowers from the static type: `"string"`, `"number"`, `"boolean"`, `"function"`, `"object"`. An optional is `"undefined"` (or `"object"` where its absent text is `null`) when absent, tested at run time. A value whose type the compiler cannot tell is named, and its emit is `""`. |
| an optional in text (`` `${p.a}` ``, `'' + p.a`) | A missing `a?: string` reads `undefined`, as on the web. A property that may also be `null` (`a?: string \| null`) reads `null` on iOS and Android when it is missing, and `undefined` on the web: natively there is one nil. Write `p.a ?? ''` where the text matters. |
| a helper whose every return is `null` / `undefined` (`function maybe(n) { … return null … return }`) | Returns an optional of no value (Swift `Never?`, Kotlin `Nothing?`), typed with the nils its returns can give. Every read that does not ask which nil lowers: `??`, `== null`, a condition, `!`, an optional parameter, prop or return, an array element (joins as `""`), a container child (renders nothing), a `<Text>` / `<Heading>` child (adds `""`). A read that asks which nil (text, `=== null` / `=== undefined`, `typeof`) is answered from the returns when there is one kind. When the value can be either nil (also through a ternary, `??`, a local, a return or a parameter, and for any value typed with both), it is a **compile error** that names the value and the read: natively there is one nil (#5310). The same goes for `===`, `includes` and `indexOf` where a `null` may meet an `undefined`, in a condition as in a value (asking for both, `x === null || x === undefined`, is the loose `x == null` and lowers), and for `JSON.stringify` of a value that may be `undefined`. |
| `**` (exponent) | → `pow(Double(a), Double(b))` (Swift) / `Math.pow((a).toDouble(), (b).toDouble())` (Kotlin); result is `Double` (matches JS), right-associative |
| `& \| ^ << >>` (bitwise) | Swift keeps the symbols; Kotlin uses the infix functions `and`/`or`/`xor`/`shl`/`shr` (compound operands parenthesized to preserve JS grouping). `>>>` is NOT lowered |
| optional **narrowing** (`x === undefined ? a : f(x)`, `x != null && <X x/>`, `if (x) { … }`, `if (x === undefined) return …; use(x)`, `x ? x.len : 0`, `x !== undefined && x.length > 0`, `!x \|\| x.length === 0`, `a !== undefined && b !== undefined ? a > b : c`) | the branch TypeScript narrowed reads an unwrapped binding: Swift `if let` / `guard let` / `x.map { x in … } ?? a`; Kotlin smart-casts a parameter or local and BINDS what it cannot smart-cast — a signal, a computed, a data-class field — with `when (val x = …)` / `x?.let { x -> … }` / `val x = … ?: run { … }`. The subject may be an identifier (a callback parameter too), a signal / computed / service read, or a member chain (`b.tags`, `props.book.note`, `o?.items`); a call of anything else (`next()` on a function value or a helper) is not re-read as the same value, and is named. A `&&` / `\|\|` whose left side narrows unwraps its right side, evaluated once and in the web's order, unless a call between the test and the read may change the value (`v !== undefined && bump() && v.length > 3`), which is named. A truthiness test on a string / number / boolean keeps JS semantics (`''`, `0`, `false` take the falsy branch). A branch that WRITES the narrowed value (or re-declares its name) is not rewritten and warns by name (`optional-narrowing.ts`) |
| `a?.b` (optional chaining) | **member access** lowers to native `?.` (and **propagates** down the chain — `a?.b.c` → `a?.b?.c` — required for Kotlin). Optional **call** `f?.()` / `props.onDone?.()` lowers to Swift `f?()` / Kotlin `f?.invoke()`. Optional **index** `a?.[i]` lowers to a bounds-safe read (`xs.indices.contains(i) ? xs[i] : nil` / `xs.getOrNull(i)`) — the web's `undefined` for a missing element; a receiver or index that cannot be read twice warns by name |
| `Math.<fn>(…)` | `abs/min/max/floor/ceil/round/sqrt/cbrt/pow/hypot/sin/cos/tan/atan2/log/log10/log2/exp/trunc` + `PI`/`E`/`random` lower to native (Foundation free fns on Swift; java.lang.Math / kotlin.math with `.toDouble()` arg coercion on Kotlin). Every ECMAScript `Math` member either lowers or warns by name (`math-lowering.ts`, locked by `native-math-totality.test.ts`) |
| `Map<K, V>` / `Set<T>` / `Record<string, T>` | INSERTION order on every target, as on the web: Kotlin's `mutableMapOf` / `mutableSetOf` are LinkedHashMap / LinkedHashSet, and Swift spells them with the runtime's ordered twins `PyreonMap` / `PyreonSet` (`PyreonCollections.swift` — dictionary / array literals, `m[k]`, `removeValue(forKey:)`, `insert`, `contains`, `keys`, `values` as on `Dictionary` / `Set`). Before, Swift used `Dictionary` / `Set`, whose order follows a per-process-seeded hash, so the same `Record` rendered in a different order on each launch. Setting an existing key keeps its position, delete + re-add moves it to the end, a duplicate key in a constructor keeps the first position with the last value; a string-keyed map stringifies as a JSON object in insertion order. `m.keys()` / `m.values()` and `Object.keys(r)` / `Object.values(r)` on a map lower to the keys / values in that order; `new Map(other)` copies. Executed against the web's own answers by `native-ordered-collections.test.ts` |
| `new Date(…)` / `Date.parse` / `Date.UTC` / `d.getFullYear()`…`d.getMilliseconds()` (and `getUTC…`) / `d.getTime()` / `d.getTimezoneOffset()` / `d.toISOString()` / `d.toJSON()` / `d.valueOf()` | A date IS its epoch milliseconds natively (a `Double`, NaN when invalid — the representation `Date.now()` and the `Intl` formatters already use), and a `Date`-typed field or parameter is a `Double`. `new Date(x)` is milliseconds or an ECMAScript date string, `new Date(y, m, d, h, mi, s, ms)` is local time with the web's roll-over (and 0…99 → 19xx), and each getter reads the device zone (or UTC) with the web's conventions (0-based month, Sunday = 0) through the runtimes' `PyreonDate` (`PyreonDate.swift` — proleptic Gregorian arithmetic; `PyreonDate.kt` — `java.time`). Parsing takes the ECMAScript date-time format only (a date-only string is UTC, a date-time without an offset is local); a browser's guess at other formats is NaN. `toISOString()` of an invalid date reads `Invalid Date` where the web throws, and so does `toJSON()`, where the web returns `null`. `toJSON()` is decided by the receiver's type (no JavaScript number has one; a flow's `toJSON()` snapshot is left to its plugin), and `valueOf()` is the value itself (`native-date-tojson.test.ts`). The setters (`setHours`, `setTime`, `setUTC…`, …) mutate in place and stay named, as does a `Date.prototype.…` (or any `X.prototype`) that reaches the output. Executed against the web's own answers under a DST time zone by `native-date.test.ts` |
| `parseInt` / `parseFloat` / `Number(text)` / `isNaN` / `isFinite` (and the `Number.` spellings) | A string argument goes through the runtimes' ECMAScript algorithms (`pyreonParseInt` / `pyreonParseFloat` / `pyreonToNumber` in `PyreonNumber.swift` / `.kt`): a valid PREFIX parses (`parseInt("3.5")` is 3, `parseFloat("12px")` is 12), `Number` trims and reads `""` as 0 and `0x`/`0o`/`0b` integers, exactly as the web. `parseFloat` / `Number` are Doubles, so a failure is NaN (printed `NaN`). `parseInt` is an integer natively, which cannot be NaN: a failed parse is 0, and `isNaN(parseInt(s))` is lowered as "did the parse fail" — test the call, not a variable holding its result (that folds to `false`, and says so). Integers past 2^53 stay exact natively where the web rounds. Executed against the web's own answers by `native-platform-globals.test.ts` |
| `Number(n)` over a number — **the int→double conversion** | PMTC types a bare `number` as an integer unless it sees float evidence, and neither target converts implicitly (Swift has no Int→Double conversion; Kotlin `Long / Long` truncates). `Number(n)` is the identity on the web and lowers to `Double(n)` / `(n).toDouble()` over an integer, and to `n` itself over a value already known to be a Double. Write `const nF: Double = Number(n)` where a count meets float arithmetic; never convert by counting (`let f = 0.0; for (…) f = f + 1.0`) |
| `NaN` / `Infinity` / `Number.NaN` · `POSITIVE_INFINITY` · `NEGATIVE_INFINITY` · `MAX_VALUE` · `MIN_VALUE` · `EPSILON` | Lower to the Double constants (`Double.nan` / `Double.NaN`, `Double.infinity` / `Double.POSITIVE_INFINITY`, …; `number-constants.ts`). They used to reach the output verbatim and fail to compile, so shared code spelled NaN `0.0 / 0.0` — kotlinc warns "division by zero" for that; write `NaN` |
| `a.localeCompare(b)` / `crypto.randomUUID()` / `console.log`·`info`·`debug`·`warn`·`error` | `localeCompare` → Foundation `localizedCompare` / `java.text.Collator` (the default locale's collation, -1 / 0 / 1; a locale or options argument warns). `crypto.randomUUID()` → a lower-case v4 UUID on both. Every `console` level → the platform print, arguments joined with a space |
| any other JavaScript/browser global (`fetch`, `localStorage`, `window`, `document`, …) or JavaScript-only method (`toISOString`, `getFullYear`, `toPrecision`, …) | Not lowered. The compiler warns about each one that reaches the emitted Swift or Kotlin, and says what to write instead |
| `async` functions, `await`, `Promise<T>`, `.then` / `.catch` / `.finally`, `Promise.all` / `race` / `resolve` / `reject`, `new Promise(…)` | Since 0.64, as on the web: see [Async functions](#async-functions). `Promise.allSettled` and `Promise.any` are named as not lowered |
| `setTimeout(fn, ms)` / `setInterval(fn, ms)` / `clearTimeout(id)` / `clearInterval(id)` | Lower to the runtimes' `PyreonTimers` (`PyreonTimers.swift` — a `Timer` in the main run loop's common modes, so it fires during a scroll as a browser's does; `PyreonTimers.kt` — the main looper's `Handler`). The web's contract holds on both: main-thread callbacks after at least `ms` (a negative delay is 0), positive never-reused ids (an Int / Long you can keep in a signal), a clear of an unknown, fired or cleared id is a no-op, a timeout forgets itself once run and an interval lives until cleared. A named function reference is called from a closure. Extra arguments (`setTimeout(fn, ms, a)`) warn. A timer started directly in the component body (`const id = setInterval(fn, ms)`, `let t = setTimeout(…)`, or a bare `setInterval(fn, ms)` statement) starts once when the view mounts, as the web's run-once body does: the id becomes state assigned in `.onAppear` / `LaunchedEffect(Unit)`, never a value re-evaluated per render; a timer nested inside some other body value (`[setTimeout(f, 1)]`) warns by name. For a timer tied to the component's lifetime, `useTimeout` / `useInterval` from @pyreon/hooks still lower and clear themselves. Executed against the web's own ordering by `native-timers.test.ts` (both runtimes) |
| `Intl.DateTimeFormat` / `Intl.NumberFormat` / `toLocaleString` (#3980) | `new Intl.DateTimeFormat(locale, { dateStyle, timeStyle, timeZone, weekday, year, month, day, hour, minute, second, hour12, hourCycle, timeZoneName })` and `new Intl.NumberFormat(locale, { style: decimal\|currency\|percent, currency, currencyDisplay: symbol\|code\|name, minimum/maximumFractionDigits, minimumIntegerDigits, useGrouping })` lower to the runtimes' `PyreonDateTimeFormat` / `PyreonNumberFormat` (Foundation `DateFormatter`/`NumberFormatter`; `android.icu`), bound to a `const` (module or component) or inline; `fmt.format(x)` takes epoch milliseconds (`Date.now()`, a number signal) or `new Date(ms)` / `new Date()` written at the call. `n.toLocaleString(locale?, opts?)` and `new Date(ms).toLocaleDateString/TimeString/String(…)` lower with ECMA-402's per-method defaults. Component options become the SAME ICU skeleton V8 builds, so the pattern choice is the web's algorithm; the strings differ from Chrome only where the platform's CLDR data does — the iOS output matched Safari's `Intl` on all 350 differential cases, and a curated table matches V8 exactly (`intl-differential.test.ts`). Every other option, `Intl` member (`PluralRules`, `RelativeTimeFormat`, …) and formatter method (`formatToParts`, `resolvedOptions`, …) is a NAMED warning; a locale LIST uses its first entry (warned). Formatter bindings are recognized per FILE, so another `.format()`-bearing binding of the same name elsewhere in the file would be claimed too |
| `{cond && <View/>}` conditional render | lowers to `if cond { view }` (SwiftUI) / `if (cond) { view }` (Compose) — the same form `<Show>` emits; parens are seen through so `{cond && (a ? <X/> : <Y/>)}` lowers too. (A value-only `a && b` with no view RHS stays a value expression.) |
| `x++` / `x--` | in a value position it steps the variable and gives the web's value (`x++` the old one, `++x` the new one); statement-position composes via `.update` |
| a hook or store imported from another source file | a whole `const x = useX(…)` statement in a component body inlines the hook (`inline-hooks.ts`), from a `.ts` or `.tsx` module, whatever its arity — a `use*` function is a hook, never read as a component; a store a compiled `.tsx` file defines LOWERS in the importer, also inside a closure (`createHttp({ use: [bearer(() => useAuth().store.token())] })`, see the next row); a function a compiled file declares is called as one. Any other call left after inlining (a closure, a handler, module scope) is NAMED on both targets exactly when no compiled file's output declares it (#4953): a `.ts` home, a home outside the build's input set, a non-function export. Resolved through the module index, so `export { f }`, a default export, a barrel and a `tsconfig` path alias count as the build counts them; an alias that resolves to no file is named without claiming more than PMTC knows |
| `sig.set(v)` / `sig.update(fn)` | lower to native assignment; `.update` takes an arrow with one parameter, written in the call, with an expression or several statements (a constant, a loop, an early `return`), whose param isn't shadowed |
| `sig.subscribe(fn)` / `sig.direct(fn)` / `sig.trigger()` / `sig.debug()` / a computed's `.dispose()` / a storage signal's `.remove()` | NOT lowered — NAMED. Natively a signal is a plain property holding the value, not a signal object; the warning says what to write instead (an `effect()` for a subscription, `.set(initial)` to reset a storage signal, whose stored entry is then overwritten rather than deleted). `native-signal-object-methods.test.ts` |
| object literals | construct declared structs / synthesized types; an **anonymous all-scalar-literal** object (`{ id: 1, name: 'a' }`) matching no declared struct **synthesizes** a module-scope struct (Swift `Codable`) / data class (Kotlin), deduped by field name:type shape (`__Obj0`, …; cross-target names align) — replaces the old labelled-tuple emit (illegal single-field Swift tuple; tuple key-paths break `ForEach(id:)`). A **non-literal field whose type INFERS to a scalar** (`{ id: count(), name: label() }` — signal reads) now synthesizes too; a CONDITIONAL field (`flag ? ['a'] : ['b']`, `flag ? ['a'] : []`, `flag ? { a: 1 } : { a: 2 }`) has the type its branches share (an untyped `[]` branch takes the other branch's array type) and a typed empty array (`[] as string[]`) types itself (#4956); a conditional whose branches share no type is NAMED on both targets. A read whose inferred type is an array of scalars or an optional scalar (`list()`, `maybe()?.id`, `xs() ?? []`) types its field too. A field whose value is a struct / class read keeps the tuple emit and is NAMED: every literal the synthesis rejects carries a cause (a generic one when no specific rule explains it), reported when the tuple reaches the final emit. A struct initializer keeps JavaScript's source evaluation order of its values (Swift binds two effectful values in source order when declaration order would swap them; Kotlin passes them in source order). `{ ...t, field: v }` becomes Swift IIFE-copy / Kotlin `.copy(...)` for ANY source expression whose type is known — the signal-read update `u.set({ ...u(), age: n })`, a member `{ ...props.user, … }`, a call — and the result keeps the source's type, so a `computed` returning it is typed; a source whose type cannot be inferred is emitted with its overrides and named by a warning (before, every non-identifier source dropped the spread entirely, silently). A struct property holds ONE native nil, read as its declared type says, so a literal (or a spread override) that writes a nil the struct does not declare (`{ id, tag: undefined }` matched to a struct with `tag: string \| null`, `null` into `tag?: string`) is warned by name at the literal (with its line and function, code `nil-struct`); both emitters check every object literal they construct as a declared struct (`nil-kind.ts`; a struct the compiler synthesizes takes its types from the literals). A literal that omits a property matches a declared struct by subset only where TypeScript lets it omit that property (`f?: T` / `f: T \| undefined`, not `f: T \| null`), so no `null` is constructed that the source did not write. Where several declared structs have the literal's field names, the literal (and an un-annotated function returning it) is the one whose properties declare the nils it writes (`{ id, tag: null }` is `Q { tag: string \| null }`, not a `P { tag?: string }` declared first); none holds them: the first, warned `nil-struct` (#5079). An un-annotated function returning an annotated local (`const q: Q = …; return q`) returns the annotation's type (#5079), and one returning a literal no declared struct describes returns a struct of its own named after it (`mk` → `MkResult`), so its callers build (#5111). A scalar cast to a type with a nil (`tag: 'a' as string \| null`) types the synthesized field optional, and a literal `const` written through a property later (`o.tag = x`) is a Swift `var` (#5128) |
| array literals + spreads | `[...xs, item]` → concatenation |
| a component, `const`, helper or store EXPORTED by another `.tsx` file of the app | the app's files compile into one Swift module / Kotlin package. An exported binding ANOTHER COMPILED FILE IMPORTS AND USES (directly, or through a hook inlined into it) is declared module-visible (Swift `let` / internal, Kotlin `internal val`) and the importer reads it (#4968); every other export stays file-private, so two files exporting a common name (`TITLE`, `styles`, `config`) still build. An imported component's call site is lowered from the props its own file declares — `on*` callbacks, spreads, render props, children, Swift's declaration-order arguments, and its inline prop structs (#4969); a store imported from the file that defines it reads that file's singleton, inline (`useAuth().store.token()`, also inside a `bearer(() => …)` token) or bound (`const auth = useAuth()`) (#4953); a call of a module function or closure const (this file's or an imported one) keeps its call, unless a closer binding of that name shadows it where the call is written (a signal, computed, const, destructured prop, local function, callback or loop parameter, a handler's own local, a `catch` parameter), exactly as in TypeScript; a prop read as `props.x` shadows nothing. Resolved through named, default and aliased exports, re-exports, barrels and `tsconfig`/`jsconfig` `paths` + `baseUrl`, resolved as TypeScript resolves them (`extends`, and a solution-style `references` layout such as Vite's `tsconfig.app.json`; `module-index.ts`, `module-resolve.ts`). `native check --source=<file or subdirectory>` knows the whole app source tree (`--app-source`, else the package's `src/` or the top-level folder holding `--source`, such as `app/`) and reports only on what `--source` names. A compile error where native code reads it: a value imported under another name than the declaration's, a namespace import read as `UI.Panel`, a value from a `.ts` module or a `.tsx` outside the build, and an import whose module or export is not found. NAMED by `build` / `check`: a module-visible name another file also declares (a redeclaration natively). Module `signal()` state stays file-local (named, see below) |
| zero-param accessor arrows in condition positions | unwrap to their body (`when={() => cond()}`) |
| BLOCK-bodied accessors (`each={() => { const kept = …; return kept }}`, `when`, a primitive's or `<WebView>`'s value prop, a text child, an invoked `(() => { …; return x })()`) | at the component's own JSX level, on `<For>` / `<Show>` / `<WebView>` or a primitive, a block whose every path returns a non-JSX value is lifted into a synthetic component `computed` and read from there (`block-accessor-lift.ts`; both targets, compiled by `native-block-accessor.test.ts`). Every reader of an accessor — the compiler's and every package plugin's (a chart host's `data`, a Flow `<path d>`) — goes through one helper (`accessorBody`, exported from `@pyreon/native-compiler/plugin-api`), so any block it cannot lower — inside a callback (a `<For>` row, a render prop), with a path that returns nothing, returning JSX on a path, or `async` — is NAMED on both targets, never read as `""` in silence (#4950). The emit still carries the empty value, so the warning is the fix's pointer. `native-block-accessor-readers.test.ts` parses the compiler's and every plugin's sources and fails on any other read of a zero-parameter arrow's `.body`. On Android a computed (lifted or written) that reads a prop or a plain `value` binding is `remember`ed keyed on them, so it recomputes when they change. On a USER component's prop a block arrow is never lifted and is passed through as a closure: right for a prop the component declares as a function. On a prop it declares as a VALUE (`title: string`, optional or not) the closure is a type error on both targets, so the shape is warned BY NAME on both (`<Label title>: a block-bodied arrow … is passed to \`title\`, which \`Label\` declares as a value`) and the native build fails until the statements move into a component-level `computed` or the arrow gets an expression body. A prop whose type the compiler cannot see (a component from another file) gets no such warning |
| zero-arg accessors in TEXT/child position | both spellings resolve to the VALUE: the inline arrow `{() => shout()}` unwraps to its body, and a bare reference to a zero-arg function (`const shout = () => …` used as `{shout}`) is CALLED. Native has no accessor concept — the surrounding body re-runs — so the call is the equivalent. Scope is text/child position and arity zero: a bare reference in PROP position (`onPress={handler}`) stays a reference, and a function taking arguments is left alone |
| a type imported from another source file (`import type { Item } from './Shared'`) | an alias, `interface`, string union or TS `enum` from a sibling `.tsx` types the importing file (its fields are known, through re-exports and the types it names in turn) and is DECLARED ONCE — not copied into every importer, which was an invalid redeclaration on both targets (#4949). A render callback handed to a sibling's component gets that component's declared parameter types. Who declares it is decided per TYPE by what the build compiles (its input set): a type whose home file is compiled is declared there; one from a module the build does not compile (a `.ts` module, a `.tsx` outside `--source`) by the first compiled file, in case-insensitive path order, that copies that type in — so files importing different types of one shared `types.ts` each declare their own; a file compiled on its own declares what it imports. `build` / `check` name two different types of one name, saying whether each file declares its own or imports one. An aliased type import is named, not resolved. `check --typecheck` compiles the whole app module (every file, the runtime and every installed package's co-located Swift) against the iOS simulator SDK (the macOS SDK when only Command Line Tools are installed, said in the result; a compiler that hangs or cannot start is a named result), so a co-located capability (`useFetch` → `PyreonFetch`) and a sibling's type are found (#4944) |

**Types**
| Shape | Notes |
|---|---|
| `string` / `number` / `boolean`, arrays, `T \| null` | **`number` infers `Int` OR `Double`** from literal evidence — including THROUGH an explicit annotation: `signal<{ price: number }[]>([{ price: 2.5 }])` types the field Double, because a TS `number` carries no int/float distinction and so must not override the initializer beside it (the annotated and un-annotated spellings emit identically). Literal evidence: a fractional literal (`12.5`) → `Double`, integer literals stay `Int`. Applies to scalars (`signal(12.5)` / `signal<number>(12.5)`), struct fields, array elements (`signal([12.5, 8.3])` → `[Double]`), and `reduce` seeds (a Double accumulation flips the seed to `0.0`). Whole-number elements in a Double array render `15.0` so `[Double]` / `List<Double>` stays homogeneous. |
| `type X = {...}` / interfaces | become Codable structs / @Serializable data classes |
| string-literal unions | become native enums. A binding annotated with one (`const m: Mode = 'off'`, `'on' as Mode`, `computed<Mode>`) stays the String it is on the web; where a position's TYPE is the union (a parameter, prop, struct field, `.set`, a return, a default) a literal is the case and any other String is looked up by its raw value (a string that is no member becomes the union's first member) (#4972). An enum value read as a string (concatenated, interpolated, rendered, passed to a `string` parameter or prop, a String method, a comparison with a string) is its original string on both targets. On Android the enum declares that string (`enum class Mode(val rawValue: String)`), and an entry whose name differs carries `@SerialName`, so JSON and storage carry the original string; data stored by 0.55 under a mangled entry name (`text_plain` for `'text/plain'`) still decodes |
| `(typeof LIST)[number]` over `const LIST = ['en', 'cs'] as const` | the same union as `'en' \| 'cs'`, and the same native enum (#5017): also with `as const satisfies readonly string[]`, `Object.freeze([…] as const)`, as one branch of a wider union, and for a list or an alias imported from another file of the app |
| an alias of a plain type (`type Id = string`, `type Ids = Id[]`, `type Scores = Record<Id, number>`, `Todo['id']`) | read as its body wherever it is named. An alias of a string union is an enum, one of an object type a struct |
| a value written into a map or array of union values by index (`r['a'] = 'list-view'`), and a key of a map keyed by a union (`{ a: 1, 'b-x': 2 }`, `counts['b-x']`) | written against the enum, as an object literal, `new Map` and `.set` are (#5022), a conditional value included. `new Map<K, V>(xs.map(…))` spells its type arguments on Swift |
| `{ ...counts, b: 2 }`, `{ ...defaults, ...own }` over records | a new map with the entries in source order, a later value replacing an earlier one in place. A spread of a struct, or of a record of another type, into a record is named |
| an element under another name (`import { Video as Clip } from '@pyreon/primitives'`, `import * as P from '@pyreon/primitives'` with `<P.Stack>`, `const Row = Stack`) | lowers as the element it names, on both targets. Since 0.63 that holds for the elements of every Pyreon package, for `<P.Stack>`, for a constant and for a file of the app that passes one on, and `signal`, `computed`, `effect` and `batch` count from every package that exports them, `@pyreon/store` included |
| something of your own with the name of a framework function (a prop `effect`, a store key `batch`, a constant `signal`, a function `announce`) | is yours, in every scope, and has its name in Swift and Kotlin. Since 0.63 it can stand beside the framework's own one under an alias (`import { announce as say } from '@pyreon/a11y'`). Since 0.63 a function, a constant or a variable of yours has a `_` at its end in native code where a native runtime or the platform has a function of that name (`compact`, `step`, `useParams`, `max`, `print`, `listOf`): `compact_`. Write that in a Swift or Kotlin file of your own that calls it. A prop, a store key and a type keep their name |
| a type of the app (`interface`, `type`, `enum`) | has one name in the whole app, because its files compile into one Swift module / Kotlin package. Since 0.63 two files can each have their own `interface Props`, a type can have a component's name, and an import can call a type something else (`import type { Item as Row }`, or through `export { type Item as Row }`) or read it through its file (`import type * as models`, `models.Row`, or `import('./models').Row`). It is the author's name where native code can have it. A character that no native name can hold becomes `_` (`Mode$` is `Mode_`), a word of the language gets a `_` at its end, and a type gets the name of its file where a component, a function or another type has its name (`Props_Card`; of several types the only exported one keeps its name), or where a file that uses it has its name for something else: `import { Row } from '@pyreon/coolgrid'` beside `import type { Row as Entry } from './models'` makes it `Row_models`. So does `export type { Row as Entry }` in a file that also has an `export *` of a package, because the build does not know the names in it. A constant gives way to a type: `const Mode = 'dark'` beside `type Mode` is `ModeValue`, and since 0.63 other files can import both from a `.tsx` file (a constant of a `.ts` file has no native code: the build stops where one is read). The code of the `.tsx` file that declares the type says so in a comment at its top, for Swift or Kotlin that you write by hand; the new name of a type of a `.ts` file is only in the code itself. Warnings have the names of the file |
| a prop, or a key of a store or a model, with the name of a function that native code calls (`compact`, `max`) | works beside `Math.max`, `console.log` and every other call of the platform. Since 0.63 the build for iOS stops, and names the prop or the key, where the component, store or model calls a function of a native runtime under that name: a prop `compact` beside an axis with `format={compact}` from `@pyreon/charts`. Rename the prop or the key |
| TS `enum` | a STRING enum (`enum Filter { All = 'all', Done = 'done' }`) is its string-literal union — a native `enum Filter: String` / `enum class Filter`, and `Filter.Done` is `.done` / `Filter.done`; a NUMERIC enum (`enum Dir { Up, Down = 5, Left }`) is `number`, each member its value with TypeScript's auto-increment (`Dir.Left` is 6), as on the web. A mixed string / number or computed enum, and a reverse lookup `Dir[0]`, warn by name |
| anonymous object types in props | synthesize named structs (`UserPage`+`params` → `UserPageParam`); declared structs win on structural match |
| generics beyond the recognized hooks' `<T>` slots | NOT supported |

**Statements (function/computed bodies)**: `const`/`let` (incl.
**multi-declarator** `const a = 1, b = 2` → split into one decl each),
`return`, `if`/`else`, **`for…of` / `while` / `switch`** (→ native `for in` /
`while` / `switch`·`when`), and **reassignment** — `t = t + x`, `+= -= *= /=
%=` (a reassigned local is emitted `var`, not `let`/`val`, automatically), so
an imperative loop body can accumulate. The C-style COUNT loop
(`for (let i = 0; i < n; i++)`, descending, `<=`/`>=`, a positive literal step,
and the cached-bound `for (let i = 0, n = xs.length; i < n; i++)`) lowers to a
native range loop; any other `for` warns by name — rewrite it as `while` or
`for…of`. **Array** destructuring of
locals (`const [a, b] = xs()`) LOWERS — in function/computed bodies (a
block-scoped container + indexed `let`s) AND at component scope (a synthetic
container const + `__pyDestrN[i]` aliases, the same IR as the explicit
`xs()[0]` shape; the component-scope form was a silent drop until 2026-08 —
the emit referenced `a`/`b` unbound and failed swiftc/kotlinc with zero
warnings). Holes, rest, defaults, and nested patterns warn by name — at BOTH
scopes — and the declaration is skipped whole, never half-bound.
(**Object** destructuring `const {a, b} = obj` DOES lower — body-local,
component-param, and hook-result forms, e.g. `const { data } = useFetch(url)`;
its non-simple component-scope shapes now warn loudly too, where they
previously vanished silently.)
`<For>` remains the idiom for RENDERING a list; these loops are for
in-body data work.

**Top-level functions: component or helper** — the BODY decides, not the
parameter count. A camelCase `function` with no JSX in any `return` is a
plain helper (Swift `func`, Kotlin `fun`) whether it takes parameters or not,
exported or not, with its return type inferred from the body when it has no
annotation (through calls to the file's other helpers too); its call sites
are calls (`computeTotal()`). A PascalCase function, or one that returns JSX,
is a component. A zero-parameter `use*` function with no return annotation
is a hook, inlined where a component calls it. Until 0.58 a zero-parameter helper without a return
annotation was emitted as a view: `struct computeTotal: View` (does not
compile) and a Kotlin `@Composable` returning `Unit` (compiles, and every
caller got the wrong value). A zero-parameter ARROW `const` stays a module
closure, called the same way. A helper whose every return is `null` /
`undefined` (and has no return annotation) is a function with no result: as a
container's child (also as a ternary or `&&` branch) its call renders nothing, as
a `<Text>` / `<Heading>` child it adds "" to the text, and as a statement it
runs, all as on the web; anywhere its value is read (an argument, a prop, a
return, a template or concatenation, an operand, a `<For>` render function's
result, a ternary or `&&` branch inside a `<Text>`) it is warned by name, since a function with no result cannot give one
— annotate the return type. A helper named like a SwiftUI `View` member
(`hidden`, `padding`, …) is called through a file-scope alias inside a
component, where the bare name is the modifier. An un-annotated `let u = undefined` (or
`= null`) takes its type from the function's optional return annotation when
it is returned, else from the values later written to it (`if (n > 1) u = 'x'`
→ `String?`); one whose writes do not share a type (`u = 1` and `u = 'x'`), or
are made inside a callback, is warned by name — annotate it
(`let u: string | undefined = undefined`).

An INFERRED type is used only when all of its evidence fits it: every
`return` of an un-annotated function, every value written to a local
initialised to `undefined`, every returned object literal (same field names,
each field's values one type), and every value a declared struct's property
receives when a literal is matched to it (`{ id: v }` with a string `v` is not
a `Row { id: number }`). "Fits" is one rule at every edge (a return, a write
to a nil local, a property or element write, a `push`, a helper argument): a
value of unknown type does not fit; an integer LITERAL fits a `Double` slot
(it is spelled as a double), but an integer EXPRESSION does not (`n / 2` into
a `Double`, `return n` beside `return 0.5`), since neither target converts it;
a `Double` never fits an `Int` slot; an empty `[]` fits any typed array. A
helper whose returns do not all fit is dropped with its named warning; a nil
local whose writes do not fit is
warned by name, as is one whose only array write is `[]` (TypeScript narrows
it to the array after `u = []`, Swift keeps the optional); a property,
element, `push` or argument edge whose two types
are both known and do not fit is warned by name (an edge with a type the
compiler cannot decide, such as a struct it did not synthesise, is left to the
toolchain). A helper is inferred only after every other helper it calls, so
declaration order does not change its type.

A function is a VIEW function, never a value helper, when what it RETURNS is a
view in any form: an element, an array of elements, a `.map` / `.flatMap` to
elements (or an array method passing one on: `slice`, `filter`, `concat`, …), a
local holding one, a conditional with one in a branch, or a call to another
view function. A function that only builds JSX inside a callback it does not
return is a value helper. A view function keeps the component path and the
named "calls a JSX-returning helper as a FUNCTION" warning where it is called.

A write through a property or an element (`o.n = x`, `xs[i] = x`,
`o.items.push(x)`, `o.n++`) lowers silently only when the written local is
PROVEN to own what it changes, because natively an object is a struct VALUE on
iOS (every earlier binding, element, argument or closure holds its own copy)
while on the web it is one shared object. Proven means: the local is declared
in this body and initialised from a fresh object or array literal (every object
or array the write walks through is itself a fresh literal, also when stored
later), and neither it nor any part the write walks through was read as a value
(bound, stored, passed, captured, used as a method's receiver) before the
write, where "before" also covers anything in the same loop, anything inside a
closure that does not own the local, and everything when the write itself is
in such a closure. A value returned from the body that owns it is not a read
(nothing of that run writes after it), a spread copy `[...xs]` holds the
elements and not the array, and a `for … of` only walks the array (a write
inside that loop is named: natively the loop walks a copy). Every other write,
including one through a parameter, a call's result, another binding, an array
element or a loop variable, is warned by name. Some safe code is warned (a
write after the array was passed to a helper that only reads it): take a copy
for the call (`f([...xs])`) or build the value before handing it on. A write
anywhere counts: a statement, an initialiser (`const k = o.n++`), an argument,
a ternary branch, or a closure (block or expression bodied); the same list of
writes decides which locals are a Swift `var`. A root the body does not
declare (a parameter, a module or component binding) is named too; only a
native reference handle is not judged (a binding holding the result of a
framework call that lowers to a class, such as `ref.current = v` on
`useLatest(…)` or a flow handle), because natively it is one shared object as
on the web. What each framework call lowers to is one table
(`framework-calls.ts`), so `untrack(() => v)` and `batch(() => v)`, which
lower to `v` itself, are judged like `v`. `m.set(k, v)`, `s.add(v)`,
`.delete(k)` and `.clear()` on a `Map` or `Set` are writes too (both are
value types on Swift), and so is a write in a `case` test. A local is known to
hold a `Map` or `Set` the same ways the emitter types it: `new Map` / `new Set`,
a declared type, a helper whose every return is one (also with no return type,
`function mk() { return new Map() }`), either branch of a ternary, a field of a
typed parameter or of what a local holds (`b.m`, `const { m } = b`), and the
collection a built-in callback is handed (`m.forEach((v, k, all) => …)`, where
`all` is `m`). The `var` decision follows the check's verdict, not the fact
that it looked: only a local whose write is PROVEN to reach the only copy
becomes a Swift `var`. Proven means the collection was created in this function
(`new Map(…)`, a ternary of such values, or a call of a file function that
returns a new `Map` / `Set` on every path, such as
`function mk() { return new Map() }`), and nothing held it before the write. A
module `Map` / `Set` written itself (`M.set(…)`) is proven while the file never
hands it on as a value (binds it to another name, passes, stores or returns
it). Every other `Map` / `Set` write stops the compile with an error that names
it. This covers a parameter, a module binding held by a local, a helper that
returns a parameter or a module binding, a field, an element, or a collection
handed on earlier. On iOS such a write would change a copy while the other
holders kept the old contents. Reference semantics for shared collections
(#5305) will lower them. A type annotation does not make a write provable: it
says what the value is, not who else holds it. A collection written through a
field of a fresh literal local (`const b: Box = { m: new Map() }; b.m.set(…)`)
makes that local a Swift `var`. A callback that takes the collection itself as
an argument (`xs.forEach((v, i, all) => …)`) is named: the native callbacks
are not handed it. An optional `Map` / `Set` receiver keeps the web's
`undefined`: `find(1)?.size`, `?.has(k)` and `?.get(k)` lower to optional
reads. A parameter shadows the file's binding of the same name. A callback that a
built-in runs during the call (`forEach`, `map`, `filter`, `reduce`, `some`,
`every`, `find`, `flatMap`, `sort`, and `forEach` on a `Map` or `Set`) on a
receiver known to be an array, `Map` or `Set` is judged as if its body were a
loop at that point: `ids.forEach((i) => byId.set(i, …)); return byId` lowers
silently, while a copy taken in one run, a value the callback returns, and a
write to the array being walked are named. A callback passed to any other
function keeps the closure rule. An in-place array method (`push`, `unshift`,
`pop`, `shift`, `reverse`, `sort` with a comparator, `fill`) on a local array
the function declares, or an array field of one, changes that array in place,
as a statement and as a value, and gives the web's result: `push` / `unshift`
the new length, `pop` / `shift` the removed element or `undefined`, `reverse` /
`sort` / `fill` the array itself (a later write through the array that result
is bound to is named). Any other receiver (a parameter, a callback or loop
variable, a prop, a component or module constant, an optional `t?.reverse()`)
keeps the copying form: its result is the web's, but the receiver itself is not
changed, so `reverse` / `sort` / `fill` there are named (as a statement they do
nothing; a `sort` statement sorts in place, as before). A `push` / `unshift`
whose result is used there is named, and on Kotlin an array inside a list of
lists is named. `splice` and `copyWithin` stay named. A
`beforeEach` guard that returns nothing (a bare
`return`, `return undefined`, or falling off the end) allows the navigation, as
on the web; one that can return anything other than a boolean, including
through a call to another helper, is a compile error.

**Error handling** — `throw` and `try`/`catch`/`finally` lower in helper,
handler and computed bodies. `throw new Error(message)` (any `…Error`
constructor), `throw 'message'` and a rethrow of the `catch` binding
(`throw e`) are the supported forms; `e.message` in a catch body reads the
message on both targets. The two targets have different error models, and the
lowering follows each one:

- **Kotlin** exceptions are unchecked, like JavaScript's: `throw` and
  `try`/`catch (e: Exception)`/`finally` map one-to-one and no signature
  changes. A catch around a body that suspends rethrows coroutine
  cancellation, which is no error.
- **Swift** errors are checked: a helper that lets an error escape is emitted
  `throws`, so is every helper that calls it without catching (computed as a
  fixed point over the file's helpers), and each call is marked `try`. The
  `catch` runs as `do { … } catch let e { … }` (a `catch` with no binding runs
  as `catch _`, so Swift's implicit `error` never shadows your own `error`
  signal; Kotlin names that binding after every identifier the body uses);
  `finally` runs as a `defer`,
  which fires on every exit path in the same order JavaScript runs it.

The one shape with no web-equivalent is an error that **nothing catches** in a
closure that cannot throw — an event handler, an effect, a render expression.
The web reports it and keeps running; natively an uncaught Kotlin exception
terminates the app, so Swift terminates too (`try!` / `fatalError`) and the two
targets agree. Both name the position in a warning, so wrap it in
`try { … } catch (e) { … }`. An `async` handler is the exception: an escaping
error is reported to the device log and the handler stops, which is what the
web does with an unhandled rejection. Not lowered (each named in a warning):
throwing a non-`Error` value, a destructured `catch ({ message })` binding,
and a `finally` block that `return`s or `throw`s (Swift cannot leave a `defer`).
At the TOP level of a component's body, `try` warns and a `throw` is a compile
error: return what the page shows then.

#### Async functions

Since 0.64 an `async` function works on iOS and Android as it does on the web:

```tsx
async function verify(id: string): Promise<boolean> { /* … */ }

const buy = async () => {
  busy.set(true)
  try {
    if (await verify(id())) done.set(true)
  } catch (e) {
    message.set((e as Error).message)
  } finally {
    busy.set(false)
  }
}
```

- `await` waits for your own functions, for a store's actions, for a function in
  a prop and for a stored promise. It gives the value, or throws the error to
  the `catch` around it. Before, the code after `await` ran at once.
- What stands before the first `await` runs at the call: `buy(); id.set('')`
  buys the old `id`. On iOS a few shapes start a moment later, and the build
  names each one (a loop over something that is not a list, a labelled loop, the
  right side of `a ?? (await b())`).
- A condition can choose a promise: `await (known() ?? load())`,
  `return ready() ? ask() : false`, and `ready() && save()` as a statement, a
  press handler or a `.then` callback, also where `save` is not async. A `const`
  cannot hold a promise or `false`, and the build names it: write
  `const asked = ready() ? ask() : undefined`.
- `return load()` in a `try` waits inside of that `try`, as `return await load()`
  does. On the web it leaves the `try` at once: its `catch` does not hear the
  error. The build names such a `return`. Write the `await` for the same on all
  three.
- Two functions that wait at the same time may go on in another order than in a
  browser. Where the order counts, `await` the first before you start the second.
- A route guard answers at once, so a guard that calls an `async` function is a
  compile error. Load the state first, and read it in the guard.
- After `await router.push('/cart')` the address is the new one. On the web the
  data of the page's `loader` is there, too. On iOS and Android the loader runs
  when the page appears, so its data comes later: read it on that page, with
  `useLoaderData()`.
- An error that nothing catches is printed to the device log, and the app goes
  on.
- Give an exported or shared `async` function its type, as in `verify`: where
  neither the type nor the body says what the promise gives, the build asks for
  it.

An async function that gives a value to nobody, such as a press handler, costs
no promise: it stays a plain function that starts its work.

**When the page has left** — what it has started goes on, as on the web: an
`async` handler or `onMount` reaches its last line, and a mutation runs the
callbacks of its `useMutation` options. The state of the page is not written any
more, the callbacks of one `mutate(…)` call do not run, and the `refetch()` of its
query ends with it. iOS keeps a page that another one covers: its state is still
written, and the callbacks of a `mutate(…)` call run only while the page is on top
of its stack. Since 0.64.

**`JSON.parse`** lowers to a typed decode — Swift `JSONDecoder`, Kotlin
kotlinx-serialization, both through the runtime's `PyreonJSON.parse` /
`PyreonJson.parse` — and throws like any other throwing call, so it takes the
same `try` / `catch` lowering above. The web returns `any`, but a native decode
needs the type up front, so it is taken from the position that already names
it: the cast (`JSON.parse(s) as Order[]`), the declaration's annotation
(`const order: Order = JSON.parse(s)`) or the return type of a helper that
returns it. A call none of those types is named in a warning and not lowered;
so is a reviver (second argument). Unknown keys are ignored, as on the web. The
one deliberate difference: the decode is STRICTER than the web — input whose
shape does not match the type (a missing field, a string where a number
belongs) throws natively, where `JSON.parse` would have returned it and failed
later at the first read. A `number` field in the target type is an integer
natively, so a fractional value throws too; the compiler names such fields (see
`useFetch` above).

**JSX**: the 22 canonical primitives, `<For each by>`, `<Show when>`,
`<Suspense fallback>`, `<ErrorBoundary fallback>`, `<KeepAlive when>`,
`<Transition show>`, `<Modal open>`, `<RouterProvider>`/`<RouterView>`/
`<Link>`. `data-testid` flows to `accessibilityIdentifier` / `testTag`
(containers gain the queryability semantic automatically). The
cross-platform a11y vocabulary on `@pyreon/primitives` lowers the same
way on every target — write the neutral prop once:
`accessibilityLabel="…"` → web `aria-label` / SwiftUI
`.accessibilityLabel(…)` (the VoiceOver name) / Compose
`.semantics { contentDescription = … }` (the TalkBack name); and
`accessibilityHidden` → web `aria-hidden="true"` / SwiftUI
`.accessibilityHidden(true)` / Compose `.clearAndSetSemantics { }`
(clears the node + subtree from the a11y tree — `clearAndSetSemantics` is
stable in the targeted Compose 1.7 BOM, vs the experimental
`invisibleToUser()`); and `accessibilityRole` (`"button"` / `"image"` /
`"header"` — the values that map 1:1 to every target's role model) → web
`role="button"`/`"img"`/`"heading"` / SwiftUI
`.accessibilityAddTraits(.isButton / .isImage / .isHeader)` / Compose
`.semantics { role = Role.Button / Role.Image }` (and `heading()` for
headers). Component children must be JSX or value
expressions (auto-wrapped in `Text`).

**Render props, function-as-children and view slots** lower on both
targets. A prop typed as a view (`children: VNodeChild`) or as a function
returning one (`render: (item: Item) => VNodeChild`) — or returning
`unknown` when the body renders its result, the shape `@pyreon/lathe`'s
generated `<Op>Data` components use — becomes the platform's own container
idiom:

| Source | SwiftUI | Compose |
|---|---|---|
| `render: (item: Item) => VNodeChild` | `@ViewBuilder let render: (Item) -> RenderContent` on `struct X<RenderContent: View>` | `render: @Composable (Item) -> Unit` |
| `children: VNodeChild` | `@ViewBuilder let children: () -> ChildrenContent`; `{props.children}` → `children()` | `children: @Composable () -> Unit` |
| `<Data>{(u) => <Text>{u.name}</Text>}</Data>` | `Data(children: { u in Text(…) })` | `Data(children = { u -> Text(…) })` |
| `render={renderRow}` (a JSX function in the file) | `{ a0 in renderRow(a0) }` | `{ a0 -> renderRow(a0) }` |
| `render={props.render}` (forwarded) | passed through | passed through |

A JSX-returning function with annotated parameters — at file or component
scope — is emitted as a view function (`@ViewBuilder func` /
`@Composable fun`), so it can be handed to a render prop by name and
called in view position (`{renderRow(r)}`). Its body may be an
expression or a block: `const` locals, early-return `if`s and a final
view (`return null` renders nothing) lower into the view function the
same way a block-bodied render callback does; a body with a loop or an
assignment is named by a warning. An inline object parameter
type (`(item: { title: string }) => …`) is lifted to a declared struct
(`PickerRenderItem`), shared by every component that declares the same
shape. The call site is decided from the callback's own shape, so a
component declared in ANOTHER file — a generated client — receives it
correctly. A component body's `return () => …` (the web idiom for a live
render-prop call, `return () => props.children(q.data())`) unwraps to its
view on native, where the body re-runs on state change anyway.

Web parity: the same source runs unchanged on the web, where the receiving
component calls the callback itself. One difference is WEB-side and worth
knowing: a component body runs ONCE there, so `return props.children(q.data())`
reads the signal once and never re-renders (measured: stays at its first
value after the signal changes), while the native targets re-run the body
and update. Write `return () => props.children(q.data())` — live on the web,
identical emit on native.

**Optional render props** (`footer?: (n: number) => VNodeChild`,
`header?: VNodeChild`) lower on both targets. Compose takes a nullable
composable lambda defaulted to `null`. SwiftUI stores an optional closure
(`let footer: ((Int) -> FooterContent)?`, invoked `footer?(n)`) and gets one
initializer per combination of provided slots, the omitted ones pinned to
`EmptyView` by a constrained extension — SwiftUI's own idiom for a defaulted
view parameter, and what lets a caller that omits the slot compile (the
generic has nothing else to infer from). A presence test narrows to the
unwrapped closure (`if let footer { footer(n) }`), and forwarding the slot
(`footer={props.footer}`) splits the call on presence. Past three optional
slots in one component (eight initializers) Swift falls back to REQUIRED
and says so.

**Block-bodied render callbacks and accessor returns** lower when the block
is a view-builder shape: `const` declarations, early `if (…) return …`
branches (an optional test narrows the rest: `if let` on Swift, a smart
cast or a bound `val` on Kotlin) and a final `return` (`return null` renders
nothing). `(u) => { if (!u) return <Empty/>; const n = u.name; return <Text>{n}</Text> }`
becomes a closure of `if let u { let n = u.name; Text(…) } else { Empty() }`
/ `if (u == null) { Empty() } else { val n = u.name; Text(…) }`.

Named, never emitted broken: a block body with anything a view builder
cannot take (an assignment, a loop, a reassigned local, an expression
statement, an `if` that falls through), and a render-prop value PMTC cannot
see into (`render={pick()}`). Verification: R2 — `swiftc` and `kotlinc`
against the stubs, plus a real-iOS-SDK typecheck
(`native-render-props.test.ts` with the real runtime linked in, including
the lathe bookshelf data components consumed from another module;
`native-render-props-optional-block.test.ts` for the optional and
block-bodied shapes); no device assertion yet.

**Module scope**: `let`/`const` primitives (non-reactive on native),
type aliases, the recognized factory calls, and **module-scope `signal()` /
`computed()`** — the file's shared state. They lower to one observable
singleton per file (Swift `@Observable final class PyreonModuleState…` with a
`shared` instance, Kotlin `object PyreonModuleState…` with `mutableStateOf`),
the shape store state takes, so every component that reads one re-renders
when it changes; reads and writes in components, handlers, helpers and the
state's own computeds all go through it, and a local of the same name shadows
it. The singleton's name carries the file's suffix, so two files never
collide. A block-bodied module `computed` or a persisted module signal is
named in a warning. Module state is shared only WITHIN the file that declares
it: a module `signal()` or `computed()` imported from another file (named,
aliased, default, through a namespace, or re-exported by a barrel) has no
native lowering and is named in a warning at the import —
declare it in the `.tsx` file whose components share it, or own it in one
component and pass the value and a setter down as props
(`native-imported-module-state.test.ts`).

### Consuming compiler diagnostics

The parser warnings introduced by Round-1 (#1094 — `Icon` / `Image` /
`Link` missing required props) and Round-2 (#1099 — `Press` without
`onPress`, native `Link prefetch={…}`, `Stack/Inline/Layer
align="<typo>"`) flow through the same `result.warnings` channel as
every other parse warning. Read them programmatically from the
compiler:

```ts
import { transform } from '@pyreon/native-compiler'

const { code, warnings } = transform(source, { target: 'swift' })
for (const w of warnings) console.warn(w)
```

The shipped surface today is the `pyreon-native build` CLI, which
prints each warning to stderr with its target and file, and counts them
in the build's last line (`pyreon-native check` reports the same
warnings without writing any files):

```text
$ pyreon-native build --target=ios --source=src --out=generated
pyreon-native build · ios · src → generated

  ! warning · swift · <Text font="Brand">: no bundled font by that name — run the assets/fonts step
     (Font.custom will fall back to the system font on-device).
     ↳ src/FinanceApp.tsx

✓ compiled 1 file → generated · 1 warning · 39 ms
```

There is also `pyreon-native check --lsp` (a stdio LSP server; warnings are currently position-less —
threading spans through the compiler's warn sites is a follow-up). There
is **no Vite-plugin surfacer yet** — that's an explicit Phase 6 DX
follow-up. `@pyreon/native-compiler` publishes to npm with the rest of
the native stack, so `transform()` is importable from a standalone
project as well as the workspace.

`pyreon-native check --typecheck` compiles the Swift emit against the real SDK and links the runtime helpers it
calls (`pyreonAdd`, `pyreonSlice`, `PyreonMap`, …) from `@pyreon/native-runtime-swift`. When that package is not
installed, or the installed copy is older than the compiler and does not declare a helper the emit calls, the check
fails with a message that names the helpers and asks for the matching runtime version, not with swiftc's
`cannot find 'pyreonAdd' in scope`.

## WebView host — embedding web-only-rich viz (flow / editors)

Some libraries are **structurally web-only** — `@pyreon/code` (CodeMirror), `@pyreon/document`
(pdfmake) all wrap a browser-runtime engine and cannot compile to SwiftUI
/ Compose. The multiplatform answer is a **hybrid**: a substantial native
shell (the canonical primitives) with the heavy viz hosted in a
`<WebView>` — `WKWebView` on iOS, Android `WebView`, an `<iframe>` on web.

```tsx
<NativeIOS><WebView html={CHART_HTML} /></NativeIOS>
<NativeAndroid><WebView html={CHART_HTML} /></NativeAndroid>
<Web>{/* render the chart inline — it's already web */}</Web>
```

`<WebView>` takes `html` (inline page — `srcdoc` on web, a document at the app bundle's `file://` URL on iOS / Android) OR
`src` (a LOCAL bundled asset — preferred, policy-safe — or a remote URL).
For App Store / Play Store review, prefer bundled local assets so the viz
is app content, not remote code.

### The two-way data bridge

A hosted chart isn't a static screenshot — it stays live in BOTH
directions, over a **unified JS API** the runtime wires per platform:

**Forward — native → page (`data`).** Pass a signal; the runtime
JSON-encodes it and PUSHES it into the already-loaded page as
`window.__pyreonData`, firing a `pyreondata` event, WITHOUT reloading — so
the chart updates in place (no flicker, zoom/animation preserved). A
`data`-only change never reloads; only an `html`/`src` change does.

```tsx
const metrics = signal<Metric[]>([…])
<WebView html={CHART_HTML} data={metrics()} />
```

```js
// In the hosted page:
function render() { const d = window.__pyreonData || []; /* draw d */ }
window.addEventListener('pyreondata', render); render()
```

**Reverse — page → native (`onMessage`).** The page calls
`window.pyreonPostMessage("payload")`; the string is delivered to the
native `onMessage` callback, so a tap inside the chart drives a native
signal. (iOS `WKScriptMessageHandler`; Android a main-thread-marshalled
`@JavascriptInterface`; web the parent defines `window.pyreonPostMessage`
on the iframe.) The payload is a plain string — JSON-stringify structured
data and parse it in the handler.

```tsx
const selected = signal('')
<WebView html={CHART_HTML} data={metrics()} onMessage={(m) => selected.set(m)} />
<Text>Selected: {selected()}</Text>
```

```js
// In the hosted page — a tapped bar reports back:
bar.addEventListener('click', () => window.pyreonPostMessage(region))
```

**When the bridge exists.** Every host defines `window.pyreonPostMessage`
before the page's first script wherever the platform allows it: iOS always (a
document-start `WKUserScript`), Android when the system WebView supports
androidx.webkit's document-start scripts (`WebViewCompat.addDocumentStartJavaScript`),
and the web for `html` (the `srcdoc` starts with the bridge). Otherwise (a web
`src` page, an Android WebView without that feature, the first page after a
cross-origin redirect) it appears after the page started, and the host
dispatches a `pyreonready` window event when it does. A page that posts while it
starts therefore uses the bridge if it is a function and otherwise waits for
that event; it never needs to poll, and `connectWebHost().emit` does it for you,
keeping what it is given meanwhile:

```js
function whenHosted(cb) {
  if (typeof window.pyreonPostMessage === 'function') cb()
  else window.addEventListener('pyreonready', cb, { once: true })
}
whenHosted(() => window.pyreonPostMessage('ready'))
```

On Android the document-start bridge needs androidx.webkit, which
`pyreon-native wire` adds (with an R8 keep rule) only to an app whose code
uses `<WebView>`; an app without it builds and uses the late bridge plus
`pyreonready`. An app module from create-multiplatform 0.54 or earlier (it does
not read `pyreon-native.dependencies`) keeps building with the late bridge, and
`wire` prints the Gradle lines that bring the document-start one in
(androidx.webkit 1.18 needs compileSdk 33 and minSdk 24).
On the web a `srcdoc` page inherits the app's Content-Security-Policy: under a
`script-src` without `'unsafe-inline'` the bridge arrives on load (announced by
`pyreonready`) instead of at document start.

Together these make a webview-hosted chart a first-class interactive
member of the native app: live native data flows in, user events flow
back out. `packages/native/compiler/src/fixtures/showcase-analytics.tsx`
is the canonical end-to-end proof (native data table + aggregation + an
interactive WebView chart from ONE `.tsx`, compiled and toolchain-checked
for both targets). **Origin scope:** both bridges belong to the page the app loaded.
On the web they are same-origin / `srcdoc` only — a cross-origin remote
`src` can't be reached from the parent frame. On iOS and Android they reach
only the MAIN frame of the origin the host's own load landed on (after its
server redirects): an iframe from another origin gets no `data` and its
messages are dropped, the main frame cannot be moved to another origin
afterwards (by script, form POST or a server redirect; a tapped link opens
in the system browser), Android file access is off, and a bundled `src`
cannot leave the app's asset directory. All of this runs on a simulator and
an emulator in the device CI lanes (`PyreonWebViewScopeUITests`,
`PyreonWebViewOriginScopeTest`), against two loopback origins.

### Sizing and browser chrome

An unsized `<WebView>` is the size of an `<iframe>` with no CSS on every
target: full width, **150 high**. `grow` takes the free main-axis space of its
parent `<Stack>` / `<Inline>` — Compose `Modifier.weight(1f)`, a greedy SwiftUI
frame, `flex: 1 1 150px` on the web — so an embedded web flow can fill the
rest of a screen. The compiler decides it from the emitted tree (Compose's
`weight` only compiles as a direct child of a Column / Row), fills both axes
when the parent is not a stack, and drops `grow` with a named warning inside a
`<Scroll>` in the same component, where there is no free space to fill. A
component rendered into a `<Scroll>` ELSEWHERE cannot be seen at compile time;
on Android its weight then measures to zero, so keep growing views out of
scrolling pages.

The page inside gets the browser chrome it would get in a browser:
`<input type="file">` (iOS's chooser; Android's document picker, or the camera
for `capture`), `alert` / `confirm` / `prompt` as native dialogs, geolocation
and `getUserMedia` after a per-site prompt — and only for permissions the app
DECLARES (Info.plist usage strings, AndroidManifest permissions; the scaffold
lists them commented out) — and `window.open` / `target="_blank"` handed to the
system browser for `http(s)`, `mailto`, `tel` and `sms`. Device-proven by
`examples/native-tasks`' `/webhost` screen on both platforms.

**Downloads.** A download the page starts — `<a download>` (also for a
`blob:` / `data:` URL the page built), a `Content-Disposition: attachment`
response, or a type the engine cannot display — calls
`onDownload({ url, filename, mimeType })` and is then saved for the user: on
iOS through a `WKDownload` and the share sheet (Save to Files, AirDrop, …), on
Android through `DownloadManager` (http(s), with its notification) or, for a
`blob:` URL that only the page can read, by reading the Blob in the page (not
with `fetch`, so a page CSP of `connect-src 'self'` does not block it), and a
`data:` URL decoded by the host, then the system "save as" picker.
`saveDownloads={false}` leaves every download to `onDownload`. Without this both
hosts silently dropped downloads. A download that cannot be saved calls
`onDownloadError({ url, filename, message, reason })` (never `onError`, which
stays the page's load outcome) and is logged either way; on Android that
includes an `http(s)` download that fails after `DownloadManager` queued it.
Downloads are scoped like the bridge: only the MAIN frame on the host's origin,
after a user gesture there (one download per gesture, recorded on iOS by a
script in an isolated content world the page cannot forge, on Android by the
token-holding main-frame shim), one at a time; anything else is refused with a
`[Pyreon] <WebView>` log and no `onDownload`. The `/webhost` screen's
"Download CSV" export (a detached `<a download>` on a `blob:` URL revoked
right after the click, on a page that sends `connect-src 'self'`) is asserted
in the device lanes: `onDownload` receives the page's file name, the share
sheet / save picker opens, and `onDownloadError` stays silent. The `http(s)` →
`DownloadManager` path and the `Content-Disposition` / undisplayable-type
routes are covered by the policy unit tests only. On the web the browser
handles downloads in the iframe and the download props are ignored.

### The `/webview` subpaths — web engines that cross by HOSTING

Two packages wrap a web engine that has no native equivalent and cannot
be reimplemented as a native view: `@pyreon/code` (CodeMirror 6, a DOM editor) and `@pyreon/rich-text`
(TipTap/ProseMirror, a DOM editor) — and `@pyreon/flow`, whose `<Flow>` host
DOES render natively but whose DOM/CSS renderer some apps want unchanged.
Rather than leave them web-only, each ships a **`./webview`
subpath** with a host component, and the package's own native plugin lowers it
to the `<WebView>` documented above, so it is the same JSX on every target:

| Package | host component | native page it loads |
| --- | --- | --- |
| `@pyreon/code/webview` | `<CodeWebView state onChange onError>` | `pyreon-code-host.html` |
| `@pyreon/flow/webview` | `<FlowWebView graph onSelect>` | generated into the app (small, self-contained) |
| `@pyreon/rich-text/webview` | `<RichTextWebView state onChange onError>` | `pyreon-richtext-host.html` |

The two editors' pages are far too large to inline as a string (Kotlin
rejects a constant above 64 KB; CodeMirror alone is about eight times that),
and they depend on the grammars and extensions **your app** chose. So the page
is built, not shipped: `pyreon-native assets` bundles it from the CodeMirror /
TipTap installed in the app (using the `esbuild` or `rolldown` the app already
has — a Vite app has one) and writes it where each runtime resolves
`<WebView src>`. It only builds for a package your source actually imports.

```tsx
import { CodeWebView } from '@pyreon/code/webview'

<CodeWebView
  state={() => ({ value: text(), language: 'typescript' })}
  onChange={(v) => text.set(v)}
  onError={(message) => failure.set(message)}
/>
```

- `language` is whichever `@codemirror/lang-*` packages the app has installed;
  `@pyreon/rich-text` hosts TipTap's StarterKit. Anything custom needs your own
  `html` page.
- **The document crosses as text in both directions.** `onChange` on
  `<RichTextWebView>` receives the TipTap JSON serialized to a string, and
  `state.content` accepts that string (or HTML) back, because a native handler
  cannot hold a JSON object.
- On the web the same component loads the same conventionally named page, so
  `pyreon-native assets --target=web --out=public` serves it.
- Every other export of these packages is a DOM editor API and warns by name
  on native.
- Device-run: `examples/native-tasks` types into both editors on an iOS
  simulator and asserts the keystrokes reach a native signal.

`packages/native/compiler/src/fixtures/showcase-viz.tsx` is the breadth
proof — ONE `.tsx` hosting a flow diagram, a real CodeMirror editor and a
real TipTap WYSIWYG, compiled and toolchain-checked for both targets
(`showcase-viz-native.test.ts`). It predates the plugins and hand-builds its
two editor pages; new code uses the host components above, as
`examples/native-tasks` does.

**This is one codebase on every target, and it ships. It is NOT a
natively-rendered view**, and the difference is worth stating plainly
before you reach for it:

- a WebView costs **process/startup time** a native view tree does not;
- every prop and event crosses a **JSON bridge**, so interaction is not
  at native latency and large payloads are re-serialized per update;
- the hosted content is **opaque to native gestures and to the platform
  accessibility tree** — VoiceOver/TalkBack see a web document, and the
  `AccessibilityProps` vocabulary stops at the WebView boundary;
- the **host page must be bundled** with the app (see the `web/` staging
  step above), so the engine's bytes ship per app rather than being
  provided by the platform.

**Evidence rung — what is actually proven.** The host bridge is proven
end-to-end in **real Chromium** against the **real engine** for each
package (`src/webview.browser.test.tsx`: a real `view.dispatch` in CodeMirror and a real `execCommand` edit in
TipTap each drive `onChange` while a native push does *not* echo back;
flow renders real bezier `<path>`s and a real click reports the node id).
The **native** host is proven at the emit + stub-typecheck rung only —
PMTC lowers `<WebView html/src/data onMessage>` to `PyreonWebView` on
both targets and the emitted code type-checks against the SwiftUI/Compose
stubs. **No device test hosts a WebView on either platform**, so "the
WKWebView/Android WebView actually paints and bridges on a real device"
rides the same nightly device rung as the rest of the native surface —
it is not CI-proven today. Note also that the web-side `<WebView>` is an
`<iframe srcdoc>`: it speaks the identical protocol, which is what makes
the Chromium proof meaningful, but it is not the native host itself.

The `check-native-coverage` gate files these four under a **`webview-host`**
mechanism and verifies the claim rather than asserting it — per package it
requires that `package.json` declares the `./webview` export, that the
module exists, that it exports both the named host-page builder and the
named host component, and that a test covers it. Any one of those going
missing FAILS the gate (a `webview-host` entry claims a shipping crossing
path, so it is a regression, not a tracked gap).

### `partial` — a declared subset that really lowers

Three packages are `web-only` at the TIER level while their own manifests
declare a `multiplatform.nativeFrontend`: a named subset that genuinely
lowers. Filing them as plain gaps understated them, so the gate counts
them apart, and each one's snippet exercises exactly the documented form
and is asserted to emit **zero** warnings on both targets:

| Package | what actually crosses |
| --- | --- |
| `@pyreon/http` | same-file endpoint calls — `createHttp({ baseUrl })` + `api.endpoint('GET /users/:id')` resolve through `useFetch`/`useQuery` to native PyreonFetch/PyreonQuery. A RUNTIME `:param` (a signal read, a prop) lowers through `useQuery` — the native harness is keyed on the value, so it re-fetches when the value changes, and `PyreonURL.encodePathParam` encodes it to match the web byte for byte. `useFetch` lowers to a one-shot task, so a runtime param there still stays web (its warning names `useQuery`); a computed baseUrl stays web on both. SSE / NDJSON through `useStream` + `openEventStream` / `openNdjsonStream` over such an endpoint lower to the native `PyreonStream` runtime (a `responseType: 'stream'` endpoint consumed by `useFetch`/`useQuery` is refused by name — its body is not one JSON value) |
| `@pyreon/validation` | the declaration form — a top-level `zodSchema(z.object({…}))` emits native field validators (the adapters, inline `.parse()` and the async path stay web) |
| `@pyreon/url-state` | `useUrlState(key, 'default')` with a **string** default, bound to the native router's query |

A `partial` entry must ALSO be declared in the package's own manifest —
the gate fails one whose manifest carries no `nativeFrontend`, so the
mechanism cannot become a way to launder a gap into a crossing.

**Why this needed a structural fix, not just three edits.** `transform()`
never resolves imports, so a snippet naming a symbol that does not exist
still "runs" — and because an unknown symbol warns *"has NO native
lowering"*, it produces a warning **indistinguishable from a genuine
gap**. Three registry entries shipped on fictional snippets
(`createHttpClient`, which is really `createHttp`; `object`/`string`/
`number`, which are `@pyreon/validate`'s builders, not validation's;
`useHotkeys`, which is really `useHotkey`), and two of the three were
misclassified as a result. Every snippet's `@pyreon/*` named imports are
now checked against the package's real exports, and a phantom symbol
fails the gate loudly — for every mechanism, `web-first` included, which
is the one where a bogus warning otherwise looks like proof.

## DX surfaces on native (honest scope)

The "one source" promise extends to **WRITING** the source, not just
shipping it. Pyreon ships several developer-experience surfaces;
which of them work on the native targets is a structural question —
some are pre-emit (source-level) and target-agnostic, others depend
on the Pyreon runtime that PMTC erases when emitting Swift/Kotlin.

### Works on native source (✅ — same DX as web)

These analyze your `.tsx` source BEFORE PMTC emits anything, so they
are target-agnostic by construction.

- **Reactivity Lens** (`analyzeReactivity` from `@pyreon/compiler`).
  Returns the same structural reactivity facts (`reactive` /
  `reactive-prop` / `static-text` / `hoisted-static`) and footgun
  findings (`props-destructured`, `signal-write-as-call`, …) on a
  PMTC source file as it does on a web-only source. Verified end-to-
  end against a `<Stack>`/`<Button>`/`<Text>` Counter fixture: the
  Lens correctly flags `const { x } = props` as `footgun` and the
  signal reads inside `{count()}` as `reactive`, identical to the
  output it produces for the same shape in a web component.
- **`@pyreon/lint` rules + `pyreon doctor`**. Every rule runs on the
  source AST; none of them load the runtime. `pyreon/no-window-in-
  ssr`, `pyreon/signal-write-as-call`, `pyreon/props-destructured`,
  `pyreon/no-iterate-children-without-resolve`, the islands audit,
  the SSG audit, the test-environment audit — all surface the same
  findings on a PMTC source file. The `pyreon/no-window-in-ssr`
  rule is actually MORE valuable on native sources (the emit target
  literally has no `window`), but the surface is the same.
- **Static type checking + `audit-types`**. `tsc --noEmit` and the
  typed-but-unimplemented gate care only about TypeScript types, so
  they work identically across targets.
- **MCP tools** (`validate`, `get_api`, `get_pattern`,
  `get_anti_patterns`, `get_changelog`, `audit_test_environment`,
  `audit_islands`). All operate on source / repo metadata, not the
  runtime. An AI agent driving a native source through `validate`
  gets the same anti-pattern catalog as it would for a web file.
- **`pyreon-native check` editor-ready diagnostics.** The fast
  authoring-loop command exposes an in-memory `checkSource(code,
  fileName, opts)` core — no disk read, so it checks an *unsaved*
  editor buffer, the case a linter plugin needs — and attaches a
  `position` (`{ line, column }`) to transform + type-check-error
  findings, parsed from the `file:line:col` the toolchains embed. So
  `check --json` is consumable by an editor linter integration (null-ls,
  a generic-linter extension) or a CI annotation matcher, with precise
  squiggles on the errors that carry a location. **Honest scope:**
  unsupported-subset WARNINGS are still position-less (rendered as a
  `file`-level diagnostic — threading source spans through the ~110
  compiler warn sites is a tracked follow-up).
- **`pyreon-native check --lsp` — a stdio LSP server.** Publishes those
  findings as **live editor diagnostics** on open / change (a
  `textDocument/didOpen` / `didChange` → `publishDiagnostics` loop over
  the in-memory `checkSource` core), so the authoring loop no longer
  needs a manual CLI run — squiggles appear as you type in any
  LSP-speaking editor (VS Code, Neovim, …). The JSON-RPC framing is
  hand-rolled, mirroring `@pyreon/lint --lsp` (no `vscode-languageserver`
  dependency); the pure core (finding→diagnostic mapper + message
  handler) is unit-tested without the transport, and the end-to-end
  server is proven by spawning it and round-tripping a real
  `initialize` + `didOpen`. **Honest v1 scope:** diagnostics only (no
  inlay hints — native has no reactivity-lens surface to project), a
  synchronous re-check on change (debounce is a follow-up — the
  in-memory transform is fast), and no `swiftc -typecheck` on the
  keystroke path (slow / macOS-only). Warnings stay file-level until the
  compiler warn sites carry spans.

### Web-only by structural design (❌ — not coming to native)

These surfaces depend on the Pyreon RUNTIME (signal registry,
effect graph, devtools hook). PMTC erases that runtime when it
emits to SwiftUI `@State` / Compose `mutableStateOf` — there is no
Pyreon-side data structure to introspect on a native target;
SwiftUI's `_GraphInputs` and Compose's `SlotTable` own the reactive
graph end-to-end. This is **structural-infeasibility**, not
engineering effort.

- **LPIH** (Live Program Inlay Hints — fire counts / re-run
  counters at the source line). Requires the dev-mode
  `@pyreon/reactivity` registry (`activateReactiveDevtools` +
  `getFireSummaries`) to be alive in the running app. On native
  builds the entire reactivity package is tree-shaken — the
  `signal(0)` call you wrote is emitted as `@State var count = 0`,
  there is no Pyreon-side wrapper to count fires. **Use on web
  during development; the inlay hints don't reach a running iOS /
  Android build, by design.**
- **Devtools panel** (the Chrome extension under
  `packages/tools/devtools`). Connects to
  `window.__PYREON_DEVTOOLS__` (a hook attached by
  `@pyreon/runtime-dom`'s `installDevTools()`) to walk the
  component tree, highlight nodes, watch signals fire. On a native
  build there is no `window`, no `__PYREON_DEVTOOLS__`, and no
  Pyreon component tree — SwiftUI and Compose own the view
  hierarchy. For native runtime debugging use **Xcode's View
  Hierarchy Debugger** (iOS) and **Android Studio's Layout
  Inspector** (Android); they're the native equivalents of the
  Pyreon devtools panel and they work on the emitted view tree
  directly.
- **Pyreon HMR + `@pyreon/vite-plugin` signal-preserving HMR**.
  Web-only by construction (Vite is a web dev server). iOS uses
  Xcode's incremental compile + Simulator hot-reload; Android uses
  Gradle's incremental build + Compose's `LiveLiterals` /
  `recomposeHighlighter`. These are platform-native HMR equivalents
  — there is no shared Pyreon HMR surface across targets.

### Partial — works for the source-level part, runtime part is on the platform

- **`pyreon-native build` warnings** (the silent-drop diagnostic
  surface from PRs #1235 / #1441). Pre-emit warnings about dropped
  `useLoaderData()` reads, dropped `<Suspense fallback>` props,
  etc. ARE shown — they're emitted at compile time, surfaced via
  `transform()` `result.warnings` and the CLI's per-warning
  `! warning · <target> · <message>` lines on stderr. The actual
  runtime-state debugging is per-target (Xcode + Android Studio
  above).

If you adopt PMTC for a real production app, the practical
workflow is: write + debug source-level concerns on web (Lens,
devtools, HMR, lint) where the iteration loop is fastest; verify +
debug native-runtime concerns on the device with the platform's
own tooling. Same `.tsx`, two debugging surfaces.


## Verifiable today (compile contract)

Native changes automatically select checks in `native-validate.yml` and
`native-device.yml`. The shared path classifier selects the affected example
apps; detection failures run the full set. The `native-device` label forces all
device lanes for other PRs, and nightly and manual device runs also cover every
lane.

- **Web**: `@pyreon/runtime-dom` renders any Pyreon JSX. Full ecosystem available.
- **iOS**: `pyreon-native build --target=ios --source=./src --out=./generated`
  emits Swift. Compiler validation includes syntax checks on Linux and
  `swiftc -typecheck` against the real SwiftUI SDK on macOS. Device CI builds the
  selected example apps with `xcodegen` and `xcodebuild`, then runs their UI
  suites on an available iPhone Simulator resolved from the runner image. The
  workflow also tests the Swift runtime packages and archives a device-SDK build.
  Each executed UI suite retains its `.xcresult` bundle for inspecting failures
  and retries.
- **Android**: `pyreon-native build --target=android --source=./src --out=./generated`
  emits Kotlin. Compiler validation typechecks fixtures with `kotlinc` and
  Compose stubs. Device CI builds the selected example apps with the real
  Android toolchain and runs `gradle connectedCheck` on an emulator. TodoMVC is
  exercised in both debug and minified release configurations; the other app
  suites cover the counter, finance, router and Tasks examples.

### TodoMVC reference walkthrough (locally verified, June 2026)

The `examples/native-todomvc` app (web host at its root, `ios/`, `android/`) forms the **canonical proof** of the single-source contract. The shared TodoApp source (`examples/native-todomvc/src/TodoApp.tsx`) renders on all three targets without modification.

**Web** (a real running app in the browser):

```bash
cd examples/native-todomvc
bun run build      # 88 modules → 35 KB JS bundle, 13 KB gzipped
bun run dev        # http://localhost:5173/
```

Then in a browser: type, hit Enter, toggle, filter All/Active/Completed, click Clear completed. Zero console errors. Web fully working.

**iOS Swift emit**:

```bash
bash examples/native-todomvc/scripts/build-ios.sh
# → examples/native-todomvc/ios/generated/TodoApp.swift
```

The emitted file opens with the import preamble (`import SwiftUI` / `PyreonRuntime` / `PyreonRouter`) and emits idiomatic SwiftUI: `@PyreonAppStorage("pyreon-todomvc:todos")` for persistence, `@State` for local signals, `VStack(spacing: 8)` / `HStack` for layout, `TextField(..., text: $draft)` with `.onSubmit { addTodo() }`, `ForEach` keyed by id, `Button(action:)`. The `data-testid="todo-app"` JSX attribute becomes `.accessibilityIdentifier("todo-app")` so the same string works on the iOS UI test.

Verify it compiles against the real SwiftUI SDK:

```bash
swiftc -typecheck \
  -target arm64-apple-macos14.0 \
  packages/native/runtime-swift/Sources/PyreonRuntime/*.swift \
  packages/native/router-swift/Sources/PyreonRouter/*.swift \
  examples/native-todomvc/ios/generated/TodoApp.swift
# → exit 0 (zero errors)
```

**Android Kotlin emit**:

```bash
bash examples/native-todomvc/scripts/build-android.sh
# → examples/native-todomvc/android/app/src/main/kotlin/com/pyreon/generated/TodoApp.kt
```

The emitted file opens with `package com.pyreon.generated`, the Compose import preamble (`androidx.compose.runtime.*` / `material.*` / `kotlinx.serialization.Serializable` / `com.pyreon.runtime.*`), and emits idiomatic Compose: `var todos by rememberPyreonStorage<List<Todo>>(...)`, `var filter by remember { mutableStateOf(Filter.all) }`, `val visible by remember { derivedStateOf { ... } }`, `Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.testTag("todo-app"))`, `TextField` with `KeyboardOptions(imeAction = ImeAction.Done)` + `KeyboardActions(onDone = { addTodo() })`, `LazyColumn { items(visible, key = { it.id }) { ... } }`, `Button(onClick = ...)`.

Verify against the framework's `validateKotlin` (same Compose stub set the `validate-kotlin.test.ts` gate uses):

```bash
bun -e "
  import('./packages/native/compiler/src/validate.ts').then(async (m) => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync('examples/native-todomvc/android/app/src/main/kotlin/com/pyreon/generated/TodoApp.kt', 'utf8')
    // Strip the package + wildcard imports (the stub set is in default package).
    const stripped = src.split('\n')
      .filter(l => !l.startsWith('package ') && !l.startsWith('import androidx') && !l.startsWith('import kotlinx') && !l.startsWith('import com.pyreon'))
      .join('\n')
    console.log(JSON.stringify(m.validateKotlin(stripped), null, 2))
  })
"
# → { "ok": true }
```

**One source. Three targets. Verified locally** on macOS 14 with Xcode 15 + JDK 21 + Kotlin 2.x.

The runtime packages exist, with one reactive container per data/service hook:

- `@pyreon/native-runtime-swift` — `@PyreonAppStorage` + `PyreonStorage`, `PyreonFetch<T>`, `PyreonForm`, `PyreonPermissions`, `PyreonNetworkStatus` (`@Observable` containers)
- `@pyreon/native-runtime-kotlin` — `rememberPyreonStorage` + the same `PyreonFetch` / `PyreonForm` / `PyreonPermissions` / `PyreonNetworkStatus` / `PyreonClipboard` containers (Compose `MutableState`); PR #1104 closed the last untested service by adding the Kotlin `PyreonClipboard` test suite, bringing every container to parity test coverage
- `@pyreon/native-router-{swift,kotlin}` — `PyreonRouter` (path stack, `matchPath`, `params`, `loaderData`) + `useNavigate` / `useParams` / `useLoaderData` hooks

## Reference

- Compiler source: `packages/native/compiler/src/` — `emit-swift.ts` / `emit-kotlin.ts` per-target emit; `canonical-primitives.ts` shared name maps + token resolution
- Native runtime packages: `packages/native/runtime-swift/`, `packages/native/runtime-kotlin/`
- Web runtime: `packages/core/primitives/src/web/` — all 22 canonical primitives plus `Transition`, `TransitionGroup`, `WebView` and the escape hatches
- Example apps: `examples/native-todomvc/` + `examples/native-router-demo/` — `native-router-demo/ios` ships a full XcodeGen host shell (#1105) so `bash ../scripts/build-ios.sh` produces a buildable Xcode project, not a source-only stub. `examples/native-todomvc/README.md` was also corrected (#1106) so it no longer references a fictional `src/TodoApp.tsx` — the one-source contract (Phase E3) keeps the shared TodoApp source in `examples/native-todomvc/src/`.
- Native validation gates: `.github/workflows/native-validate.yml` (compiler fixtures and real-SDK Swift typechecks) and `.github/workflows/native-device.yml` (example builds and Simulator/emulator tests); selected automatically for relevant PRs, with nightly and manual runs. The `native-device` label forces every device lane.
- `.agents/guides/multiplatform/README.md` — agent-context summary of the layered model

<BenchCallout id="native" />

<ComingFrom id="native" />

<InlineSell id="primitives" />

<CrossSell id="native" />
