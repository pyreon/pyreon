# @pyreon/hooks

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction). Experimental subpaths, which may change in a minor release: `./native-plugin`.

65 signal-based reactive utilities across seven categories for Pyreon apps.

A reactive-primitives library for the patterns Pyreon components reach for every day: controllable state, DOM observers, responsive layout, timing, interaction, and ref composition. Every hook is SSR-safe (browser-API access is guarded), auto-cleans on unmount (registers `onUnmount` for listeners / observers / timers), and signal-native: what a hook gives you is reactive, so it works directly in `effect`, `computed` and JSX. Used as the foundation by every `@pyreon/ui-primitives` component.

## Install

```bash
bun add @pyreon/hooks @pyreon/core @pyreon/reactivity
```

## Quick start

```tsx
// @check
import { effect, signal } from '@pyreon/reactivity'
import {
  useControllableState,
  useClickOutside,
  useEventListener,
  useFocusTrap,
  useScrollLock,
} from '@pyreon/hooks'

function Modal(props: { open?: boolean; defaultOpen?: boolean; onOpenChange?: (v: boolean) => void }) {
  const [open, setOpen] = useControllableState({
    value: () => props.open,
    defaultValue: props.defaultOpen ?? false,
    onChange: props.onOpenChange,
  })

  const panelRef = signal<HTMLElement | null>(null)
  const scroll = useScrollLock()
  useClickOutside(() => panelRef(), () => setOpen(false))
  // Live-gated on the ref (null => inert). `initialFocus` moves focus to the
  // first field on open; `enabled` can arm/disarm without unmounting.
  useFocusTrap(() => panelRef(), { enabled: () => open(), initialFocus: true })
  useEventListener('keydown', (e) => {
    if (e.key === 'Escape') setOpen(false)
  })
  effect(() => (open() ? scroll.lock() : scroll.unlock()))

  return () =>
    open() ? (
      <div ref={panelRef.set} role="dialog">
        …
      </div>
    ) : null
}
```

## The full surface

65 hooks across 7 categories.

### State

| Hook | Signature | Notes |
|---|---|---|
| `useToggle(initial?)` | `() => { value: Signal<boolean>; toggle, setTrue, setFalse }` | Boolean state with helpers |
| `useCounter(initial?, opts?)` | `() => { count: Signal<number>; inc, dec, set, reset }` | Numeric counter, optional `min`/`max` clamp |
| `usePrevious(value)` | `Signal<T> → Signal<T \| undefined>` | Previous value across updates |
| `useLatest(value)` | `Signal<T> → { current: T }` | Always-current ref (escape hatch) |
| `useControllableState(opts)` | See manifest | Canonical controlled/uncontrolled pattern |

### DOM & observers

| Hook | Notes |
|---|---|
| `useEventListener(event, handler, options?)` | Auto-cleanup listener. No `target` in the options → `window`. A `target` (an `EventTarget` or a ref/getter) that is still `null` at setup is resolved again at mount; if it is still `null` nothing is bound and a dev warning fires — it never falls back to `window`. |
| `useClickOutside(ref, handler)` | Click-outside dismissal |
| `useFocus()` | `{ focused, props: { onFocus, onBlur } }` |
| `useHover()` | `{ hovered, props: { onMouseEnter, onMouseLeave } }` |
| `useFocusTrap(ref, options?)` | Focus trap inside `ref()`: Tab/Shift-Tab edge wrap + focusin containment (a programmatic `.focus()` / mouse escape is recaptured). Inert while `ref()` is null. Concurrent traps form a scope STACK — only the most recently activated trap handles events; arm with `{ enabled: () => isOpen() }` so stacking follows open order. `initialFocus: true` focuses `[data-autofocus]`, else the first tabbable ; With focus already inside the container, `true` never moves it; a named target (selector / element / getter) moves it only on the first activation or when the activation ran inside a user event at the focused element (a toggle inside the trapped container), and never when focus is already inside that target — so re-arming while the user types in a field leaves the field alone. Spec-grade focusable query (contenteditable / media / hidden-filtering / tabindex order). Pair with `useFocusReturn` for return-on-close. |
| `useFocusReturn(isOpen, opts?)` | Restore focus to the trigger when `isOpen()` flips false |
| `useInertOthers(ref, options?)` | Native `inert` on everything OUTSIDE `ref()` (each ancestor level's sibling subtrees up to `<body>`). Makes `aria-modal` TRUE, not just declared. Also what is added while the panel is open. Live regions, the panel's own portals and what the `keep` selector names (the popup of a date picker in `<body>`) stay active. Of several panels the last one opened is usable. Exact restore on release (already-inert elements stay inert). Follows a signal-backed `ref()` through mount/unmount. |
| `useElementSize(ref, options?)` | `() => { width, height }` via `ResizeObserver`: the content box, or the whole element with `{ box: 'border-box' }` |
| `useWindowResize({ debounceMs? })` | `() => { width, height }` debounced viewport size |
| `useWindowScroll()` | `{ position: () => { x, y }; scrollTo }` — reactive scroll offset |
| `useScrollLock()` | `{ lock, unlock }` — refcounted `<body>` scroll lock |
| `useIntersection(ref, opts?)` | `IntersectionObserver` wrapper — exposes `{ entry }` |
| `useInfiniteScroll(onLoadMore, opts?)` | Loads more when the end of the scroll container comes near, with `pending` and `hasMore` gates. A failed load is reported once, and the next scroll tries again |

### Responsive

| Hook | Notes |
|---|---|
| `useBreakpoint()` | The name of the current breakpoint, such as `'md'`. Pass your own map to use other names. |
| `useMediaQuery(query)` | Raw CSS media-query escape hatch. `query` may be a getter; a change re-subscribes. |
| `useColorScheme()` | `Signal<'light' \| 'dark'>` from `prefers-color-scheme` |
| `useSizeClass()` | `() => 'compact' \| 'regular'` horizontal size class (`min-width: 600px`); PMTC lowers to iOS `@Environment(\.horizontalSizeClass)` / Android `LocalConfiguration` width |
| `useReducedMotion()` | `Signal<boolean>` from `prefers-reduced-motion` |

### Timing

| Hook | Notes |
|---|---|
| `useDebouncedValue(source, delayMs)` | Debounced `Signal<T>` |
| `useDebouncedCallback(fn, delayMs)` | Debounced function call |
| `useThrottledCallback(fn, delayMs)` | Throttled function call |
| `useInterval(fn, delayMs)` | SSR-safe interval with auto-cleanup |
| `useTimeout(fn, delayMs)` | SSR-safe timeout with auto-cleanup |
| `useTimeAgo(date, opts?)` | Auto-updating "5 minutes ago", in the language of the locale source |
| `useBackgroundTasks()` | `{ runs, lastRun, isScheduled, schedule, schedulePeriodic, cancel }` — named deferred work. Android: WorkManager (survives the app leaving the foreground). iOS: in-process while the screen is shown (no BGTaskScheduler; the compiler warns). Web: idle time / an interval while the page is open (a dev warning says so). Periodic tasks clamp to 15 minutes everywhere |

### Interaction

| Hook | Notes |
|---|---|
| `useBluetooth()` | `{ available, scanning, devices, error, scan, stopScan }` — reactive BLE device discovery; `devices` are first-seen order, deduped by id. `error` holds a permission denial rather than throwing |
| `useSafeArea()` | `() => SafeAreaInsets` — `{ top, right, bottom, left }` CSS-pixel insets to keep content clear of the notch / Dynamic Island / home indicator / gesture bar |
| `useScreenOrientation()` | `{ type, angle }` — `type: () => 'portrait' \| 'landscape'`, `angle: () => number` (0/90/180/270). Read-only: orientation *locking* is deliberately out of scope — it doesn't cross the three targets cleanly |
| `useDeviceMotion()` | `{ supported, active, start, stop, acceleration, rotationRate }` — accelerometer + gyroscope; `start()` resolves whether it actually started (iOS Safari gates motion behind a user-gesture permission prompt, and a denial is an ordinary `false`) |
| `useSpeech()` | `{ supported, speaking, speak, stop }` — text-to-speech; web `speechSynthesis`, iOS `AVSpeechSynthesizer`, Android `TextToSpeech` via PMTC |
| `useDeviceInfo()` | `{ platform, model, osVersion, isTouch, screen }` — `platform` is known at COMPILE time on native; `model`/`osVersion` are empty strings on web |
| `useCamera()` | `{ capture, supported }` — opens the system camera UI; `capture()` resolves a photo URI or `null` if cancelled, and never rejects |
| `useAudioRecorder()` | `{ supported, recording, start, stop, error }` — `start()` resolves whether recording actually began (a denied mic permission is an ordinary `false`); `stop()` resolves a URL for the captured audio (an object URL on web, a file URL on iOS/Android) |
| `useWakeLock()` | `{ active, supported, request, release }` — keep the screen awake for a video/navigation/step-by-step view; `request()` resolves whether the lock was actually acquired |
| `useClipboard(opts?)` | `{ copy, copied, text }` — `copy` resolves `true`/`false`; `copied` auto-resets after `opts.timeoutMs` (2s) |
| `useHaptics()` | `{ impact, notification, selection }` — fire-and-forget device haptics; web `navigator.vibrate`, iOS/Android via PMTC (`@pyreon/native-*`). Coarser on web/Android than iOS |
| `useShare()` | `{ text, url, textUrl, canShare }` — open the platform share sheet; web Web Share API, iOS `UIActivityViewController` / Android `Intent.ACTION_SEND` via PMTC. Android shares URLs as text |
| `useLinking()` | `{ openUrl }` — open an external URL in the platform browser (http(s)/mailto/tel/sms/relative; another app's scheme per call: `openUrl('myapp://orders/42', { schemes: ['myapp'] })`; `javascript:`/`data:`/`file:`/`content:`/`intent:` are always refused); web `window.open`, iOS `UIApplication.open` / Android `Intent.ACTION_VIEW` via PMTC |
| `useNotifications()` | `{ notify, requestPermission }` — post a LOCAL notification; web Notification API, iOS `UNUserNotificationCenter` / Android `NotificationManager` + channel via PMTC. Distinct from remote push (`usePush`) |
| `useBiometrics()` | `{ authenticate, supported }` — biometric gate; `authenticate(reason)` returns `Promise<boolean>` (the first async-result hook). iOS Face ID / Touch ID (`LAContext`), Android BiometricPrompt via PMTC; web feature-detects `PublicKeyCredential` and resolves `false` (a real WebAuthn assertion needs a server challenge) |
| `useImagePicker()` | `{ pick, supported }` — pick an image from the photo library; `pick()` returns `Promise<string \| null>` (a URI, or `null` when cancelled). iOS `PHPickerViewController`, Android Photo Picker (`PickVisualMedia`) via PMTC; web uses a hidden file input. Needs NO photo-library permission on either platform (both system pickers run out of process) |
| `useFilePicker()` | `{ pick, supported }` — pick a document/file (any type) from the device; `pick()` returns `Promise<string \| null>` (a URI, or `null` when cancelled). iOS `UIDocumentPickerViewController`, Android SAF `OpenDocument` via PMTC; web uses a hidden file input. The document sibling of `useImagePicker`. Needs NO storage permission (both system pickers run out of process) |
| `useDialog(opts?)` | Native `<dialog>` wrapper — `open` signal + `show`/`showModal`/`close`/`toggle`/`ref` |
| `useKeyboard(key, handler, { ignoreInputs? })` | Single-key listener; `ignoreInputs: true` skips keys typed into editable fields |
| `useOnline()` | `Signal<boolean>` from `navigator.onLine` |
| `useAppState()` | `() => 'active' \| 'inactive' \| 'background'` — app lifecycle phase; mirrors SwiftUI `ScenePhase` / Android `ProcessLifecycleOwner` so one shared source reads the same value on web + iOS + Android. Reports `'active'` during SSR |
| `useCrashReporter()` | `{ lastCrash, hadCrash, recordError, breadcrumb, clear, start }` — captures crashes (`window.onerror` + `unhandledrejection`), persists to `localStorage`, and rehydrates the previous session's report on `start()`. The vendor transport is app-wired via `setCrashTransport`. Reports are a `CrashReport` JSON object, the same shape on every platform; native ones carry the build identity (`build`, plus R8 `mappingId` on Android, `image` UUID/load address + `addresses` on iOS) that `pyreon-native symbolicate` uses to make a release stack readable |
| `useDocumentVisibility()` | `() => 'visible' \| 'hidden'` from the Page Visibility API |
| `useIdle({ timeoutMs?, events?, initialState? })` | `Signal<boolean>` — true after `timeoutMs` of no activity |

### Data

| Hook | Notes |
|---|---|
| `useFetch<T>(url)` | Thin reactive JSON fetch — `{ data, error, pending, refetch }`. Aborts in-flight requests on refetch/unmount. The web half of the multiplatform `useFetch` contract (PMTC compiles the same call to native `PyreonFetch` containers on iOS/Android). No cache/dedup/retries — use `@pyreon/query` for those |
| `useAuth<User>()` | `{ status, user, error, isAuthenticated, pending, beginSignIn, signInSucceeded, signInFailed, signOut }` — reactive auth-state container; `status()` is `'signedOut' \| 'signingIn' \| 'signedIn' \| 'error'`. Signing out does NOT clear a persisted token — pair with `useSecureStorage().remove` |
| `useDatabase()` | `{ insert, get, all, delete, find, count }` — namespaced local document store (collection + `id`) in `localStorage`, empty on the server. `insert` answers `true` when the record is saved, `false` when the storage is full or blocked; `delete` answers `true` when the record was there and is gone for good. The same on iOS and Android, where `PyreonDatabase` keeps a file |
| `useGeolocation(options?)` | `{ latitude, longitude, accuracy, error, isTracking, start, stop }` — reactive GPS position container, `latitude()`, `longitude()` and `accuracy()` are `null` before the first fix. The options work on web, iOS and Android; one that is left out keeps the behaviour of the platform |
| `useMap(options?)` | `{ camera, markers, selectedMarkerId, selectedMarker, setCamera, moveTo, setMarkers, addMarker, removeMarker, selectMarker }` — reactive map-view state (camera + markers + selection); mirrors the native `PyreonMapState` |
| `useWebSocket(url, options?)` | `{ lastMessage, messages, isConnected, error, connect, send, close }` — reactive socket state; `autoConnect` defaults `true` to match what both native emitters synthesize |
| `useSecureStorage(options?)` | `{ write, read, remove, contains }` — app-wide secret store (write is KEY-first); web keeps an in-memory `Map` (never persisted), iOS Keychain / Android Keystore via PMTC. `serverSecureStorage` is the SSR-safe per-request alternative. Secrets stay on the device: iOS stores them `AfterFirstUnlockThisDeviceOnly` by default (0.55 and earlier used `AfterFirstUnlock`, which an encrypted backup moved; such items are re-protected on their next read or write). `{ accessibility: 'afterFirstUnlock' \| 'afterFirstUnlockThisDeviceOnly' \| 'whenUnlocked' \| 'whenUnlockedThisDeviceOnly' \| 'whenPasscodeSetThisDeviceOnly' }` picks the class (a string literal); Android always keeps secrets on the device, the web ignores the option |
| `usePush()` | `{ token, lastNotification, notifications, isAuthorized, error, isRegistered, tokenReceived, notificationReceived, authorize, fail, start, stop }` — push-notification state; mirrors the native `PyreonPushNotifications`. `start(register)` is idempotent, and the registration ends with the component |
| `usePayments()` | `{ products, ownedProductIds, purchasing, error, owns, productsStarted, productsLoaded, productsFailed, purchaseStarted, purchaseSucceeded, purchaseFailed, restoreStarted, restored, restoreFailed, entitled, connect, purchase, restore, connectStore }` — in-app-purchase state; mirrors the native `PyreonPayments`. `purchase`/`restore` are no-ops until `connect(register)` wires the app's store actions. `connectStore(productIds)` wires the platform store instead: StoreKit 2 on iOS (products, purchase, restore, transaction updates); on Android (no Play Billing edge yet) and the web it sets `error` saying so. Every result names its operation: the app's `purchase(p)` / `restore(r)` actions report with `purchaseSucceeded(p)` / `purchaseFailed(p, e)` / `restored(r, ids)` / `restoreFailed(r, e)` (a catalog load with `productsStarted()` / `productsLoaded(l, …)` / `productsFailed(l, e)`), and a result of a superseded operation is dropped, so a late result never ends a newer purchase or wipes its error |

### Composition

| Hook | Notes |
|---|---|
| `useMergedRef(...refs)` | Combine multiple refs into one callback ref |
| `useUpdateEffect(source, callback)` | Runs `callback(value, previous)` when `source` changes, not at the start |
| `useIsomorphicLayoutEffect(fn)` | Another name for `onMount`: runs once, in the browser |

## `useControllableState` — the canonical pattern

Every `@pyreon/ui-primitives` component uses this. Reimplementing the `isControlled + signal + getter` shape by hand was the #1 anti-pattern across primitives before the helper landed.

```tsx
function MyToggle(props: {
  checked?: boolean
  defaultChecked?: boolean
  onChange?: (v: boolean) => void
}) {
  const [checked, setChecked] = useControllableState({
    value: () => props.checked, // controlled — a FUNCTION so the signal read tracks
    defaultValue: props.defaultChecked ?? false, // uncontrolled initial — a plain value
    onChange: props.onChange,
  })
  return (
    <button onClick={() => setChecked(!checked())}>{checked() ? 'on' : 'off'}</button>
  )
}
```

Pass `value` as a function (`() => props.checked`) so the controlled read tracks reactively. `defaultValue` is a plain value — the uncontrolled initial, captured once.

## Sign-out

`resetScope('user')` (from `@pyreon/reactivity`) clears the collections of `useDatabase()` (`useDatabase({ perUser: false })` keeps them), the secrets of `useSecureStorage()`, picked files, and a crash report that waits to be sent. A `useDatabase()` or `useSecureStorage()` of a component writes nothing any more after its user signed out (`write` returns `false`).

## Gotchas

- **Hooks give functions that you call**: `size().width`, `online()`, `geo.latitude()`. You can take them out by destructuring.
- **Every hook is SSR-safe**. Do NOT wrap hook calls in `if (typeof window !== 'undefined')` — the hook does it for you, and your wrapper would skip SSR-rendered shell registration.
- **Never reach for `addEventListener` / `removeEventListener` directly in primitives** — use `useEventListener`. Same for observers (`useIntersection` / `useElementSize`) and timers (`useInterval` / `useTimeout`). The cleanup is the hook's job.
- **`useBreakpoint` gives a name**, `useMediaQuery` answers one query, such as `(prefers-contrast: more)`.
- **`useFocusTrap(getEl, options?)` gates on the ref OR an `enabled` flag** — the getter is read live on every Tab, so the trap is inert while `getEl()` returns `null`; render the trapped element conditionally (a `<Show>` / reactive accessor) and it turns on/off with it. For an element you keep mounted, pass `{ enabled: () => isOpen() }` (or the positional shorthand `useFocusTrap(getEl, () => isOpen())`) to disarm the listener without unmounting. By default the trap does NOT move focus — pass `{ initialFocus: true }` (or a selector / element / getter) to focus the first field on activation. Focus is placed one microtask after activation, so content the same write reveals (`hidden={!open()}`, a `<Show>`) can take it. For return-on-close focus, add `useFocusReturn(() => isOpen())`.
- **`useInfiniteScroll` sentinel must live inside the scrollable container** — `overflow: hidden` with no scroll means `IntersectionObserver` never fires.
- **`useDialog`** — the `<dialog>` must be present in the initial render (not gated behind `<Show>`) so the ref callback fires before `dialog.open()`.
- **`useDebouncedValue`** — the debounced signal still holds the OLD value during the debounce window. Effects downstream of it are correct; imperative reads in the same tick are stale.
- **`useWindowResize` signature changed from the vitus-labs original**: returns a `() => WindowSize` getter rather than a destructurable object, and debounces rather than throttles.

## Documentation

Full docs: [pyreon.dev/docs/hooks](https://pyreon.dev/docs/hooks) (or `docs/src/content/docs/hooks.md` in this repo).

## Native (iOS / Android)

The platform-service hooks (`useShare`, `useOnline`, `useGeolocation`, `useBackgroundTasks`, …) and `useFetch` lower to SwiftUI and Compose through this package's plugin (`src/native-plugin.ts` and `src/native-plugin/`, declared in `package.json` as `pyreon.native.plugin` and discovered by `pyreon-native`). It is the only copy: `@pyreon/native-compiler` carries no hooks table and no built-in plugin, so a bare `transform()` lowers none of them. The Swift/Kotlin runtime containers they hold ship under `native/`.

## License

MIT

### Native compiler plugin

The native CLI discovers the package's tooling entry from `pyreon.native.plugin`. Direct compiler callers install it explicitly:

```ts
import { createCompiler } from '@pyreon/native-compiler'
import hooksPlugin from '@pyreon/hooks/native-plugin'

const compiler = createCompiler({ plugins: [hooksPlugin] })
```

The compiler peer is optional. The runtime entry does not load compiler tooling.
