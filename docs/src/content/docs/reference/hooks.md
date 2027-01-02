---
title: "@pyreon/hooks — API Reference"
description: "65 signal-based hooks: state (useToggle/useCounter/usePrevious/useLatest/useControllableState), DOM (useEventListener/useClickOutside/useFocus/useHover/useFocus"
---

> **Generated** from `hooks`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [hooks](/docs/hooks).

Signal-based hooks for Pyreon — 65 reactive primitives covering state, DOM, responsive, timing, interaction, data, and composition. Every hook is SSR-safe (browser API access guarded), self-cleaning (registers `onUnmount` for listeners/observers/timers), and signal-native: a value that can change is a signal, an accessor or a property that reads one, so consumers compose with `effect`/`computed` without re-bridging. `useControllableState` is the canonical controlled/uncontrolled pattern used by every `@pyreon/ui-primitives` component — never reimplement the `isControlled + signal + getter` shape by hand.

## Multiplatform

**Tier:** Service backend — the API is shared; the native runtimes host it

the L2 service-hook layer: every hook in PMTC's NATIVE_LOWERED_HOOKS has a web implementation and Swift/Kotlin runtime ports; the remaining hooks are web conveniences

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- Native compiler tooling: hooksPlugin from @pyreon/hooks/native-plugin owns hook recognition and Swift/Kotlin lowering; the native CLI discovers it through pyreon.native.plugin, and direct compiler callers install it explicitly
- Web-only on native BY DESIGN (each is a named compile warning that drops the hook, never a silent approximation): `useControllableState` — a props-accessor primitive; a native component takes values, so write the controlled/uncontrolled pair as an explicit prop plus local state. `useBreakpoint` and a width/orientation `useMediaQuery` — a CSS-pixel width is a property of the web viewport, while a native window width is per-window (split view, Stage Manager, foldables) and needs a geometry reader the hook cannot inject; use `useSizeClass()` for the compact/regular split. Only the literal `prefers-color-scheme` queries of `useMediaQuery` lower (a boolean read of the system appearance), and `useReducedMotion()` covers motion.
- 65 signal-based hooks across 7 categories
- State: useToggle, useCounter, usePrevious, useLatest, useControllableState
- DOM: useEventListener, useClickOutside, useFocus, useHover, useFocusTrap, useFocusReturn, useInertOthers, useElementSize, useWindowResize, useWindowScroll, useScrollLock, useIntersection, useInfiniteScroll
- Responsive: useBreakpoint, useMediaQuery, useColorScheme, useSizeClass, useReducedMotion
- Timing: useDebouncedValue, useDebouncedCallback, useThrottledCallback, useInterval, useTimeout, useTimeAgo
- Interaction: useClipboard, useHaptics, useShare, useLinking, useNotifications, useBiometrics, useDialog, useKeyboard, useOnline, useDocumentVisibility, useIdle
- Data: useFetch — thin reactive JSON fetch (&#123; data, error, pending, refetch &#125;); the web half of the multiplatform useFetch contract
- Composition: useMergedRef, useUpdateEffect, useIsomorphicLayoutEffect
- Every hook is SSR-safe and auto-cleans on unmount
- Signal-native return shapes — compose with `effect` / `computed` without re-bridging

## Complete example

A full, end-to-end usage of the package:

```tsx
import {
  // State
  useToggle, useCounter, usePrevious, useLatest, useControllableState,
  // DOM
  useEventListener, useClickOutside, useFocus, useHover, useFocusTrap,
  useElementSize, useWindowResize, useWindowScroll, useScrollLock, useIntersection, useInfiniteScroll,
  // Responsive
  useBreakpoint, useMediaQuery, useColorScheme, useSizeClass, useReducedMotion,
  // Timing
  useDebouncedValue, useDebouncedCallback, useThrottledCallback, useInterval, useTimeout, useTimeAgo,
  // Interaction
  useClipboard, useHaptics, useShare, useLinking, useNotifications, useBiometrics, useDialog, useKeyboard, useOnline, useDocumentVisibility, useIdle,
  // Composition
  useMergedRef, useUpdateEffect, useIsomorphicLayoutEffect,
} from '@pyreon/hooks'

// 1. useControllableState — canonical controlled / uncontrolled pattern.
//    Every @pyreon/ui-primitives component uses it. Never reimplement
//    the `isControlled + signal + getter` shape by hand.
function MyToggle(props: { checked?: boolean; defaultChecked?: boolean; onChange?: (v: boolean) => void }) {
  const [checked, setChecked] = useControllableState({
    value: () => props.checked,            // controlled — a FUNCTION so the signal read tracks
    defaultValue: props.defaultChecked ?? false,  // uncontrolled initial — a plain value (read once)
    onChange: props.onChange,
  })
  return <button onClick={() => setChecked(!checked())}>{checked() ? 'on' : 'off'}</button>
}

// 2. DOM listeners — auto-cleanup on unmount. Signature is (event, handler,
//    options?, target?); target defaults to window (resolved once at setup).
useEventListener('resize', () => layoutSig.set(measure()))
useClickOutside(() => panelEl, () => setOpen(false))

// 3. Element observers.
const size = useElementSize(() => boxEl)   // Signal<{ width, height }>
const visible = useIntersection(() => targetEl, { threshold: 0.5 })  // Signal<entry | null>
useInfiniteScroll(() => loadMore(), { threshold: 200, hasMore: () => more() })

// 4. Focus management for modals / drawers.
useFocusTrap(() => modalEl)                // traps Tab inside the element while it's present (null = inert)
const scroll = useScrollLock()             // scroll.lock() / scroll.unlock() — one hold on the page lock shared with @pyreon/core lockScroll

// 5. Responsive — a breakpoint name, or the answer to one media query.
const bp = useBreakpoint()                 // () => string — active breakpoint name ('xs'|'sm'|'md'|'lg'|'xl')
const isMobile = useMediaQuery('(max-width: 640px)')
const colorScheme = useColorScheme()       // Signal<'light' | 'dark'> from prefers-color-scheme
const sizeClass = useSizeClass()           // () => 'compact' | 'regular' — SwiftUI/Compose size-class analog (min-width: 600px)
const motion = useReducedMotion()          // Signal<boolean> from prefers-reduced-motion

// 6. Timing — debounced/throttled signals + callbacks.
const search = signal('')
const debounced = useDebouncedValue(search, 300)   // Signal<string> — only updates after 300ms idle
const onSearch = useDebouncedCallback((q: string) => fetchResults(q), 300)
useInterval(() => poll(), 1000)            // SSR-safe, auto-cleans
const sent = useTimeAgo(message.sentAt)    // Signal<string> "5 minutes ago", auto-updates

// 7. Clipboard / dialog / online status — wraps the browser quirks.
const { copy, copied } = useClipboard()    // `copied` auto-resets after 2s
copy('hello')
const dialog = useDialog()                 // native <dialog>: open signal + show/showModal/close/toggle
const online = useOnline()                 // Signal<boolean>
const haptics = useHaptics()               // fire-and-forget: haptics.impact('light') / .notification('success') / .selection()
const share = useShare()                   // platform share sheet: share.text('..') / share.url('..') / share.textUrl('..', '..')
const linking = useLinking()               // open external URL: linking.openUrl('https://pyreon.dev')
const notifs = useNotifications()           // local notification: notifs.notify('Title', 'Body') / notifs.requestPermission()

// 8. Composition primitives.
const merged = useMergedRef(localRef, props.ref)   // forward ref + capture local
useUpdateEffect(() => value(), (v) => save(v))     // watch-style (source, cb); skips first run
useIsomorphicLayoutEffect(measure)                 // another name for onMount

// 9. More state + lifecycle.
const { count, inc, dec, reset } = useCounter(0, { min: 0, max: 10 })  // numeric counter, clamped
const { position } = useWindowScroll()     // Signal<{ x, y }> scroll offset + scrollTo()
const visibility = useDocumentVisibility()  // Signal<'visible' | 'hidden'> — pause work when hidden
const idle = useIdle({ timeoutMs: 30_000 })               // Signal<boolean> — true after 30s of no activity
```

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`useSecureStorage`](#usesecurestorage-hook) | hook | The imperative secret store for auth tokens / API keys / PII — the cross-platform boundary secrets must go through… |
| [`useControllableState`](#usecontrollablestate-hook) | hook | Canonical controlled/uncontrolled state pattern. |
| [`useEventListener`](#useeventlistener-hook) | hook | Register a DOM event listener with automatic cleanup on unmount. |
| [`useClickOutside`](#useclickoutside-hook) | hook | Fire a callback when the user clicks outside the referenced element. |
| [`useElementSize`](#useelementsize-hook) | hook | Reactive element size via `ResizeObserver`. |
| [`useFocusTrap`](#usefocustrap-hook) | hook | Trap focus inside the element returned by `getEl()` — Tab/Shift+Tab edge wrapping PLUS focusin containment (a… |
| [`useInertOthers`](#useinertothers-hook) | hook | Apply the native `inert` attribute to everything OUTSIDE the element returned by `getEl()` — each ancestor level's… |
| [`useFocusReturn`](#usefocusreturn-hook) | hook | The companion to useFocusTrap: captures the focused element (the trigger) when `isOpen()` flips true and restores focus… |
| [`useBreakpoint`](#usebreakpoint-hook) | hook | Returns a reactive accessor for the currently active breakpoint NAME (`() => string` — e.g. |
| [`useDebouncedValue`](#usedebouncedvalue-hook) | hook | Returns a debounced signal that only updates after `delayMs` of source-signal idle. |
| [`useFetch`](#usefetch-hook) | hook | Thin reactive JSON fetch matching the multiplatform `useFetch<T>(url)` contract — the SAME call in a shared `.tsx`… |
| [`useClipboard`](#useclipboard-hook) | hook | `navigator.clipboard.writeText` wrapped with a reactive `copied` flag that auto-resets after `options.timeoutMs` ms… |
| [`useDialog`](#usedialog-hook) | hook | Native `<dialog>` element wrapper. |
| [`useTimeAgo`](#usetimeago-hook) | hook | Reactive "5 minutes ago" / "in 2 hours" relative-time string. |
| [`useInfiniteScroll`](#useinfinitescroll-hook) | hook | `IntersectionObserver`-based infinite loading. |
| [`useMergedRef`](#usemergedref-hook) | hook | Combine multiple refs into a single callback ref — used when forwarding `props.ref` while also keeping a local ref to… |
| [`useUpdateEffect`](#useupdateeffect-hook) | hook | Watch-style effect that skips the initial run — tracks `source` and fires `callback(newVal, oldVal)` only when… |
| [`useIsomorphicLayoutEffect`](#useisomorphiclayouteffect-hook) | hook | Another name for `onMount`: runs once, in the browser, and not on the server. |
| [`useCounter`](#usecounter-hook) | hook | Reactive numeric counter — the numeric companion to useToggle. |
| [`useWindowScroll`](#usewindowscroll-hook) | hook | Track the window scroll offset reactively via a passive `scroll` listener (auto-removed on unmount), plus an SSR-safe… |
| [`useDocumentVisibility`](#usedocumentvisibility-hook) | hook | Track the Page Visibility state (`document.visibilityState`) reactively — `"hidden"` when the tab is… |
| [`useIdle`](#useidle-hook) | hook | Reactive user-idle detection — `true` once no activity event (pointer / key / scroll / wheel by default) has fired for… |
| [`useToggle`](#usetoggle-hook) | hook | Boolean signal with named controls. |
| [`useHover`](#usehover-hook) | hook | Track hover state. |
| [`useFocus`](#usefocus-hook) | hook | Track focus state. |
| [`useMediaQuery`](#usemediaquery-hook) | hook | Reactive `matchMedia`. |
| [`useColorScheme`](#usecolorscheme-hook) | hook | Reactive OS color-scheme accessor — `computed` over `(prefers-color-scheme: dark)` (wraps `useMediaQuery`). |
| [`useSizeClass`](#usesizeclass-hook) | hook | Reactive size-class accessor — `computed` over `(min-width: 600px)` (wraps `useMediaQuery`), mapping wide → `'regular'`,… |
| [`useReducedMotion`](#usereducedmotion-hook) | hook | Reactive accessor for `(prefers-reduced-motion: reduce)` (a thin `useMediaQuery` wrapper). |
| [`useOnline`](#useonline-hook) | hook | Reactive network status accessor — seeded from `navigator.onLine` (`true` on the server), updated by `online`/`offline`… |
| [`useDeviceInfo`](#usedeviceinfo-hook) | hook | Describe the device — platform branching, real screen geometry, device context for analytics. |
| [`useSafeArea`](#usesafearea-hook) | hook | The safe-area insets of the current display — notch / Dynamic Island, home indicator, gesture bar, rounded corners. |
| [`useSpeech`](#usespeech-hook) | hook | Speak text aloud — `speechSynthesis` on the web, `AVSpeechSynthesizer` on iOS, `TextToSpeech` on Android. |
| [`useDeviceMotion`](#usedevicemotion-hook) | hook | Device motion — shake gestures, tilt controls. |
| [`useScreenOrientation`](#usescreenorientation-hook) | hook | Which way the display is oriented. |
| [`useCamera`](#usecamera-hook) | hook | Take a photo with the device camera, through the SYSTEM capture UI on every target — `<input capture>` on the web,… |
| [`useAudioRecorder`](#useaudiorecorder-hook) | hook | Record from the microphone — voice notes, voice messages, dictation. |
| [`useWakeLock`](#usewakelock-hook) | hook | Keep the screen awake — video, navigation, recipe steps. |
| [`useBluetooth`](#usebluetooth-hook) | hook | Bluetooth DISCOVERY only, on all three targets — Web Bluetooth, CoreBluetooth, and the Android adapter. |
| [`useIntersection`](#useintersection-hook) | hook | IntersectionObserver as a signal. |
| [`usePrevious`](#useprevious-hook) | hook | Track the previous value of a reactive read. |
| [`useWindowResize`](#usewindowresize-hook) | hook | Reactive window size accessor (default debounce 200ms). |
| [`useInterval`](#useinterval-hook) | hook | Declarative `setInterval`. |
| [`useTimeout`](#usetimeout-hook) | hook | Declarative `setTimeout` that STARTS immediately at setup (fires once after `delay`ms unless `delay` is `null`). |
| [`useDebouncedCallback`](#usedebouncedcallback-hook) | hook | Returns a debounced wrapper that resets a timer on each call and invokes `callback` after `delay`ms of quiet, plus… |
| [`useThrottledCallback`](#usethrottledcallback-hook) | hook | Returns a throttled wrapper (rate-limited to once per `delay`ms; leading + trailing edge, latest-args) with a… |
| [`useLatest`](#uselatest-hook) | hook | Wraps `value` in a mutable `{ current }` ref object. |
| [`useKeyboard`](#usekeyboard-hook) | hook | Registers a `keydown` (or `keyup`) listener on `options.target` (default `document`) that fires `handler` only when… |
| [`useScrollLock`](#usescrolllock-hook) | hook | Lock/unlock body scroll (sets `document.body.style.overflow = "hidden"`). |
| [`useHaptics`](#usehaptics-hook) | hook | Imperative haptic feedback. |
| [`useShare`](#useshare-hook) | hook | Imperative Web Share API wrapper (lowers to native `PyreonShare` under PMTC). |
| [`useLinking`](#uselinking-hook) | hook | Imperative external-link opener. |
| [`useNotifications`](#usenotifications-hook) | hook | Imperative LOCAL notifications (Web Notifications API; lowers to native `PyreonNotifications` under PMTC). |
| [`useFilePicker`](#usefilepicker-hook) | hook | Pick a document/file from the device — UIDocumentPickerViewController (iOS), the Storage Access Framework `OpenDocument`… |
| [`useImagePicker`](#useimagepicker-hook) | hook | Pick an image from the device's photo library — PHPickerViewController (iOS), the Android Photo Picker… |
| [`fileFromUri`](#filefromuri-function) | function | Turn the URI a picker or the camera resolved into a file a request can send. |
| [`useBiometrics`](#usebiometrics-hook) | hook | A biometric authentication gate — Face ID / Touch ID (iOS `LAContext`), BiometricPrompt (Android), feature-detected on… |
| [`useGeolocation`](#usegeolocation-hook) | hook | Reactive device position, shared across web / iOS / Android — the web half of the hook PMTC has always lowered natively… |
| [`useMap`](#usemap-hook) | hook | Map STATE — camera, markers, selection — shared across web / iOS / Android, mirroring the native `PyreonMapState`… |
| [`MapView`](#mapview-component) | component | The renderer for a `useMap()` state: the camera and the markers, with the selection bound both ways. |
| [`useWebSocket`](#usewebsocket-hook) | hook | A live TEXT socket, shared across web / iOS / Android, mirroring the native `PyreonWebSocket` container field-for-field… |
| [`useAuth`](#useauth-hook) | hook | The device-proven auth-STATE container, shared across web / iOS / Android — mirrors the native `PyreonAuth<User>`… |
| [`usePush`](#usepush-hook) | hook | Push-notification STATE + INJECTED REGISTRATION, shared across web / iOS / Android, mirroring the native… |
| [`usePayments`](#usepayments-hook) | hook | In-app-purchase STATE + INJECTED STORE ACTIONS, shared across web / iOS / Android, mirroring the native `PyreonPayments`… |
| [`useBackgroundTasks`](#usebackgroundtasks-hook) | hook | Named deferred work from one shared source, run by each platform's own mechanism. |
| [`useDatabase`](#usedatabase-hook) | hook | A tiny, SYNCHRONOUS document store, shared across web / iOS / Android, mirroring the native `PyreonDatabase` container… |
| [`useCrashReporter`](#usecrashreporter-hook) | hook | The web half of the cross-platform crash-reporter container (`PyreonCrashReporter` natively). |
| [`useAppState`](#useappstate-hook) | hook | Reactive app lifecycle phase — returns an ACCESSOR (call it in a reactive scope: `state()`), mirroring the native… |
| [`setCrashTransport`](#setcrashtransport-function) | function | Register (or clear, with `undefined`) the function that actually uploads a crash report string — the app-wired vendor… |

## API

### `useSecureStorage` `hook`

```ts
(options?: { accessibility?: 'afterFirstUnlock' | 'afterFirstUnlockThisDeviceOnly' | 'whenUnlocked' | 'whenUnlockedThisDeviceOnly' | 'whenPasscodeSetThisDeviceOnly' }) => SecureStorage — { write(key, value): boolean; read(key): string | null; remove(key): boolean; contains(key): boolean }
```

The imperative secret store for auth tokens / API keys / PII — the cross-platform boundary secrets must go through instead of `useStorage` (localStorage is plaintext + same-origin-script-readable). KEY-FIRST: `write(key, value)`. Per-platform backing: iOS Keychain, Android AndroidKeyStore AES-GCM over app-private storage (both encrypted at rest, survive relaunch), web a MODULE-SCOPED in-memory store (the web has no OS secret store; persisting secrets to localStorage would be the exact bug this hook prevents — web secrets are process-lifetime only, fail closed). Imperative by design, NOT a reactive signal: a secret is fetched at an auth boundary, not rendered as live UI. The store is app-wide — every `useSecureStorage()` call sees the same secrets. On the SERVER it is INERT: reads return null, `write` returns false, nothing is stored. A module-scoped map is the right scope for a browser (one process, one user) and the wrong one for SSR (one process, everyone) — a secret written during a server render would otherwise be readable by every later request. SECRETS STAY ON THE DEVICE: on iOS items default to `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` (readable after the first unlock, so background refresh and push handlers can read a token while locked; never restored onto another device from a backup or a device-to-device transfer; never synced to iCloud Keychain). Items an earlier version stored as `AfterFirstUnlock` are re-protected in place (`SecItemUpdate`) the next time they are read or written — never deleted, so a refused upgrade leaves the secret readable. `{ accessibility }` (a string literal) picks another class: `afterFirstUnlock` restores the pre-0.56 behaviour (an encrypted backup moves the secret), `whenUnlocked…` / `whenPasscodeSetThisDeviceOnly` make it unreadable while locked. Android always behaves as `afterFirstUnlockThisDeviceOnly` (the AndroidKeyStore key is never backed up or transferred; the unlock classes are not enforced there) and the scaffold excludes the encrypted file from backup and transfer; the web ignores the option. A refused class change never reports a class it did not apply: `read` still returns the value, `write` returns false when the requested class is stricter than the item keeps (nothing written), and one `[Pyreon]` warning per key names both classes; `whenPasscodeSetThisDeviceOnly` writes fail on a device without a passcode (most simulators).

**Example**

```tsx
const secrets = useSecureStorage()
const signIn = async () => {
  const token = await api.login()
  secrets.write('auth-token', token) // KEY first
}
const authed = () => fetch('/api/me', { headers: { Authorization: 'Bearer ' + (secrets.read('auth-token') ?? '') } })
const signOut = () => secrets.remove('auth-token')
```

**Common mistakes**

- Calling `write(value, key)` — the API is KEY-FIRST (`write('auth-token', token)`); the old value-first order was removed because a positional native lowering would compile with the arguments crossed
- Storing a bearer/refresh token in `useStorage` or localStorage instead — plaintext on disk, readable by any same-origin script; that is the bug this hook exists to prevent
- Expecting web secrets to survive a reload — the web store is deliberately in-memory (no OS secret store exists); persist web sessions via httpOnly cookies / your auth provider
- Wrapping `read()` in a signal and rendering it as live UI — the store is imperative; fetch at the auth boundary, keep UI state in ordinary signals
- Expecting `remove()` to report a missing key — delete is idempotent (true even when absent), matching Keychain semantics
- Passing `accessibility: 'whenUnlocked…'` for a token that background refresh or a push handler reads — those run while the device is locked, where such an item is unreadable (`read` returns null). The default `afterFirstUnlockThisDeviceOnly` is readable there
- An app that keeps an ENCRYPTION KEY for backed-up data (an encrypted database, end-to-end keys) here gets that data back after a restore or device transfer WITHOUT the key, and the data is permanently unreadable: choose deliberately — `accessibility: 'afterFirstUnlock'` so the key travels with the backup, or exclude the encrypted data from backup too.
- Passing `{ accessibility }` through a variable — the native compiler reads a string literal or a constant of the file; the native build stops at anything else
- Writing a secret during SSR and expecting to read it back — the server arm is inert (`write` returns false) precisely so one request cannot read another's secret. Server-side secrets belong in the request context or the environment, not in a Keychain mirror

**See also:** `useStorage (in @pyreon/storage — for NON-secret app state)` · `useDatabase` · `useFetch`

---

### `useControllableState` `hook`

```ts
<T>(opts: { value: () => T | undefined; defaultValue: T; onChange?: (v: T) => void }) => [() => T, (next: T | ((prev: T) => T)) => void]
```

Canonical controlled/uncontrolled state pattern. Returns a `[getValue, setValue]` tuple where the getter reads the controlled `value()` when defined, else an internal signal, and the setter mutates the internal signal when uncontrolled and always fires `onChange`. Used by every primitive in `@pyreon/ui-primitives`. Never reimplement the `isControlled + signal + getter` shape by hand. `value` MUST be a FUNCTION so the controlled prop is read reactively; `defaultValue` is a PLAIN value (captured once as the uncontrolled initial). Controlled-vs-uncontrolled is detected once at setup from whether `value()` is defined.

**Example**

```tsx
function MyToggle(props: { checked?: boolean; defaultChecked?: boolean; onChange?: (v: boolean) => void }) {
  const [checked, setChecked] = useControllableState({
    value: () => props.checked,           // controlled — function so the signal read tracks
    defaultValue: props.defaultChecked ?? false,  // uncontrolled initial — plain value
    onChange: props.onChange,
  })
  return <button onClick={() => setChecked(!checked())}>{checked() ? 'on' : 'off'}</button>
}
```

**Common mistakes**

- Passing `value: props.checked` (not a function) — loses reactivity on prop changes; pass `value: () => props.checked`
- Passing `defaultValue` as a getter (`() => false`) — it is a plain value stored once into the internal signal; a function would be stored as the value itself
- Mutating the returned signal directly with `.set()` instead of using the returned setter — bypasses the controlled-mode / onChange handling

**See also:** `useToggle` · `useCounter` · `usePrevious`

---

### `useEventListener` `hook`

```ts
<K extends keyof WindowEventMap>(event: K, handler: (e: WindowEventMap[K]) => void, options?: boolean | (AddEventListenerOptions & { target?: EventTarget | (() => EventTarget | null) })) => void
```

Register a DOM event listener with automatic cleanup on unmount. Signature is `(event, handler, options?)` — event FIRST; `target` in the options is where to listen, an element or a getter resolved ONCE at setup (defaults to `window`). Use this instead of raw `addEventListener` in primitives — never `addEventListener` / `removeEventListener` directly in component code (the cleanup is the hook's whole job). SSR-safe: no-ops on the server.

**Example**

```tsx
useEventListener('resize', () => layoutSig.set(measure()))
useEventListener('keydown', (e) => {
  if (e.key === 'Escape') setOpen(false)
})
// A specific element, resolved once at setup:
useEventListener('click', onDocClick, { target: () => document })
```

**Common mistakes**

- Using raw `addEventListener` instead of `useEventListener` — you lose automatic `onUnmount` cleanup
- Passing the target FIRST (`useEventListener(window, "resize", fn)`) — the signature is event-first; the target is `{ target }` in the options
- Expecting the `target` getter to re-bind reactively — it is resolved ONCE at setup, so a ref that is still null then falls back to `window`; attach to a stable target or read a ref that is populated by setup time

**See also:** `useClickOutside` · `useKeyboard`

---

### `useClickOutside` `hook`

```ts
(ref: () => HTMLElement | null, handler: (e: MouseEvent) => void) => void
```

Fire a callback when the user clicks outside the referenced element. Foundation for click-to-dismiss popovers, dropdowns, modals. Pair with `useFocusTrap` + `useScrollLock` for the full modal package.

**Example**

```tsx
useClickOutside(() => panelRef(), () => setOpen(false))
```

**Common mistakes**

- Attaching to a ref that encompasses the entire viewport — every click anywhere except the ref itself triggers the handler; use a more specific ref (the popover panel, not the whole page)

**See also:** `useFocusTrap` · `useScrollLock` · `useDialog`

---

### `useElementSize` `hook`

```ts
(getEl: () => HTMLElement | null, options?: { box?: 'content-box' | 'border-box' }) => () => { width: number; height: number }
```

Reactive element size via `ResizeObserver`. Returns an accessor that updates whenever the observed element resizes. It gives the CONTENT box, the room for the children without padding and border, from the first value on; `box: "border-box"` gives the whole element. `{ width: 0, height: 0 }` on the server and until the observer reports for the first time, which is before the browser paints the element.

**Example**

```tsx
const size = useElementSize(() => boxRef())
effect(() => console.log('Box is', size().width, 'x', size().height))
```

**Common mistakes**

- Reading the size in `onMount` and expecting a number — the observer has not reported yet, so it is 0 × 0. Read it in JSX or in an effect, which run again when the size is there
- Using the default for something that contains the whole element (a clip, a placeholder of the same size) — padding and border are missing from the content box; pass `{ box: "border-box" }`

**See also:** `useWindowResize`

---

### `useFocusTrap` `hook`

```ts
(getEl: () => HTMLElement | null, options?: { enabled?: boolean | (() => boolean); initialFocus?: boolean | string | HTMLElement | (() => HTMLElement | null) } | boolean | (() => boolean)) => void
```

Trap focus inside the element returned by `getEl()` — Tab/Shift+Tab edge wrapping PLUS focusin containment (a programmatic `.focus()` or mouse click that lands focus outside the container is recaptured back in; Tab-only trapping misses those escapes). Required for modals / drawers / fullscreen overlays to be keyboard-accessible. The getter is read live on every event, so the trap is INERT while `getEl()` returns null — render the trapped element conditionally and it turns on/off with it. With the focus on nothing (after a click on text) Tab goes to the first control and Shift+Tab to the last. Concurrent traps, and an open modal `Overlay` of `@pyreon/elements`, form one STACK: only the most recently ACTIVATED trap whose container exists handles events, and deactivating/unmounting it reactivates the one beneath (stacked modals no longer fight over the same Tab) — arm each trap with `enabled` tied to its open state so the stack tracks OPEN order, not mount order. The optional 2nd argument arms the trap reactively WITHOUT unmounting (`enabled: () => isOpen()`, or the positional shorthand `useFocusTrap(getEl, () => isOpen())`) and moves focus INTO the container on activation (`initialFocus: true` focuses the `[data-autofocus]` descendant when present, else the first tabbable; or a selector / element / getter; default is no focus move, backward-compatible). Initial focus is placed one microtask after activation, so content revealed by the same write (`hidden={!open()}`, a `<Show>`) is focusable by then. With focus already inside the container, `true` never moves it; a named target (selector / element / getter) moves it only on the first activation or when the activation ran inside a user event at the focused element (a toggle inside the trapped container), and never when focus is already inside that target — so re-arming while the user types in a field leaves the field alone. The focusable query is spec-grade — it includes `contenteditable`, `audio`/`video[controls]`, and `details > summary`; filters `display:none` / `visibility:hidden` / `[hidden]` / `inert` / disabled / zero-size nodes (via `checkVisibility` in real browsers); and orders positive-`tabindex` first. Restoring focus to the trigger on close is a SEPARATE concern — use `useFocusReturn`; making the background actually inert is `useInertOthers`.

**Example**

```tsx
// Reactive arming + move focus to the first field on open.
const modalRef = signal<HTMLElement | null>(null)
useFocusTrap(() => modalRef(), { enabled: () => isOpen(), initialFocus: true })
useFocusReturn(() => isOpen())   // returns focus to the opener on close

// Or the single-arg form: inert while getEl() is null, no focus move.
useFocusTrap(() => modalRef())
```

**Common mistakes**

- Keeping the element permanently mounted (e.g. `display: none`) and expecting the trap to disable when hidden — either unmount it (so `getEl()` returns null) or pass `enabled: () => isOpen()` to disarm without unmounting; visibility alone does not gate it
- Expecting the trap to MOVE focus into the container on open — by default it only contains focus. Pass `initialFocus: true` (or a selector / element / getter) to place focus on activation, and pair with `useFocusReturn` to restore it on close
- Expecting it to also RETURN focus to the trigger on close — that is useFocusReturn; useFocusTrap only contains focus within the container
- Arming two stacked traps with the default lifetime-`enabled` — the stack then follows MOUNT order, not open order, so the wrong trap can own focus; tie each trap to its open state (`enabled: () => isOpen()`)

**See also:** `useFocusReturn` · `useInertOthers` · `useScrollLock` · `useDialog` · `useClickOutside`

---

### `useInertOthers` `hook`

```ts
(getEl: () => HTMLElement | null, options?: { enabled?: boolean | (() => boolean); keep?: string } | boolean | (() => boolean)) => void
```

Apply the native `inert` attribute to everything OUTSIDE the element returned by `getEl()` — each ancestor level's sibling subtrees, from the element up to `document.body`. `aria-modal="true"` only TELLS assistive tech the background is inert; this makes it TRUE: the background becomes unfocusable, unclickable, and hidden from the accessibility tree for screen readers AND sighted keyboard users. It FOLLOWS THE PAGE: an element that is added while the panel is open is disabled too. Three things stay active wherever they are: LIVE REGIONS (`aria-live` other than `off`, `role="alert"` / `"status"` / `"log"`, `<output>`, `[data-live-announcer]`), so a toast is announced and can be closed, PORTALS OF THE PANEL, those opened by a component below the one that calls the hook (the menu of a select in the dialog), and what the CSS selector `keep` names (the popup of a date picker that adds itself to `body`). Of several open panels the one opened last is usable, and the one before it when that closes. Cleanup restores EXACTLY the prior state (an element that was already `inert` stays inert). Application follows `getEl()` reactively — pass a signal-backed getter and it applies on mount, releases on unmount (ref → null), re-applies on identity change; `enabled` additionally arms/disarms without unmounting. SSR-safe, self-cleaning.

**Example**

```tsx
const dialogRef = signal<HTMLElement | null>(null)

// The dialog renders only while open, so the ref IS the lifecycle:
useInertOthers(() => dialogRef())
useFocusTrap(() => dialogRef(), { enabled: () => isOpen() })
useFocusReturn(() => isOpen())
```

**Common mistakes**

- Passing a plain `let` ref captured once instead of a signal-backed getter for a conditionally-rendered element — the hook watches the getter reactively; a non-reactive getter is only sampled at mount / `enabled` flips, so the application never follows the element. Store the ref in a signal (`ref={el => dialogRef.set(el)}`)
- Restoring focus to the trigger SYNCHRONOUSLY in the same flush that closes the overlay — the trigger may still be inert at that point and `.focus()` silently no-ops; defer the restore a microtask (or use useFocusReturn, and let the element unmount first)
- Expecting it to also trap Tab — `inert` makes the background unfocusable but the trap semantics (edge wrapping, recapture) are useFocusTrap; use both for a modal
- Opening the popup of a library that does not use `<Portal>` (a date picker that appends to `body`) from inside the panel — nothing says that it belongs to the panel, so it is disabled, and a warning in development names it. Name it with a CSS selector: `useInertOthers(() => panel(), { keep: ".flatpickr-calendar" })`
- Calling the hook in the root component of the app — every portal of the app is then below it and stays active. Call it in the component that renders the panel

**See also:** `useFocusTrap` · `useFocusReturn` · `useScrollLock` · `useDialog`

---

### `useFocusReturn` `hook`

```ts
(isOpen: () => boolean, options?: { returnTo?: () => HTMLElement | null }) => void
```

The companion to useFocusTrap: captures the focused element (the trigger) when `isOpen()` flips true and restores focus to it when `isOpen()` flips false — so keyboard / screen-reader users return to where they were when an overlay closes, instead of the top of the page. Pass `returnTo` when the trigger may have unmounted by close time. SSR-safe (no-op on the server), self-cleaning (the watcher is removed on unmount).

**Example**

```tsx
const open = signal(false)
useFocusReturn(() => open())               // focus returns to the opener on close
useFocusTrap(() => dialogRef())            // focus is trapped while the dialog is present
```

**Common mistakes**

- Passing the open state as a plain boolean instead of a getter — `useFocusReturn(open())` reads it once and never tracks the transition; pass `() => open()`.
- Expecting it to move focus INTO the overlay on open — that is useFocusTrap / autofocus. useFocusReturn only handles the RETURN on close.

**See also:** `useFocusTrap` · `useScrollLock` · `useDialog`

---

### `useBreakpoint` `hook`

```ts
(breakpoints?: Record<string, number>) => () => string
```

Returns a reactive accessor for the currently active breakpoint NAME (`() => string` — e.g. `"xs"` / `"sm"` / `"md"` / `"lg"` / `"xl"`), from the width of the window. The names start at 0, 576, 768, 992 and 1200 px; pass your own map to use other names and widths. It does not read the theme. Compare the read against a name; use `useMediaQuery` for one-off arbitrary queries.

**Example**

```tsx
const bp = useBreakpoint()
{() => bp() === 'lg' || bp() === 'xl' ? <DesktopNav /> : <MobileNav />}
```

**Common mistakes**

- Using `useBreakpoint` for a one-off media query like `(prefers-contrast: more)` — `useBreakpoint` knows window widths only; use `useMediaQuery` for arbitrary media queries

**See also:** `useMediaQuery`

---

### `useDebouncedValue` `hook`

```ts
<T>(source: Signal<T> | (() => T), delayMs: number) => Signal<T>
```

Returns a debounced signal that only updates after `delayMs` of source-signal idle. Use for search-as-you-type, filter inputs, anywhere downstream effects shouldn't fire on every keystroke. The PAIR — `useDebouncedCallback` — debounces a function call instead of a value.

**Example**

```tsx
const search = signal('')
const debouncedSearch = useDebouncedValue(search, 300)
effect(() => fetchResults(debouncedSearch()))
```

**Common mistakes**

- Reading the debounced signal immediately after setting the source — it still holds the OLD value during the debounce window; effects downstream of the debounced signal are correct, but imperative reads in the same tick are stale

**See also:** `useDebouncedCallback` · `useThrottledCallback`

---

### `useFetch` `hook`

```ts
<T>(url: string, init?: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; headers?: Record<string, string>; body?: string }) => { data: Signal<T | undefined>; error: Signal<unknown>; pending: Signal<boolean>; refetch: () => void }
```

Thin reactive JSON fetch matching the multiplatform `useFetch<T>(url)` contract — the SAME call in a shared `.tsx` compiles to native `PyreonFetch<T>` containers on iOS (`PyreonHttp` over URLSession in a `.task {}`) and Android (`PyreonHttp` over OkHttp in a `LaunchedEffect`, kotlinx-serialization) via PMTC, while this runs on web. A non-2xx rejects with this hook's own error on all three — `error()?.message` is `[Pyreon] useFetch <url>: HTTP <status>` (the URL as written); `useFetch(endpoint(…))` rejects with `@pyreon/http`'s `HttpError` instead and settles an answer without JSON (204 / empty) with no data, as the endpoint's promise resolves `undefined`. Fires once at component setup (client only — SSR renders the not-yet-loaded state); each `refetch()` aborts the previous in-flight request so a slow stale response can never clobber a fresh one; unmount aborts too. Deliberately thinner than `@pyreon/query`: no cache, no dedup, no retries.

**Example**

```tsx
type Quote = { id: number; text: string }
const quotes = useFetch<Quote[]>('/api/quotes.json')
<Show when={quotes.pending}><Text>Loading…</Text></Show>
<For each={() => quotes.data() ?? []} by={(q) => q.id}>{(q) => <Text>{q.text}</Text>}</For>
```

**Common mistakes**

- Reading `quotes.data` without calling it in non-JSX code — the fields are Signals; `quotes.data()` reads the value. In JSX child position the bare signal works (accessor children render reactively)
- Expecting data during SSR — the fetch only runs client-side; server HTML renders the `undefined`-data state and the request fires after hydration
- Using a reactive/computed URL — v1 takes a plain string captured once (PMTC requires a string literal for native emit anyway); call `refetch()` for manual re-runs, or use `@pyreon/query` for signal-driven keys
- Reaching for useFetch when you need caching, request dedup, retries, or mutations — that is `@pyreon/query` (TanStack) territory; useFetch is the thin multiplatform primitive
- Forgetting the non-2xx contract — HTTP errors land in `error()` as `[Pyreon] useFetch <url>: HTTP <status>`, they do NOT throw
- Sending a token in `init.headers` and expecting it to update after sign-in — `init` is read ONCE, when the request is built at setup, on every target. A header value may be a runtime string, but one that changes belongs in `@pyreon/query`: its `queryFn` builds the request on every run, and a `queryKey` carrying the user re-runs it after sign-in
- A header value that may be `null` (`authorization: auth.accessToken()`) — the web sends the text `null`, and the native build stops; write `` `Bearer ${auth.accessToken() ?? ''}` ``
- A `method` or a whole `init` that is only known while the app runs (`{ method: props.verb }`) in code that also compiles for iOS or Android — the native build stops, because the request would go out as a GET; write the method in the call, or in a constant of the file

**See also:** `useOnline`

---

### `useClipboard` `hook`

```ts
(options?: { timeoutMs?: number }) => { copy: (text: string) => Promise<boolean>; copied: () => boolean; text: () => string }
```

`navigator.clipboard.writeText` wrapped with a reactive `copied` flag that auto-resets after `options.timeoutMs` ms (default 2000). `copy` resolves `true` on success / `false` on failure (never throws). `text()` is the last successfully-copied string. Use the `copied` signal to flash a "Copied!" UI cue without manual timer management.

**Example**

```tsx
const { copy, copied } = useClipboard()
<button onClick={() => copy(token)}>{copied() ? 'Copied!' : 'Copy'}</button>
```

**Common mistakes**

- Passing a bare number (`useClipboard(3000)`) — the argument is an options object: `useClipboard({ timeoutMs: 3000 })`

**See also:** `useDialog` · `useOnline`

---

### `useDialog` `hook`

```ts
(options?: { onClose?: () => void }) => { open: () => boolean; show: () => void; showModal: () => void; close: () => void; toggle: () => void; ref: (el: HTMLDialogElement | null) => void }
```

Native `<dialog>` element wrapper. `open` is the reactive OPEN-STATE signal (call it to read: `dialog.open()`); `show()` opens non-modal, `showModal()` opens with backdrop + focus, `close()` closes, `toggle()` flips. Wires the native `close` event so `open` stays in sync (and fires `options.onClose`) when the user presses Escape.

**Example**

```tsx
const dialog = useDialog()
<button onClick={dialog.showModal}>Open</button>
<dialog ref={dialog.ref}><button onClick={dialog.close}>Close</button></dialog>
```

**Common mistakes**

- Using `dialog.open` as an OPENER — it is the open-STATE signal, not a method; open with `dialog.show()` / `dialog.showModal()`
- Rendering the `<dialog>` behind a conditional `<Show>` — it must be in the initial render so the ref callback binds before you call `showModal()`

**See also:** `useFocusTrap` · `useScrollLock`

---

### `useTimeAgo` `hook`

```ts
(date: Date | (() => Date), opts?: UseTimeAgoOptions) => Signal<string>
```

Reactive "5 minutes ago" / "in 2 hours" relative-time string. Auto-updates on a sensible interval (every minute under an hour, every hour under a day, etc.) so the UI stays accurate without manual scheduling. The text is in the language of the nearest locale source (an `<I18nProvider>`, `provideLocale`, zero's locale routing) and follows a switch; without one it is English, and `formatter` replaces it. Cleans up the interval on unmount.

**Example**

```tsx
const sent = useTimeAgo(message.sentAt)
<span>{sent}</span>
```

**See also:** `useInterval` · `useDebouncedValue`

---

### `useInfiniteScroll` `hook`

```ts
(onLoadMore: () => void | Promise<void>, opts?: { threshold?: number; pending?: () => boolean; hasMore?: () => boolean; direction?: "up" | "down" }) => { ref: (el: HTMLElement | null) => void; triggered: () => boolean }
```

`IntersectionObserver`-based infinite loading. Attach the returned `ref` to the SCROLL CONTAINER — the hook injects an invisible sentinel at the boundary; when it scrolls into view, `onLoadMore` fires. `triggered()` reflects whether the sentinel is currently visible. `pending` (skip while a load is in flight) and `hasMore` (stop once the last page is reached) are accessor guards; `threshold` is the px distance from the edge (default 100), `direction` picks the top/bottom boundary (default `down`). A load that throws or rejects is reported once, where the error of an effect goes (`registerErrorHandler`), and the next scroll near the end tries again.

**Example**

```tsx
const { ref, triggered } = useInfiniteScroll(loadNextPage, { threshold: 200, pending: () => loading(), hasMore: () => hasMore() })
<div ref={ref} style={{ overflowY: 'auto', height: '400px' }}>
  <For each={items()} by={(i) => i.id}>{(item) => <Row data={item} />}</For>
</div>
```

**Common mistakes**

- Attaching `ref` to the sentinel instead of the scroll CONTAINER — the hook creates its own sentinel; `ref` goes on the scrollable element
- A container with `overflow: hidden` and no scroll — the injected sentinel is always clipped, so IntersectionObserver never fires
- Forgetting `hasMore: () => hasMore()` — the hook keeps calling `onLoadMore` even after the last page

**See also:** `useIntersection` · `useWindowScroll`

---

### `useMergedRef` `hook`

```ts
<T>(...refs: (Ref<T> | RefCallback<T> | null | undefined)[]) => RefCallback<T>
```

Combine multiple refs into a single callback ref — used when forwarding `props.ref` while also keeping a local ref to the same element. Each provided ref (callback or object) receives the element on mount and `null` on unmount.

**Example**

```tsx
const localRef = ref<HTMLDivElement>()
const merged = useMergedRef(localRef, props.ref)
<div ref={merged}>...</div>
```

**See also:** `useEventListener`

---

### `useUpdateEffect` `hook`

```ts
<T>(source: () => T, callback: (newVal: T, oldVal: T | undefined) => void | (() => void)) => void
```

Watch-style effect that skips the initial run — tracks `source` and fires `callback(newVal, oldVal)` only when `source`'s value changes *after* mount (`oldVal` is `undefined` on the first change). Use for "save on change but not on first render" patterns where the initial value is already persisted. Note the argument order is `(source, callback)` — NOT React's `(effect, deps)`. On native it lowers to the SwiftUI two-argument .onChange(of:), which skips the initial value, or a keyed LaunchedEffect against a remembered snapshot on Android. The source must be an expression-body getter and the callback inline; a callback that returns a cleanup is a named warning, not a silent drop.

**Example**

```tsx
useUpdateEffect(() => value(), (val) => api.save(val))
// Doesn't fire on initial mount — only on subsequent value changes
```

**See also:** `useIsomorphicLayoutEffect`

---

### `useIsomorphicLayoutEffect` `hook`

```ts
(fn: () => void | (() => void)) => void
```

Another name for `onMount`: runs once, in the browser, and not on the server. The element is in the page, so you can measure it.

**Example**

```tsx
const ref = signal<HTMLDivElement | null>(null)
useIsomorphicLayoutEffect(() => {
  const el = ref()
  if (el) widthSig.set(el.getBoundingClientRect().width)
})
```

**See also:** `useUpdateEffect` · `useElementSize`

---

### `useCounter` `hook`

```ts
(initial?: number, opts?: { min?: number; max?: number }) => { count: Signal<number>; inc: (d?: number) => void; dec: (d?: number) => void; set: (v: number) => void; reset: () => void }
```

Reactive numeric counter — the numeric companion to useToggle. `inc` / `dec` step by `d` (default 1), `set` assigns absolutely, `reset` returns to the initial value; every write is clamped into `[min, max]` when bounds are given (the initial value is clamped too). `count` is the reactive value signal.

**Example**

```tsx
const { count, inc, dec, reset } = useCounter(0, { min: 0, max: 10 })
<button onClick={() => dec()}>-</button><span>{count}</span><button onClick={() => inc()}>+</button>
```

**Common mistakes**

- Calling the exposed `count` signal's `.set()` directly to bypass clamping — use `set()` / `inc()` / `dec()` so `min`/`max` are enforced

**See also:** `useToggle` · `useControllableState`

---

### `useWindowScroll` `hook`

```ts
() => { position: () => { x: number; y: number }; scrollTo: (o: { x?: number; y?: number; behavior?: ScrollBehavior }) => void }
```

Track the window scroll offset reactively via a passive `scroll` listener (auto-removed on unmount), plus an SSR-safe imperative `scrollTo` (omitted axes keep their current value). Use for scroll-to-top buttons, scroll-progress bars, sticky-header reveal, parallax. SSR-safe: `position()` is `{ x: 0, y: 0 }` on the server.

**Example**

```tsx
const { position, scrollTo } = useWindowScroll()
<Show when={() => position().y > 400}>
  <button onClick={() => scrollTo({ y: 0, behavior: 'smooth' })}>Top</button>
</Show>
```

**See also:** `useElementSize` · `useInfiniteScroll` · `useIntersection`

---

### `useDocumentVisibility` `hook`

```ts
() => () => "visible" | "hidden"
```

Track the Page Visibility state (`document.visibilityState`) reactively — `"hidden"` when the tab is backgrounded/minimized, `"visible"` otherwise. Use it to pause work the user can't see (polling, video, animations, expensive timers) and resume on return. SSR-safe (returns `"visible"` on the server); the `visibilitychange` listener is removed on unmount. On native it lowers to the app-lifecycle container behind `useAppState`: `"hidden"` once the app is backgrounded, `"visible"` otherwise (including while merely inactive, as an unfocused tab is still visible).

**Example**

```tsx
const visibility = useDocumentVisibility()
effect(() => { visibility() === 'hidden' ? pausePolling() : resumePolling() })
```

**See also:** `useOnline` · `useIdle`

---

### `useIdle` `hook`

```ts
(options?: { timeoutMs?: number; events?: readonly string[]; initialState?: boolean }) => () => boolean
```

Reactive user-idle detection — `true` once no activity event (pointer / key / scroll / wheel by default) has fired for `timeoutMs` (default 60000), back to `false` on the next interaction. Every listener and the timer are removed on unmount. Use for auto-logout, "are you still there?" prompts, presence away-status, pausing background work. SSR-safe (listeners register in `onMount`).

**Example**

```tsx
const idle = useIdle({ timeoutMs: 30_000 })
effect(() => { if (idle()) showAwayBanner() })
```

**Common mistakes**

- Expecting it to fire once — `idle` is a live boolean signal that flips false again on the next activity event; read it reactively

**See also:** `useDocumentVisibility` · `useInterval` · `useOnline`

---

### `useToggle` `hook`

```ts
useToggle(initial?: boolean) => { value: () => boolean; toggle: () => void; setTrue: () => void; setFalse: () => void }
```

Boolean signal with named controls. Returns an OBJECT (not a tuple): `value` is a signal accessor, plus `toggle` / `setTrue` / `setFalse` mutators. For a numeric counter use `useCounter`.

**Example**

```tsx
const menu = useToggle()
<button onClick={menu.toggle}>Menu</button>
<Show when={() => menu.value()}>…</Show>
```

**Common mistakes**

- Destructuring it as a tuple (`const [open, toggle] = useToggle()`) — it returns an OBJECT `{ value, toggle, setTrue, setFalse }`; destructure by name.
- Reading `value` without calling it — `value` is a signal accessor; read `value()` inside a reactive scope.

**See also:** `useCounter` · `useDialog`

---

### `useHover` `hook`

```ts
useHover() => { hovered: () => boolean; props: { onMouseEnter: () => void; onMouseLeave: () => void } }
```

Track hover state. Returns a `hovered` signal accessor plus `props` you SPREAD onto the target element — the hook does not auto-attach any listener.

**Example**

```tsx
const h = useHover()
<div {...h.props}>{() => h.hovered() ? 'Hovering' : 'Idle'}</div>
```

**Common mistakes**

- Forgetting to spread `props` onto the element — nothing updates without it (the hook attaches no listeners itself).
- Expecting it to fire on touch — it uses `onMouseEnter`/`onMouseLeave` only, so it does not react on touch devices.

**See also:** `useFocus` · `useEventListener`

---

### `useFocus` `hook`

```ts
useFocus() => { focused: () => boolean; props: { onFocus: () => void; onBlur: () => void } }
```

Track focus state. Returns a `focused` signal accessor plus `props` (onFocus/onBlur) to SPREAD onto the element — no auto-attach.

**Example**

```tsx
const f = useFocus()
<input {...f.props} />
```

**Common mistakes**

- Forgetting to spread `props` — the hook registers no listeners itself; without the spread `focused` never changes.

**See also:** `useHover` · `useFocusTrap`

---

### `useMediaQuery` `hook`

```ts
useMediaQuery(query: string) => () => boolean
```

Reactive `matchMedia`. Returns a `matches` signal accessor; subscribes to the media query on mount and updates on change (listener auto-removed on unmount).

**Example**

```tsx
const isWide = useMediaQuery('(min-width: 768px)')
<Show when={() => isWide()}><Sidebar /></Show>
```

**Common mistakes**

- Expecting a correct value on the FIRST render / during SSR — the signal is seeded `false` and only corrected in `onMount`, so the first render always reads `false` even if the query would match. Gate visual differences to avoid a flash.
- Reading it without calling the accessor — `useMediaQuery(q)` returns `() => boolean`; call it in a reactive scope.

**See also:** `useColorScheme` · `useReducedMotion` · `useBreakpoint`

---

### `useColorScheme` `hook`

```ts
useColorScheme() => () => 'light' | 'dark'
```

Reactive OS color-scheme accessor — `computed` over `(prefers-color-scheme: dark)` (wraps `useMediaQuery`). Returns `'dark'` / `'light'`.

**Example**

```tsx
const scheme = useColorScheme()
<body data-theme={() => scheme()} />
```

**Common mistakes**

- Reads `'light'` on the first render / SSR regardless of OS preference — it inherits `useMediaQuery`'s seed-then-correct-on-mount behavior. Use a pre-paint script for a flash-free initial theme.
- Returns an accessor — call `scheme()` to read.
- Using it to theme a component — it reads the OS ONLY, so it ignores the mode an app chose (`<PyreonUI mode>`, a zero theme toggle) and the page's declared `color-scheme`. Theme with `useColorMode()` from `@pyreon/core`, the framework-wide mode; keep this for code that genuinely wants the OS setting.

**See also:** `useMediaQuery` · `useReducedMotion`

---

### `useSizeClass` `hook`

```ts
useSizeClass() => () => 'compact' | 'regular'
```

Reactive size-class accessor — `computed` over `(min-width: 600px)` (wraps `useMediaQuery`), mapping wide → `'regular'`, narrow → `'compact'` (the SwiftUI/Android size-class analog for shared multi-platform code).

**Example**

```tsx
const size = useSizeClass()
<Show when={() => size() === 'regular'}><TwoColumn /></Show>
```

**Common mistakes**

- First render / SSR is always `'compact'` (inherits `useMediaQuery`'s pre-mount `false`).
- Returns an accessor — call `size()`.

**See also:** `useMediaQuery` · `useBreakpoint`

---

### `useReducedMotion` `hook`

```ts
useReducedMotion() => () => boolean
```

Reactive accessor for `(prefers-reduced-motion: reduce)` (a thin `useMediaQuery` wrapper). Gate animations on it for accessibility. On native it reads the OS setting directly (UIAccessibility Reduce Motion on iOS; the Remove animations / animator-duration-scale setting on Android) and updates when the user changes it, with no first-render lag.

**Example**

```tsx
const reduced = useReducedMotion()
<Transition enter={() => reduced() ? '' : 'fade-in'}>…</Transition>
```

**Common mistakes**

- First render / SSR reports `false` ("motion allowed") until `onMount` — inherits `useMediaQuery` seeding.
- Returns an accessor — call it.

**See also:** `useMediaQuery` · `useColorScheme`

---

### `useOnline` `hook`

```ts
useOnline() => () => boolean
```

Reactive network status accessor — seeded from `navigator.onLine` (`true` on the server), updated by `online`/`offline` window events. SSR-safe (guards on `isClient`); listeners auto-removed via `onCleanup`.

**Example**

```tsx
const online = useOnline()
<Show when={() => !online()}><OfflineBanner /></Show>
```

**Common mistakes**

- Treating it as reliable connectivity — `navigator.onLine` only reflects the OS network interface, not real reachability; a captive portal or dead server still reads `true`.
- Returns an accessor — call `online()`.

**See also:** `useDocumentVisibility` · `useIdle`

---

### `useDeviceInfo` `hook`

```ts
useDeviceInfo() => { platform: () => 'web' | 'ios' | 'android'; model: () => string; osVersion: () => string; isTouch: () => boolean; screen: () => { width: number; height: number; scale: number } }
```

Describe the device — platform branching, real screen geometry, device context for analytics. `platform` needs no runtime on native: it is a COMPILE-TIME constant per target. `model` and `osVersion` are real on iOS/Android and deliberately EMPTY STRINGS on the web, because the browser cannot answer them reliably (navigator.platform is deprecated, UA Client Hints are Chromium-only, and UA parsing rots as browsers change their strings) — and these are the fields that end up in analytics and support tickets, where a plausible wrong answer costs more than a missing one. `screen` reads through on every access rather than caching, so a fold, rotation or Stage Manager resize is reflected instead of silently reporting the old geometry.

**Example**

```tsx
const device = useDeviceInfo()
<Show when={() => device.platform() !== 'web'}>
  <Text>{device.model()} · {device.osVersion()}</Text>
</Show>
```

**Common mistakes**

- Expecting `model` / `osVersion` on the web — they are empty by design; branch on `platform()` first, or treat empty as unknown.
- Parsing the User-Agent yourself to fill the gap — that is the failure mode this hook refuses to ship; it produces answers that look right and rot silently.
- Caching `screen()` in a const at setup — it is a live read; a fold or rotation changes it.
- Every member is an accessor — call them.

**See also:** `useSizeClass` · `useBreakpoint` · `useWakeLock`

---

### `useSafeArea` `hook`

```ts
useSafeArea() => () => { top: number; right: number; bottom: number; left: number }
```

The safe-area insets of the current display — notch / Dynamic Island, home indicator, gesture bar, rounded corners. The one device fact a multiplatform app cannot work around at the app level: without it content draws under the notch, or every screen pads by a hard-coded guess that is wrong on the next device. Returns ONE accessor rather than four because the values move together on rotation and separate accessors invite a torn read. Sources: `env(safe-area-inset-*)` read off an inert probe element on the web (CSS environment variables are not exposed to script any other way — needs `viewport-fit=cover`, and reports zeros without it, which is correct rather than broken), `safeAreaInsets` on iOS, `WindowInsets` on Android.

**Example**

```tsx
const safe = useSafeArea()
<Stack style={() => ({ paddingTop: `${safe().top}px` })}>…</Stack>
```

**Common mistakes**

- Destructuring at setup (`const { top } = safe()`) — that captures one frame; rotation changes it. Read inside the reactive scope.
- Expecting non-zero values on the web without `viewport-fit=cover` in the viewport meta — zeros mean nothing is obscured.
- Hard-coding notch padding instead — it is wrong on the next device, which is what this hook exists to stop.

**See also:** `useScreenOrientation` · `useDeviceInfo`

---

### `useSpeech` `hook`

```ts
useSpeech() => { supported: () => boolean; speaking: () => boolean; speak: (text: string) => Promise<boolean>; stop: () => void }
```

Speak text aloud — `speechSynthesis` on the web, `AVSpeechSynthesizer` on iOS, `TextToSpeech` on Android. CANCELS before each `speak()`: queueing is the platform default on all three, so without it a second press talks OVER the first instead of replacing it, and the assertion is identical across the three arms. Rate, pitch and voice selection are deliberately out of scope — the platforms disagree on their ranges and on how voices are identified, so one name would mean three different things, or a lowest-common-denominator useless on all three. Disposal cancels: speech outlives the DOM on every browser, so an in-flight utterance would talk over the next screen.

**Example**

```tsx
const speech = useSpeech()
<Button onClick={() => speech.speak(article())}>Read aloud</Button>
```

**Common mistakes**

- Expecting queued playback — each speak() replaces the last; queue it yourself if you want a playlist.
- Looking for rate/pitch/voice — deliberately absent; they do not cross.
- Empty text is a no-op returning false, not an empty utterance.

**See also:** `useAudioRecorder` · `a11y`

---

### `useDeviceMotion` `hook`

```ts
useDeviceMotion() => { supported: () => boolean; active: () => boolean; start: () => Promise<boolean>; stop: () => void; acceleration: () => { x: number; y: number; z: number }; rotation: () => { x: number; y: number; z: number } }
```

Device motion — shake gestures, tilt controls. Has an explicit `start()` rather than listening on mount, because an always-on hook would be wrong on ALL THREE targets: iOS Safari gates `DeviceMotionEvent` behind a permission prompt that only works from a user gesture, and both native targets want an explicit start/stop so the sensor is not draining battery for a screen nobody is looking at. `start()` resolves `false` on denial rather than throwing. On engines WITHOUT `requestPermission` (everything but iOS Safari) its absence is a GRANT, not a failure.

**Example**

```tsx
const motion = useDeviceMotion()
<Button onClick={() => motion.start()}>Enable tilt</Button>
<Show when={() => motion.active()}><Tilt v={motion.rotation()} /></Show>
```

**Common mistakes**

- Calling start() outside a user gesture on iOS Safari — the prompt throws; it is caught and resolves false.
- Expecting updates without start() — deliberately opt-in, to keep the sensor off.
- Forgetting stop() when the view is only hidden rather than unmounted.

**See also:** `useScreenOrientation` · `useDeviceInfo`

---

### `useScreenOrientation` `hook`

```ts
useScreenOrientation() => { type: () => 'portrait' | 'landscape'; angle: () => number }
```

Which way the display is oriented. READ-ONLY by design: locking does not cross — `screen.orientation.lock()` is Chromium-only and fullscreen-gated on the web, and on iOS orientation is an app-level declaration (`supportedInterfaceOrientations`) rather than something a view can request. A `lock()` that silently no-ops on two of three targets is worse than a surface that states what it covers. `type` is normalised to the part that is true everywhere; the primary/secondary distinction the web exposes lives in `angle` (0 / 90 / 180 / 270), so nothing is lost.

**Example**

```tsx
const o = useScreenOrientation()
<Show when={() => o.type() === 'landscape'}><WideLayout /></Show>
```

**Common mistakes**

- Looking for `lock()` — it is deliberately absent; declare supported orientations at the app level instead.
- Treating `angle` as the orientation — a device can report 90 in either landscape direction; branch on `type()`.
- Both members are accessors — call them.

**See also:** `useSafeArea` · `useSizeClass` · `useDeviceInfo`

---

### `useCamera` `hook`

```ts
useCamera() => { capture: () => Promise<string | null>; supported: () => boolean }
```

Take a photo with the device camera, through the SYSTEM capture UI on every target — `<input capture>` on the web, UIImagePickerController on iOS, an image-capture intent on Android. Mirrors `useImagePicker` exactly, since the two differ only in which system flow they open: `capture()` resolves a URI or `null`, and NEVER rejects — a cancel and an unavailable camera are the same outcome to a caller (no photo). Because the system UI owns the permission prompt, there is no permission plumbing to get subtly different per platform. A CUSTOM in-app viewfinder is deliberately out of scope: an AVCaptureSession layer, a CameraX PreviewView and a `<video>` element are not one thing wearing three hats — reach for `useNativeModule` there, the same escape hatch `useBluetooth` names for GATT.

**Example**

```tsx
const cam = useCamera()
const shoot = async () => {
  const uri = await cam.capture()
  if (uri !== null) photo.set(uri)
}
```

**Common mistakes**

- Expecting a live viewfinder — this opens the system capture UI; a bespoke preview is `useNativeModule` territory.
- Wrapping capture() in try/catch expecting a throw on cancel — it resolves null.
- Assuming the web arm opens a camera on desktop — `capture` is a mobile hint; desktop shows a file dialog.

**See also:** `useImagePicker` · `useFilePicker` · `usePermissions`

---

### `useAudioRecorder` `hook`

```ts
useAudioRecorder() => { supported: () => boolean; recording: () => boolean; start: () => Promise<boolean>; stop: () => Promise<string | null>; error: () => string }
```

Record from the microphone — voice notes, voice messages, dictation. `start()` RESOLVES `false` on a denied permission rather than throwing: that is the single most likely outcome of the call and an ordinary branch in any UI that uses it, so callers get an `if`, not a `try` (the same contract `useWakeLock.request()` uses). `stop()` resolves a URL — an object URL on the web, a file URL on iOS/Android — because that is the one representation all three targets produce and every consumer can use; handing back a platform-shaped buffer would push the difference onto the caller. A zero-length capture resolves `null` rather than an empty URL. Disposal releases the microphone tracks, which is what turns the OS recording indicator off.

**Example**

```tsx
const rec = useAudioRecorder()
const done = async () => {
  const url = await rec.stop()
  if (url !== null) clip.set(url)
}
```

**Common mistakes**

- Wrapping start() in try/catch expecting a throw on denial — it resolves false and sets error().
- Assuming stop() always yields a URL — a zero-length capture is null.
- Forgetting to revoke the object URL on the web when the clip is discarded.
- Every member is an accessor — call them.

**See also:** `Audio` · `usePermissions`

---

### `useWakeLock` `hook`

```ts
useWakeLock() => { active: () => boolean; supported: () => boolean; request: () => Promise<boolean>; release: () => Promise<void> }
```

Keep the screen awake — video, navigation, recipe steps. Lowers to `isIdleTimerDisabled` on iOS and `FLAG_KEEP_SCREEN_ON` on Android. The WEB arm carries a normalization the native ones do not need: a `WakeLockSentinel` is released by the browser whenever the document hides and is NOT reacquired, while the native flag survives backgrounding — so the hook listens for the sentinel's `release` event and re-acquires on `visibilitychange` unless the caller explicitly released. Without both halves the same call leaves the screen sleeping on web and lit on native.

**Example**

```tsx
const wake = useWakeLock()
onMount(() => { void wake.request() })
<Show when={() => wake.active()}><Badge>Screen stays on</Badge></Show>
```

**Common mistakes**

- Assuming a lock survives a tab switch by itself — on the web it does not; this hook re-acquires for you, but a hand-rolled `navigator.wakeLock.request` will silently stop holding.
- Treating a rejected request as an error — low battery and background tabs both refuse, so `request()` resolves `false` rather than throwing.
- `active` and `supported` are accessors — call them.
- Holding a lock for the page rather than the view that needs it — the lock releases on scope disposal, so acquire it in the component that owns the awake-screen requirement.

**See also:** `useAppState` · `useDocumentVisibility`

---

### `useBluetooth` `hook`

```ts
useBluetooth() => { supported: () => boolean; scanning: () => boolean; devices: () => BluetoothDevice[]; error: () => string; scan: () => void; stopScan: () => void }
```

Bluetooth DISCOVERY only, on all three targets — Web Bluetooth, CoreBluetooth, and the Android adapter. GATT (connect / read / write a characteristic) is deliberately out of scope: it is where the three platforms stop resembling each other, and a surface that only half-crosses is worse than one that states what it covers. `devices` is FIRST-SEEN order deduped by id, asserted on every target rather than inherited from whatever the platform hands back.

**Example**

```tsx
const bt = useBluetooth()
<Show when={() => bt.supported()}>
  <Button onClick={() => bt.scan()}>Scan</Button>
  <For each={bt.devices()} by={(d) => d.id}>{(d) => <Text>{d.name}</Text>}</For>
</Show>
```

**Common mistakes**

- Expecting a connect/read/write surface — this is discovery only; use `useNativeModule` for GATT, which is genuinely platform-shaped.
- Calling `scan()` without checking `supported()` — it sets `error` and returns rather than throwing, so a missing check reads as a silently empty list.
- Assuming scanning stops on its own — BLE peripherals advertise continuously; call `stopScan()` or let scope disposal do it, or the radio stays on.

**See also:** `useNativeModule` · `usePermissions`

---

### `useIntersection` `hook`

```ts
useIntersection(getEl: () => HTMLElement | null, options?: IntersectionObserverInit) => () => IntersectionObserverEntry | null
```

IntersectionObserver as a signal. On mount reads `getEl()` once and (if non-null) observes it, writing the latest entry into a signal it returns. Auto-disconnects on unmount. Returns `null` until the observer first fires.

**Example**

```tsx
let el!: HTMLElement
const entry = useIntersection(() => el)
<div ref={(e) => (el = e)}>{() => entry()?.isIntersecting ? 'visible' : 'hidden'}</div>
```

**Common mistakes**

- `getEl()` is read ONCE in `onMount` — the element is not tracked reactively, so an element that mounts LATER or changes identity will not be observed. Ensure the ref is set before mount.
- Reading the accessor before the first observation — it is `null` until the observer fires; guard with `entry()?.`.

**See also:** `useElementSize` · `useInfiniteScroll`

---

### `usePrevious` `hook`

```ts
usePrevious<T>(getter: () => T) => () => T | undefined
```

Track the previous value of a reactive read. Runs an `effect` over `getter()`; returns an accessor for the value from BEFORE the last change (`undefined` until the getter changes once). On native it lowers to an optional state that the SwiftUI two-argument .onChange(of:) (or a keyed LaunchedEffect plus a remembered snapshot on Android) sets to the old value on each change; it starts nil/null, as the web accessor starts undefined. The source must be an expression-body getter.

**Example**

```tsx
const count = signal(0)
const prev = usePrevious(() => count())
// after count.set(5): prev() === 0
```

**Common mistakes**

- Passing a plain value instead of a getter — `usePrevious(count())` snapshots once; pass `() => count()` so the effect tracks the signal.
- Reading `prev()` on first render — it is `undefined` until the tracked value changes at least once.

**See also:** `useLatest` · `useUpdateEffect`

---

### `useWindowResize` `hook`

```ts
useWindowResize(options?: { debounceMs?: number }) => () => { width: number; height: number }
```

Reactive window size accessor (default debounce 200ms). Seeded from `window.innerWidth/Height` (`{ width: 0, height: 0 }` on the server); a debounced `resize` listener updates it (listener + pending timer cleaned up on unmount).

**Example**

```tsx
const size = useWindowResize()
<div>{() => size().width + '×' + size().height}</div>
```

**Common mistakes**

- Showing a value that was read once at setup (`const wide = size().width > 800`) — it does not follow a resize, and on a page the server rendered it is a hydration mismatch. Read it in the JSX, or through a function (`const wide = () => size().width > 800`).
- Returns an accessor — call `size()`.

**See also:** `useElementSize` · `useWindowScroll` · `useBreakpoint`

---

### `useInterval` `hook`

```ts
useInterval(callback: () => void, delay: number | null | (() => number | null)) => void
```

Declarative `setInterval`. A number sets a fixed interval, `null` PAUSES, and a getter `() => number | null` makes the delay REACTIVE (an effect restarts/pauses the timer when the returned value changes). Auto-cleared on unmount. Returns nothing.

**Example**

```tsx
const paused = signal(false)
useInterval(() => tick(), () => paused() ? null : 1000)
```

**Common mistakes**

- Passing `delay: 0` expecting a pause — use `null` to pause; `0` runs as fast as the event loop allows.
- Expecting a NUMBER delay to react to a signal — only the getter form (`() => number | null`) is reactive; a plain number is read once at setup.
- Relying on a fresh `callback` per render — the callback is captured once (Pyreon bodies run once); read reactive values INSIDE the callback.

**See also:** `useTimeout` · `useIdle`

---

### `useTimeout` `hook`

```ts
useTimeout(callback: () => void, delay: number | null) => { reset: () => void; clear: () => void }
```

Declarative `setTimeout` that STARTS immediately at setup (fires once after `delay`ms unless `delay` is `null`). Returns `reset` (restart with the original delay) / `clear` (stop). Auto-cleared on unmount.

**Example**

```tsx
const t = useTimeout(() => hideToast(), 3000)
<div onMouseEnter={t.clear} onMouseLeave={t.reset}>…</div>
```

**Common mistakes**

- Expecting it to be lazy — it fires ON MOUNT automatically; pass `delay: null` to disable, or call `clear()`.
- `callback` and `delay` are captured once at setup — `reset()` reuses the original delay; there is no way to change the delay after creation.

**See also:** `useInterval` · `useDebouncedValue`

---

### `useDebouncedCallback` `hook`

```ts
useDebouncedCallback<T extends (...args: any[]) => any>(callback: T, delay: number) => T & { cancel: () => void; flush: () => void }
```

Returns a debounced wrapper that resets a timer on each call and invokes `callback` after `delay`ms of quiet, plus `.cancel()` (drop the pending call) and `.flush()` (invoke now with the last args). Pending timer auto-cancelled on unmount.

**Example**

```tsx
const onSearch = useDebouncedCallback((q: string) => fetchResults(q), 300)
<input onInput={(e) => onSearch(e.target.value)} />
```

**Common mistakes**

- Relying on the "always latest callback" behavior the JSDoc claims — the callback is captured ONCE at setup (Pyreon component bodies run once), so read reactive values INSIDE the callback rather than expecting a new callback identity to take effect.
- Re-creating it per render in a loop — define it once at component setup; a fresh debouncer per call resets the timer every time.

**See also:** `useThrottledCallback` · `useDebouncedValue`

---

### `useThrottledCallback` `hook`

```ts
useThrottledCallback<T extends (...args: any[]) => any>(callback: T, delay: number) => T & { cancel: () => void }
```

Returns a throttled wrapper (rate-limited to once per `delay`ms; leading + trailing edge, latest-args) with a `.cancel()` method. Auto-cancelled on unmount. Use over debounce when you want steady updates during a continuous stream (scroll, drag).

**Example**

```tsx
const onScroll = useThrottledCallback(() => updateParallax(), 16)
```

**Common mistakes**

- Same "latest callback" caveat as `useDebouncedCallback` — the callback is captured once; read reactive values inside it.
- Reaching for throttle when you want the value to settle AFTER the burst — that is debounce (`useDebouncedCallback`); throttle fires DURING the burst at a fixed rate.

**See also:** `useDebouncedCallback`

---

### `useLatest` `hook`

```ts
useLatest<T>(value: T) => { readonly current: T }
```

Wraps `value` in a mutable `{ current }` ref object. Does NOT auto-update — it captures once (Pyreon bodies run once); the caller must update `.current` manually or pass a reactive getter as the value.

**Example**

```tsx
const latest = useLatest(props.onSave)
// later, in a stale-closure-prone callback: latest.current?.()
```

**Common mistakes**

- Expecting `.current` to auto-track a signal — it is set once from the argument. To keep it fresh, assign `latest.current = …` in an effect, or store a getter and call `latest.current()`.

**See also:** `usePrevious`

---

### `useKeyboard` `hook`

```ts
useKeyboard(key: string, handler: (event: KeyboardEvent) => void, options?: { event?: 'keydown' | 'keyup'; target?: EventTarget }) => void
```

Registers a `keydown` (or `keyup`) listener on `options.target` (default `document`) that fires `handler` only when `event.key === key`. Auto-removed on unmount. For app-wide shortcuts with modifiers, prefer `@pyreon/hotkeys`. On native it lowers to the same hardware-keyboard binding as `useHotkey` (SwiftUI `.keyboardShortcut`, a Compose key handler); the key must be a literal, the handler inline, and a native binding fires only when the key is pressed with no modifier. `event: keyup`, `target` and an uppercase letter (Shift+letter on the web) are named warnings that drop the binding.

**Example**

```tsx
useKeyboard('Escape', () => closeModal())
```

**Common mistakes**

- Expecting modifier handling — it matches `event.key` EXACTLY (no Cmd/Ctrl/Shift logic); use `@pyreon/hotkeys` for chords.
- `options` (event / target) is read once at setup — a later change to the target is not re-bound.

**See also:** `useEventListener` · `useClickOutside`

---

### `useScrollLock` `hook`

```ts
useScrollLock() => { lock: () => void; unlock: () => void }
```

Lock/unlock body scroll (sets `document.body.style.overflow = "hidden"`). Uses a MODULE-LEVEL reference count so concurrent locks (nested modals) compose — the saved overflow restores only when the last lock releases. SSR-safe (both no-op on the server); an unmount while still locked auto-unlocks.

**Example**

```tsx
const { lock, unlock } = useScrollLock()
onMount(() => { lock(); return unlock })
```

**Common mistakes**

- Expecting one instance to NEST — a per-instance `isLocked` guard makes repeat `lock()`/`unlock()` calls no-ops, so one instance holds at most ONE refcount unit (an extra `unlock()` can never release another component's lock); use a separate `useScrollLock()` per independently-lifecycled lock.
- Setting `body { overflow }` yourself while a lock is active — the hook restores the value captured at the 0→1 transition, clobbering your change on release.

**See also:** `useDialog` · `useClickOutside`

---

### `useHaptics` `hook`

```ts
useHaptics() => { impact: (style?: 'light' | 'medium' | 'heavy' | 'soft' | 'rigid') => void; notification: (type: 'success' | 'warning' | 'error') => void; selection: () => void }
```

Imperative haptic feedback. Fire-and-forget methods that call `navigator.vibrate` on web (mapped patterns) and lower to native `PyreonHaptics` under PMTC. `impact` defaults to `medium`.

**Example**

```tsx
const haptics = useHaptics()
<button onClick={() => { haptics.impact('light'); submit() }}>Pay</button>
```

**Common mistakes**

- Expecting feedback on desktop / unsupported browsers — it silently no-ops when `navigator.vibrate` is absent (iOS Safari has no web vibrate); the real device feedback comes from the native PMTC target.

**See also:** `useShare` · `useNotifications`

---

### `useShare` `hook`

```ts
useShare() => { text: (text: string) => void; url: (url: string) => void; textUrl: (text: string, url: string) => void; canShare: () => boolean }
```

Imperative Web Share API wrapper (lowers to native `PyreonShare` under PMTC). `canShare()` feature-detects `navigator.share`; the share methods no-op where it is unavailable.

**Example**

```tsx
const share = useShare()
<Show when={() => share.canShare()}>
  <button onClick={() => share.url(location.href)}>Share</button>
</Show>
```

**Common mistakes**

- Expecting to detect a user CANCEL — the rejection from `navigator.share` is swallowed (no promise is returned), so a cancelled share surfaces nothing. Gate the button on `canShare()` and treat the call as fire-and-forget.

**See also:** `useHaptics` · `useLinking`

---

### `useLinking` `hook`

```ts
useLinking() => { openUrl: (url: string, options?: { schemes?: readonly string[] }) => void }
```

Imperative external-link opener. `openUrl` calls `window.open(url, "_blank", "noopener,noreferrer")` on web and lowers to native `PyreonLinking` under PMTC. It opens `http:`, `https:`, `mailto:`, `tel:` and `sms:` URLs on every platform (and, on web, relative paths); any other URL is not opened. `schemes` names more schemes for one call (`openUrl("myapp://orders/42", { schemes: ["myapp"] })`: no colon, any case), the same on web, iOS and Android; `javascript:`, `data:`, `file:`, `content:` and `intent:` are never opened. SSR-safe.

**Example**

```tsx
const { openUrl } = useLinking()
<button onClick={() => openUrl('https://pyreon.dev')}>Docs</button>
<button onClick={() => openUrl('myapp://orders/42', { schemes: ['myapp'] })}>Open the app</button>
```

**Common mistakes**

- Writing the colon in `schemes` — `{ schemes: ['myapp:'] }` matches nothing; write `['myapp']`.
- Expecting configurable target/features — it always opens a new tab with `noopener,noreferrer` hard-coded. For in-app navigation use `@pyreon/router`, not this.

**See also:** `useShare`

---

### `useNotifications` `hook`

```ts
useNotifications() => { requestPermission: () => void; notify: (title: string, body: string) => void }
```

Imperative LOCAL notifications (Web Notifications API; lowers to native `PyreonNotifications` under PMTC). `notify` auto-requests permission on first use; `requestPermission` prompts ahead of time.

**Example**

```tsx
const notifications = useNotifications()
onMount(() => notifications.requestPermission())
notifications.notify('Done', 'Your export is ready')
```

**Common mistakes**

- Expecting `notify` to appear synchronously on first call — when permission is undecided it requests first and posts only AFTER the async grant (or never, if denied). Call `requestPermission()` ahead of time for immediate notifications.
- These are LOCAL notifications only — not push; there is no server/remote delivery.

**See also:** `useHaptics`

---

### `useFilePicker` `hook`

```ts
useFilePicker() => { pick: (accept?: readonly string[]) => Promise<string | null>; supported: () => boolean }
```

Pick a document/file from the device — UIDocumentPickerViewController (iOS), the Storage Access Framework `OpenDocument` (Android), a hidden file input (web). The document sibling of `useImagePicker` (any file — a PDF, a `.csv`, a `.zip` — not just photos), and the THIRD async-result hook: `pick()` returns a `Promise<string | null>` you `await`, resolving a URI string or `null` when the user cancels; it never rejects. `pick(accept)` limits the choice in the `<input accept>` vocabulary — MIME types (`application/pdf`), wildcards (`image/*`), extensions (`.csv`) — mapped to UTTypes on iOS and MIME types on Android; an entry a platform cannot resolve widens that pick to any file rather than hiding the one the user wants. Under PMTC the async-await lowering wraps the awaiting handler in a Swift `Task { … }` / Kotlin `pyreonAsyncScope.launch { … }`. Requires NO storage permission on either native platform — both system pickers run out of process and hand back only the chosen document, so there is no iOS entitlement and no Android runtime permission. Saving/exporting a file is a separate native flow and is intentionally out of scope (tracked follow-up).

**Example**

```tsx
const files = useFilePicker()
const status = signal<'idle' | 'picked' | 'cancelled'>('idle')

<button onClick={async () => {
  const uri = await files.pick(['application/pdf', '.csv'])
  status.set(uri === null ? 'cancelled' : 'picked')
}}>Pick a PDF or CSV</button>
```

**Common mistakes**

- Treating `accept` as a security boundary. It is a hint to the picker: a platform that cannot resolve an entry widens to any file, and a user can rename a file. Validate the type of what you read.
- Testing the result for TRUTHINESS (`uri ? … : …`) instead of comparing to null (`uri === null`). JS truthiness is not a native Bool — the explicit null comparison is what PMTC lowers to `uri == nil` (Swift) / `uri == null` (Kotlin), and it is also correct on the web.
- Calling `files.pick()` WITHOUT `await` inside a plain (non-async) handler — it returns a `Promise<string | null>`, not a URI. Mark the handler `async` and `await` it (PMTC wraps that async handler in a native `Task`/coroutine scope; a sync action slot cannot await).
- Reaching for `useFilePicker` when you specifically want a PHOTO. Use `useImagePicker` — it opens the photo picker (`PHPickerViewController` / `PickVisualMedia`), which is a better UX for images than the general document browser.
- Treating the returned URI as a stable, persistable path. It is an opaque, platform-shaped, EPHEMERAL handle — a `file://` temp copy on iOS, a `content://` URI on Android, a `blob:` object URL on the web. Read it or upload it promptly; do not store it and expect it to resolve later.
- Requesting a storage permission before calling `pick()`. Neither platform needs one — asking is a policy liability (App Store / Play review scrutiny) for zero benefit, and is exactly what the out-of-process pickers exist to avoid.
- Expecting `pick()` to also SAVE/write a file. It only opens (reads) a document; writing/exporting is a separate native flow (iOS export picker, Android `CreateDocument` + a write step) and a tracked follow-up.

**See also:** `useImagePicker` · `useShare`

---

### `useImagePicker` `hook`

```ts
useImagePicker() => { pick: () => Promise<string | null>; supported: () => boolean }
```

Pick an image from the device's photo library — PHPickerViewController (iOS), the Android Photo Picker (`PickVisualMedia`), a hidden file input (web). The SECOND async-result hook (after `useBiometrics`): `pick()` returns a `Promise<string | null>` you `await`, resolving a URI string or `null` when the user cancels; it never rejects. Under PMTC the async-await lowering wraps the awaiting handler in a Swift `Task { … }` / Kotlin `pyreonAsyncScope.launch { … }`. Requires NO photo-library permission on either native platform — both system pickers run out of process and hand back only the chosen asset, so there is no Info.plist usage description and no Android runtime permission to request.

**Example**

```tsx
const picker = useImagePicker()
const status = signal<'idle' | 'picked' | 'cancelled'>('idle')

<button onClick={async () => {
  const uri = await picker.pick()
  status.set(uri === null ? 'cancelled' : 'picked')
}}>Pick a photo</button>
```

**Common mistakes**

- Testing the result for TRUTHINESS (`uri ? … : …`) instead of comparing to null (`uri === null`). JS truthiness is not a native Bool — the explicit null comparison is what PMTC lowers to `uri == nil` (Swift) / `uri == null` (Kotlin), and it is also correct on the web (an empty-string URI is not a cancellation).
- Calling `picker.pick()` WITHOUT `await` inside a plain (non-async) handler — it returns a `Promise<string | null>`, not a URI. Mark the handler `async` and `await` it (PMTC wraps that async handler in a native `Task`/coroutine scope; a sync action slot cannot await).
- Treating the returned URI as a stable, persistable path. It is an opaque, platform-shaped, EPHEMERAL handle — a `file://` temp copy on iOS, a `content://` URI on Android, a `blob:` object URL on the web. Hand it to an image view or an upload; do not store it and expect it to resolve later.
- Requesting a photo-library permission before calling `pick()`. Neither platform needs one — asking for it is a policy liability (App Store / Play review scrutiny) for zero benefit, and is exactly what the out-of-process pickers exist to avoid.
- Expecting a cancellation to reject. It resolves `null`, so a `try/catch` around `pick()` will never see the cancel path — branch on the result instead.
- Forgetting to revoke the web object URL when picking repeatedly in a long-lived view. The web fallback returns `URL.createObjectURL(file)`; call `URL.revokeObjectURL(uri)` once the image is no longer displayed if you pick many times, or the blobs accumulate for the page lifetime.

**See also:** `useBiometrics` · `useShare` · `fileFromUri`

---

### `fileFromUri` `function`

```ts
fileFromUri(uri: string, options?: { name?: string; type?: string }) => Promise<File>
```

Turn the URI a picker or the camera resolved into a file a request can send. A URI is a HANDLE, not the file: passing it straight into a request body sends the URI's text on every platform. Web: the picker's own `File` (real name and type) when the URI came from `useImagePicker` / `useFilePicker` / `useCamera`, else the bytes read through `fetch` (`blob:`, `data:`, same-origin). Under PMTC it lowers to `PyreonUploadFile.from` (Android reads through the app's `ContentResolver`), and a `@pyreon/http` request carrying it in `multipart` or as its `body` STREAMS the file from disk when sent — a large video is never read into memory. Rejects when the URI cannot be read.

**Example**

```tsx
const picker = useImagePicker()
const uploadAvatar = api.endpoint('POST /me/avatar')

const change = async () => {
  const uri = await picker.pick()
  if (uri === null) return
  await uploadAvatar({ multipart: { avatar: await fileFromUri(uri, { name: 'avatar.jpg' }), caption: caption() } })
}
```

**Common mistakes**

- Putting the picker URI itself in the body (`multipart: { avatar: uri }`). That sends the URI as a TEXT part on every platform — the server receives a path string, not the image.
- Calling it without `await`. On the web it returns a Promise, and a Promise in a body is sent as `[object Promise]`; PMTC names the unawaited call instead of lowering it.
- Relying on the default filename. A native picker hands back a temporary copy whose name is not always the original (an iOS photo arrives as a UUID-named `.jpg`), so pass `name` when the server cares — that is what makes every platform send the same part.
- Resolving the file long before the request. It is a handle to an ephemeral picker copy; resolve and send it in the same handler.

**See also:** `useImagePicker` · `useFilePicker` · `useCamera`

---

### `useBiometrics` `hook`

```ts
useBiometrics() => { authenticate: (reason: string) => Promise<boolean>; supported: () => boolean }
```

A biometric authentication gate — Face ID / Touch ID (iOS `LAContext`), BiometricPrompt (Android), feature-detected on the web. The FIRST @pyreon/hooks service with an ASYNC RESULT: `authenticate(reason)` returns a `Promise<boolean>` you `await`. Under PMTC this lowers to the native biometric APIs, and the async-await lowering wraps the awaiting handler in a Swift `Task { … }` / Kotlin `pyreonAsyncScope.launch { … }`. WEB v1: a real assertion is a WebAuthn ceremony (needs a server-issued challenge + a registered credential), so the web `authenticate` resolves `false` and `supported` feature-detects `window.PublicKeyCredential` — native is the primary target.

**Example**

```tsx
const bio = useBiometrics()
const status = signal<'idle' | 'unlocked' | 'denied'>('idle')

<button onClick={async () => {
  const ok = await bio.authenticate('Unlock your vault')
  status.set(ok ? 'unlocked' : 'denied')
}}>Unlock</button>
```

**Common mistakes**

- Calling `bio.authenticate(...)` WITHOUT `await` inside a plain (non-async) handler — it returns a `Promise<boolean>`, not a boolean, so the gate never applies. Mark the handler `async` and `await` the result (PMTC wraps that async handler in a native `Task`/coroutine scope).
- Expecting the WEB `authenticate` to actually authenticate — v1 resolves `false` (a real WebAuthn assertion needs a server challenge + a registered credential, out of scope for a client-only hook). For web biometric auth drive the WebAuthn API with your backend; the native paths (Face ID / Touch ID / BiometricPrompt) are the real gate.
- Treating a `false` result as an error — `authenticate` never rejects; failure, cancellation, and an unavailable / unenrolled device all resolve `false`. Branch on the boolean, do not wrap it in `try/catch`.
- An Android host that is a plain `ComponentActivity`, or a build without `androidx.biometric:biometric` — BiometricPrompt needs a `FragmentActivity` (the scaffold's `MainActivity` is one) and the library on the classpath. Without the activity, `authenticate` resolves `false` and logs why; without the library the app does not compile.

**See also:** `useNotifications` · `useShare`

---

### `useGeolocation` `hook`

```ts
(options?: { enableHighAccuracy?: boolean; timeout?: number; maximumAge?: number }) => { latitude: () => number | null; longitude: () => number | null; accuracy: () => number | null; error: () => string | undefined; isTracking: () => boolean; start(): void; stop(): void }
```

Reactive device position, shared across web / iOS / Android — the web half of the hook PMTC has always lowered natively to `PyreonGeolocation`. Returned fields are accessors: `geo.latitude()` in JSX, an effect or a computed follows the position, as the native `@Observable`/`mutableStateOf` container does, and field NAMES mirror the native container exactly so one shared `.tsx` reads the same members on all three targets. `start()` begins `navigator.geolocation.watchPosition`; `stop()` clears it and also runs automatically on unmount. The options work on all three; the defaults (`timeout` 10 s, `maximumAge` 0) are the browser's, and an option left out keeps the behaviour of iOS or Android: no timeout, and no check of how old a position is. On Android the app asks for the location permission itself; without it `start()` sets `error`. For iOS and Android an option is a constant or a prop.

**Example**

```tsx
const geo = useGeolocation({ enableHighAccuracy: true })
<Stack>
  <span>{geo.latitude() ?? 'no fix yet'}</span>
  <Button onPress={() => geo.start()}>Locate</Button>
</Stack>
```

**Common mistakes**

- Passing a signal as an option (`useGeolocation({ timeout: ms() })`) in code that also compiles for iOS or Android — the options are read once, before the screen exists, so the native build stops; pass a constant or a prop
- Reading `geo.latitude()` in the component body — it runs once, before the first fix, so the value stays `null`; read it inside JSX or an effect
- Forgetting `stop()` is idempotent by design — calling it before `start()`, or twice, is always safe (it also runs automatically on unmount)

**See also:** `useMap` · `useWebSocket` · `useOnline`

---

### `useMap` `hook`

```ts
(options?: { camera?: PyreonMapCamera; markers?: PyreonMapMarker[] }) => { camera: () => PyreonMapCamera; markers: () => PyreonMapMarker[]; selectedMarkerId: () => string | null; selectedMarker: () => PyreonMapMarker | null; setCamera(c): void; moveTo(lat, lng, zoom?): void; setMarkers(m[]): void; addMarker(m): void; removeMarker(id): void; selectMarker(id): void }
```

Map STATE — camera, markers, selection — shared across web / iOS / Android, mirroring the native `PyreonMapState` container field-for-field. Deliberately NOT a renderer: the actual drawing is MapKit / the Android Maps SDK natively, and on web this hook imposes no mapping-library choice — feed `map.camera()`/`map.markers()` to Leaflet, MapLibre, Google Maps, or a plain `<svg>`. Semantics worth knowing: `addMarker` UPSERTS by id and preserves the existing list position; `removeMarker` clears the selection if the removed marker was selected; `moveTo` keeps the CURRENT zoom when `zoom` is omitted; `selectedMarker` is DERIVED from `selectedMarkerId`, never stored separately. There is no `error` field by design — the container performs no I/O and cannot fail. For iOS and Android the `camera` and `markers` options are written out in the call or as a constant of the file; add markers from data with `addMarker` in `onMount`.

**Example**

```tsx
const map = useMap()
map.setCamera({ latitude: 51.5, longitude: -0.12, zoom: 12 })
map.addMarker({ id: 'a', latitude: 51.5, longitude: -0.12, title: 'Here' })
<Show when={() => map.selectedMarker()}>{(m) => <span>{m.title}</span>}</Show>
```

**Common mistakes**

- Expecting this hook to render a map — it is pure state; wire `map.camera()`/`map.markers()` into your mapping library of choice (or MapKit/Android Maps natively)
- Calling `moveTo(lat, lng, 0)` to reset zoom — `0` is a valid zoom value, not "unset"; omit the third argument entirely to keep the current zoom
- Expecting an `error` field — none exists on any target; the container never performs I/O

**See also:** `useGeolocation` · `MapView`

---

### `MapView` `component`

```ts
(props: { map: UseMapResult; height?: number }) => VNode
```

The renderer for a `useMap()` state: the camera and the markers, with the selection bound both ways. iOS lowers it to `PyreonMapView`, a SwiftUI `Map` (MapKit, iOS 17, no API key) whose pins are the markers — tapping one selects it in the state, and `map.selectMarker(id)` selects it on the map. The web renders an OpenStreetMap embed (no key, no mapping library) centred on the camera and pinned at the selected marker (or the first; the embed shows one pin), plus the markers as buttons that select. Android has no renderer yet: the compiler names it and lowers it to an empty box of the same height. `height` (default 240) must be a static number on native.

**Example**

```tsx
const map = useMap()
onMount(() => {
  map.setCamera({ latitude: 50.0875, longitude: 14.4213, zoom: 13 })
  map.addMarker({ id: 'castle', latitude: 50.0911, longitude: 14.4016, title: 'Prague Castle' })
})
<MapView map={map} height={320} />
<Text>Selected: {map.selectedMarkerId() ?? 'none'}</Text>
```

**Common mistakes**

- Expecting a map on Android — there is no renderer there yet; the compiler warns and lowers it to an empty box
- Passing a non-literal `height` — native reads it at compile time and falls back to 240

**See also:** `useMap`

---

### `useWebSocket` `hook`

```ts
(url: string, options?: { autoConnect?: boolean; maxMessages?: number }) => { lastMessage: () => string | null; messages: () => string[]; isConnected: () => boolean; error: () => string | undefined; connect(): void; send(text): void; close(): void }
```

A live TEXT socket, shared across web / iOS / Android, mirroring the native `PyreonWebSocket` container field-for-field (it connects on mount on every target; `autoConnect: false` leaves that to your own `connect()`). Fields are accessors: read `ws.isConnected()` inside JSX or an effect. HONEST LIMITS matching the native container exactly: TEXT frames only (a binary frame is silently ignored — the native side can never produce one); no automatic reconnect/backoff on any target; `messages` grows WITHOUT BOUND unless you pass `maxMessages`, which keeps the newest ones. `error` is a rendered STRING (not an `Error`) to match what the native optional-interpolation can produce.

**Example**

```tsx
const ws = useWebSocket('wss://example.com/chat', { maxMessages: 200 })
<Show when={() => ws.isConnected()}><span>{ws.lastMessage()}</span></Show>
<Button onPress={() => ws.send('ping')}>Ping</Button>
```

**Common mistakes**

- Sending a binary payload (`ArrayBuffer`/`Blob`) — `send()` is TEXT-only; a binary frame received from the server is silently ignored rather than stringified
- Rendering `ws.messages()` of a long-lived feed without `maxMessages` — it grows without bound on every target
- Expecting automatic reconnect after a drop — none exists on web OR native; wire your own retry against `ws.error()`/`ws.isConnected()`

**See also:** `useFetch` · `useOnline`

---

### `useAuth` `hook`

```ts
<User>() => { status: () => "signedOut" | "signingIn" | "signedIn" | "error"; user: () => User | null; error: () => string | undefined; isAuthenticated: () => boolean; pending: () => boolean; beginSignIn(): void; signInSucceeded(user): void; signInFailed(failure): void; signOut(): void }
```

The device-proven auth-STATE container, shared across web / iOS / Android — mirrors the native `PyreonAuth<User>` field-for-field, including the exact `status` string spellings (`"signedOut"`/`"signingIn"`/`"signedIn"`/`"error"`) so `<Text>{auth.status()}</Text>` renders identically on all three targets. Pure state machine — no I/O, no platform edge: the sign-in MECHANISM (an OAuth redirect, a POST, a biometric unlock) lives in your own code and drives the container through its explicit transitions. Non-obvious transition rules, each mirroring the native container line-for-line: `beginSignIn` keeps the PRIOR `user` (a token refresh while signed in must not blank the UI); `signInFailed` also keeps `user` (a failed refresh keeps the existing session visible); `signInSucceeded`/`beginSignIn`/`signOut` all clear `error`. Compose token persistence with `useSecureStorage` (store on `signInSucceeded`, clear on `signOut`).

**Example**

```tsx
const auth = useAuth<{ id: string; name: string }>()
const signIn = async () => {
  auth.beginSignIn()
  try {
    const user = await api.login()
    auth.signInSucceeded(user)
  } catch (err) {
    auth.signInFailed(err)
  }
}
<Show when={() => auth.isAuthenticated()}><span>{() => `Hi ${auth.user()?.name}`}</span></Show>
```

**Common mistakes**

- Assuming `user` is `null` while `status() === "signingIn"` — it is not; a token refresh keeps the PRIOR user visible so the UI does not blank during re-auth
- Treating `status() === "error"` as terminal — `error` can also be set with `user` still populated (a failed refresh); check `isAuthenticated` for "does the app have a usable session", not the absence of an error
- Reimplementing session persistence by hand — pair `signInSucceeded`/`signOut` with `useSecureStorage`, not `useStorage` (plaintext) or a module-level variable (lost on reload)

**See also:** `useSecureStorage` · `useBiometrics`

---

### `usePush` `hook`

```ts
() => { token: () => string | null; lastNotification: () => PyreonPushNotification | null; notifications: () => PyreonPushNotification[]; isAuthorized: () => boolean; isRegistered: () => boolean; error: () => string | undefined; tokenReceived(t): void; notificationReceived(n): void; authorize(ok): void; fail(err): void; start(register: (handlers: PyreonPushHandlers) => () => void): void; stop(): void }
```

Push-notification STATE + INJECTED REGISTRATION, shared across web / iOS / Android, mirroring the native `PyreonPushNotifications` container. The device token cannot arrive through anything the container owns — natively it lands in the AppDelegate/FirebaseMessagingService, on web it comes out of a service-worker `PushManager.subscribe()` flow your app orchestrates — so `start(register)` hands your app a set of handler thunks (`onToken`, `onAuthorization`, `onNotification`) that drive the pure transitions; your code wires the actual SDK/permission-prompt call. `start` is IDEMPOTENT (a second call while registered does not re-invoke `register`); `stop` is safe when never started and safe to call twice. The registration ENDS WITH THE COMPONENT on every target: the function that `register` returned runs once when the component is removed, or at an earlier `stop()`; a `start` after that does nothing. Transition rules to know: `tokenReceived` clears `error`; `notificationReceived`/`authorize` do NOT touch it; `fail` keeps the prior `token`/`notifications` (stale-while-error).

**Example**

```tsx
const push = usePush()
onMount(() => push.start((handlers) => {
  const onMessage = (e: MessageEvent) => handlers.onNotification(e.data)
  navigator.serviceWorker.addEventListener('message', onMessage)
  Notification.requestPermission().then((p) => handlers.onAuthorization(p === 'granted'))
  // Runs when the component is removed, or at push.stop()
  return () => navigator.serviceWorker.removeEventListener('message', onMessage)
}))
<Show when={() => push.isAuthorized()}><span>{push.lastNotification()?.title}</span></Show>
```

**Common mistakes**

- Expecting `start()` to request permission or subscribe for you — it only wires the STATE transitions; the app supplies the real SDK calls inside the `register` callback
- Calling the hook in a component that is shown only sometimes and expecting the connection to stay — it ends with that component; call it in the root component of the app and pass the result down
- Calling `start(register)` a second time expecting it to re-register — it is idempotent while already registered; call `stop()` first if you genuinely need to re-run the registration flow
- Reading `token` before `authorize(true)`/`tokenReceived` have fired — both start `null`/empty until your registration callback reports them

**See also:** `useNotifications` · `useAuth`

---

### `usePayments` `hook`

```ts
() => { products: () => PyreonProduct[]; ownedProductIds: () => ReadonlySet<string>; purchasing: () => string | null; error: () => string | undefined; owns(id): boolean; productsStarted(): PyreonProductsLoad; productsLoaded(load, products): void; productsFailed(load, failure: string): void; purchaseStarted(id): PyreonPurchase; purchaseSucceeded(purchase): void; purchaseFailed(purchase, failure: string): void; restoreStarted(): PyreonRestore; restored(restore, ids): void; restoreFailed(restore, failure: string): void; entitled(ids): void; connect(register: () => { purchase(purchase: PyreonPurchase): void; restore(restore: PyreonRestore): void }): void; connectStore(productIds: string[]): void; purchase(id): void; restore(): void }
```

In-app-purchase STATE + INJECTED STORE ACTIONS, shared across web / iOS / Android, mirroring the native `PyreonPayments` container. The purchase MECHANISM (StoreKit/Play Billing natively; Stripe/Paddle/the Payment Request API on web) is async and app-orchestrated — `connect(() => actions)` hands the container your `{ purchase, restore }` implementations, and `purchase(id)`/`restore()` start the operation and hand it to them. `purchase(id)` is a TOTAL no-op when not connected — it does not even enter the purchasing state. `connect` is idempotent (a second call while already connected is a no-op). EVERY RESULT NAMES ITS OPERATION. Three operation kinds each start with a token: `purchaseStarted(id)` returns a `PyreonPurchase`, `restoreStarted()` a `PyreonRestore`, `productsStarted()` a `PyreonProductsLoad`. `purchase(id)`/`restore()` hand the token to your action, which reports with it: `purchaseSucceeded(p)`, `purchaseFailed(p, failure)`, `restored(r, ids)`, `restoreFailed(r, failure)`, `productsLoaded(l, products)`, `productsFailed(l, failure)`; ownership no user asked for (a purchase made elsewhere, launch-time entitlements) goes to `entitled(ids)`, which changes nothing else. ONE RULE FOR ALL THREE KINDS: a result of an operation that a newer operation of the same kind superseded is dropped, except the ownership a success grants (a fact). So `purchasing` belongs to the latest purchase; an older purchase's, restore's or catalog's late failure never writes `error`, and a superseded catalog never replaces a newer one. `error` is cleared only by a new purchase starting, by the latest restore when no failure was recorded AFTER it began, by the latest catalog when the error is a catalog failure, and by a purchase success for the same product as the failed purchase that reported it (Ask to Buy: pending, then the approval; or an earlier attempt that succeeded late). A token this container did not issue (another container's; on the web also a hand-built object, since the token types are nominal and cannot be constructed there) is ignored with a `[Pyreon] usePayments.<method>` warning — in development on the web, in debug builds on iOS, on stderr in every build on Android (the runtime cannot see `BuildConfig.DEBUG`); a stale token it did issue is ignored silently. `ownedProductIds` only grows, so a refund or an expired subscription stays owned until the container is recreated. Failures are strings on the web; the native runtimes take a message too (and their own `Error`/`Throwable`). `price` is a pre-formatted STRING (the store formats it per storefront) on every target. `connectStore(productIds)` connects the PLATFORM store with no app code: on iOS it is StoreKit 2 (`Product.products(for:)` in the given order, `Product.purchase()` with verified transactions finished, ownership from `Transaction.currentEntitlements` at connect and on `restore()`, `Transaction.updates` for the container lifetime, an approval completing the purchase StoreKit left pending), proven on the iOS Simulator against a local `.storekit` configuration. Android has no Google Play Billing edge yet (testing Billing needs a Play Console account): `connectStore` sets `error` and the compiler warns. The web has no platform store: `connectStore` sets `error` and warns once in development.

**Example**

```tsx
// Your own provider. Each action reports its result WITH the operation it was handed.
// Web only as written: on iOS and Android the { purchase, restore } literal is built as the
// runtime's PyreonPaymentActions, but a handler that chains a Promise (.then / await) does not
// build there yet (#5487). Natively, use pay.connectStore([...]) or handlers that report
// through their token without waiting on a Promise.
declare const store: {
  buy(productId: string): Promise<void>
  restorePurchases(): Promise<string[]>
}

function Paywall() {
  const pay = usePayments()
  onMount(() =>
    pay.connect(() => ({
      purchase: (p) =>
        store.buy(p.productId).then(
          () => pay.purchaseSucceeded(p),
          (e: unknown) => pay.purchaseFailed(p, String(e)),
        ),
      restore: (r) =>
        store.restorePurchases().then(
          (ids) => pay.restored(r, ids),
          (e: unknown) => pay.restoreFailed(r, String(e)),
        ),
    })),
  )

  return (
    <div>
      <button onClick={() => pay.purchase('pro')}>{pay.purchasing() === 'pro' ? 'Buying…' : 'Buy Pro'}</button>
      <button onClick={() => pay.restore()}>Restore purchases</button>
      <p>{pay.owns('pro') ? 'Pro unlocked' : pay.error()}</p>
    </div>
  )
}

// The platform store (StoreKit 2 on iOS) needs no actions: pay.connectStore(['pro', 'coins'])
```

**Common mistakes**

- Calling `purchase(id)` before `connect(() => actions)` — it is a total no-op (does not even set `purchasing`) rather than an error, so a missing `connect()` call silently does nothing
- Passing the actions object to `connect` — it takes a REGISTER function, `connect(() => ({ purchase, restore }))`, called once
- Reporting a result without its operation — `purchaseSucceeded`/`purchaseFailed` take the `PyreonPurchase` your `purchase` action was handed, `restored`/`restoreFailed` the `PyreonRestore`, and `productsLoaded`/`productsFailed` the `PyreonProductsLoad` from `productsStarted()`; that is how a late result of a superseded operation is kept from ending a newer purchase or overwriting its error
- Reporting with a token from another `usePayments()`, or (on the web) a hand-built object — the result is ignored with a warning; report with the token your action was handed. Shared source cannot construct a token on any target; native app code can reach the internal constructors (the runtime compiles into the app module), and such a token belongs to no container, so it is ignored the same way
- Reporting a restore failure through `purchaseFailed` — use `restoreFailed(r, failure)`, which records the failure without touching a purchase in flight
- Applying launch-time or elsewhere-made ownership with `restored` — use `entitled(ids)`; it only adds ownership, so it cannot clear the failure of a purchase made while it ran (#5080)
- Expecting a refund or an expired subscription to drop ownership — `ownedProductIds` only grows; recreate the container to re-read entitlements
- Carrying `price` as a number and formatting it yourself — it is already a localized, pre-formatted string on every target; reformatting risks disagreeing with the storefront
- Expecting `connectStore` to work on Android or the web — it is StoreKit 2 on iOS only; Android reports the missing Play Billing edge in `error` (and the compiler warns), the web reports that it has no platform store. Wire those targets through `connect(() => actions)`
- Calling `connectStore` after `connect(() => actions)` (or the reverse) — both are idempotent connects, so the second one is a no-op

**See also:** `useAuth` · `useSecureStorage` · `useBackgroundTasks`

---

### `useBackgroundTasks` `hook`

```ts
() => { runs: () => number; lastRun: () => string; isScheduled(name: string): boolean; schedule(name: string, run: () => void): void; schedulePeriodic(name: string, everyMinutes: number, run: () => void): void; cancel(name: string): void }
```

Named deferred work from one shared source, run by each platform's own mechanism. Android: WorkManager (unique one-off / periodic work per name; the worker runs the handler on the main thread, so a task survives the app leaving the foreground, and a run with no mounted owner is retried). iOS: in-process (the main queue for `schedule`, a run-loop timer for `schedulePeriodic`) while the scheduling screen is shown, cancelled when it goes away; BGTaskScheduler is not used, and the compiler says so with a named warning. Web: idle time (`requestIdleCallback`, else a 0 ms timer) and `setInterval` while the page is open, with a one-time dev warning that the web has no background execution. On every target scheduling a name again replaces it, `schedulePeriodic` clamps to WorkManager's 15-minute floor, `isScheduled(name)` is reactive, and `runs` / `lastRun` count completed runs in this session.

**Example**

```tsx
const bg = useBackgroundTasks()
const synced = signal(0)

<Button onPress={() => bg.schedule('sync', () => synced.set(synced() + 1))}>Sync later</Button>
<Button onPress={() => bg.schedulePeriodic('refresh', 15, () => refresh())}>Refresh every 15 min</Button>
<Text>Runs: {bg.runs()} (last: {bg.lastRun() === '' ? 'none' : bg.lastRun()})</Text>
```

**Common mistakes**

- Expecting a task to run with the app suspended on iOS or after the tab closes on the web — only Android (WorkManager) runs work outside the foreground; iOS and the web run it while the screen or page is shown, and both say so (a compiler warning on iOS, a dev warning on the web)
- Passing an async handler and expecting the platform to wait for it — the handler is `() => void`; the run counts as done when it returns. Start async work from it and keep its result in a signal
- Scheduling under one name from two screens and expecting both handlers to run — a name is unique on every target; the newest `schedule` replaces the earlier task
- Asking for a period under 15 minutes — every target clamps it to 15 (WorkManager's minimum), so the three agree

**See also:** `useInterval` · `usePush` · `useAppState`

---

### `useDatabase` `hook`

```ts
(options?: { perUser?: boolean }) => { insert(collection, record): boolean; get(collection, id): PyreonRecord | null; all(collection): PyreonRecord[]; delete(collection, id): boolean; find(collection, field, equals): PyreonRecord[]; count(collection): number }
```

A tiny, SYNCHRONOUS document store, shared across web / iOS / Android, mirroring the native `PyreonDatabase` container (file-backed on both native targets — records survive relaunch). The API is synchronous because the native one is (`get` returns `PyreonRecord?`, not a promise) — that rules out IndexedDB for the web half, so `localStorage` backs it: synchronous, persistent across reloads, ~5 MB per origin. This is for small app-state record sets, NOT a real database: `find` is a linear scan (as it is natively), and every `PyreonRecord.fields` value is a STRING on every target (`[String: String]` natively) — serialize numbers/dates yourself. `insert` answers `true` when the record is saved and `false` when it is not (storage full or blocked, the server, signed out); `delete` answers `true` when the record was there and is gone for good. A change that a full or blocked storage did not take can be read until the page is reloaded or the app is closed, and the next change of the collection that leaves room for it saves it too, unless another tab has saved a newer record with that id. For iOS and Android `perUser` can only be `false`: their records stay when `resetScope('user')` runs.

**Example**

```tsx
const db = useDatabase()
const saved = db.insert('notes', { id: '1', fields: { title: 'Hello', done: 'false' } })
if (!saved) toast('This note is not saved')
const notes = db.all('notes')
const open = db.find('notes', 'done', 'false')
```

**Common mistakes**

- Storing a number or boolean directly in `fields` — every value is a STRING on every target (native `[String: String]`); serialize (`String(n)`) on write, parse on read
- Expecting `get`/`find` to be async — the whole point is a SYNCHRONOUS API matching the native container; no `await`, no promise
- Using this for a real dataset — it is `localStorage`-backed (~5 MB/origin) with a linear-scan `find`, meant for small app-state record sets, not a production database
- Reading a field with a dot (`rec.fields.title`) in code that also compiles to native — `fields` is a dictionary there (`[String: String]` / `Map<String, String>`), so the dot read does not compile on iOS or Android. Read it by key with a fallback: `rec.fields['title'] ?? ''`
- Expecting `delete` to return true for an id that is not there — it returns whether a record was removed for good, on every target; there is no separate `update`, because `insert` with an existing id replaces that record
- Ignoring the answer of `insert` for data that must not be lost — `false` means that the record is gone after a reload; tell the user, or insert it again later
- Taking `true` as "kept for ever" in a private window — the browser takes the write and forgets it when the window is closed, and nothing says so

**See also:** `useSecureStorage` · `useStorage (in @pyreon/storage)`

---

### `useCrashReporter` `hook`

```ts
() => { lastCrash: () => string; hadCrash: () => boolean; recordError(message): void; breadcrumb(message): void; clear(): void; start(): void }
```

The web half of the cross-platform crash-reporter container (`PyreonCrashReporter` natively). Captures via `window.onerror` + `unhandledrejection`, persists to `localStorage` (the durable, cross-reload analogue of the native file/Keychain backing), and rehydrates the previous session's report on `start()`. `start()` installs the global-error hooks and is auto-called by the native emit on mount; on web call it once yourself (typically in `onMount`; the listeners end with the component, wherever `start()` was called) — or skip it entirely if you only use `recordError` for manual capture. `breadcrumb(message)` maintains a ring buffer capped at 32 entries, attached to the next report. The vendor transport (actually uploading a report) is app-wired via `setCrashTransport`, mirroring the native transport registry — the hook itself only captures + persists, never fakes an upload. SSR-safe: every read returns the empty state and `start()` no-ops without `window`. `lastCrash` is a JSON-encoded `CrashReport` with the same shape on every platform (`platform`, `message`, `stack`, `breadcrumbs`, `timestamp`); native reports add the build identity a release stack needs to be read: `build` (`appId`, `version`, `buildNumber`, and on Android `mappingId` — the R8 map id the minified frames name), and on iOS `image` (the executable's LC_UUID, load address, arch) plus the raw return `addresses`. `pyreon-native symbolicate <report.json> --symbols=symbols` uses those to pick the release build's retained R8 `mapping.txt` / dSYM and run `retrace` / `atos`.

**Example**

```tsx
const crash = useCrashReporter()
onMount(() => crash.start())
<Show when={() => crash.hadCrash()}>
  <Banner onDismiss={() => crash.clear()}>We're sorry — the app crashed last time.</Banner>
</Show>
// Elsewhere, in a top-level catch:
crash.recordError(String(err))
```

**Common mistakes**

- Forgetting to call `start()` on web — unlike native (auto-called by the emit), the web half needs an explicit `start()` call (typically in `onMount`) to install the global-error hooks and rehydrate
- Expecting `recordError`/`breadcrumb` to upload anywhere — capture + persist is all this hook does; wire `setCrashTransport` separately to actually send reports
- Calling `clear()` before the user has seen `hadCrash` — it wipes both the in-memory state AND the persisted entry, so the banner cannot be shown again after a reload
- Reading a native release stack as-is — R8 / an iOS release binary make it unreadable by design; keep the release build's `symbols/` directory and run `pyreon-native symbolicate` on the report (a mapping/dSYM from another build is refused, not used)

**See also:** `useOnline` · `setCrashTransport`

---

### `useAppState` `hook`

```ts
() => () => "active" | "background" | "inactive"
```

Reactive app lifecycle phase — returns an ACCESSOR (call it in a reactive scope: `state()`), mirroring the native lifecycle channels (SwiftUI `ScenePhase`/`UIApplication` notifications, Android `ProcessLifecycleOwner`) so one shared source reads the same value on web + iOS + Android. `"active"` = foreground and focused; `"inactive"` = visible but not focused (another window focused, or mid-transition); `"background"` = hidden (tab switched away, window minimized, app backgrounded). SSR-safe: reports `"active"` on the server. Driven by `visibilitychange`/`focus`/`blur` on web.

**Example**

```tsx
const state = useAppState()
// Pause a live poll while the app isn't in the foreground:
<Show when={() => state() === 'active'}><LivePoll /></Show>
```

**Common mistakes**

- Reading `useAppState()()` (calling the accessor eagerly at setup) instead of inside a reactive scope — the whole point is that JSX/`effect` re-reads it on every phase change
- Treating `"inactive"` as equivalent to `"background"` — it is not; `"inactive"` means still VISIBLE but not focused, which matters for pausing input handling without also pausing rendering

**See also:** `useOnline` · `useDocumentVisibility`

---

### `setCrashTransport` `function`

```ts
(send: ((report: string) => void) | undefined) => void
```

Register (or clear, with `undefined`) the function that actually uploads a crash report string — the app-wired vendor transport for `useCrashReporter`, mirroring the native `PyreonCrashTransportRegistry`. `useCrashReporter` only captures + persists; nothing is ever sent anywhere until a transport is registered.

**Example**

```tsx
setCrashTransport((report) => fetch('/api/crashes', { method: 'POST', body: report }))
```

**Common mistakes**

- Never calling this and expecting `useCrashReporter` to upload reports on its own — capture/persist and transport are deliberately separate; without a registered transport, reports stay local only

**See also:** `useCrashReporter`

---

## Package-level notes

> **Use `useControllableState` for controlled/uncontrolled — never reimplement:** `useControllableState({ value, defaultValue, onChange })` is the canonical controlled/uncontrolled pattern. Every primitive in `@pyreon/ui-primitives` uses it. Reimplementing the `isControlled + signal + getter` shape by hand was the #1 anti-pattern across primitives before the helper landed. Pass `value` as a FUNCTION (`() => props.checked`) so the controlled prop read tracks reactively; `defaultValue` is a PLAIN value captured once as the uncontrolled initial.

> **Read a value:** Hooks give functions that you call: `size().width`, `online()`, `open()`, `geo.latitude()`. Call them in JSX, `effect` or `computed`, and the place follows the value. You can take them out by destructuring: `const { latitude } = useGeolocation()`, then `latitude()`.

> **SSR-safe by construction:** Every hook that touches a browser API (`window`, `document`, `navigator`, `IntersectionObserver`, `ResizeObserver`, `MediaQueryList`) is guarded so SSR returns a sensible default and the listener is registered inside `onMount`. Do not wrap hook calls in `if (typeof window !== "undefined")` — the hook does it for you, and your wrapper would skip the hook on the SSR-rendered shell where it should still register no-op state.

> **Auto-cleanup on unmount — never call `addEventListener` directly:** Every observer/listener/timer hook (`useEventListener`, `useClickOutside`, `useElementSize`, `useIntersection`, `useInterval`, `useTimeout`, `useIdle`, etc.) registers an `onUnmount` cleanup. In primitives, never reach for raw `addEventListener` / `removeEventListener` — use `useEventListener`. The framework lint rules `pyreon/no-raw-addeventlistener` and `pyreon/no-raw-setinterval` flag direct DOM listener / timer registration in component code.

> **`useBreakpoint` gives a name, `useMediaQuery` answers one query:** `useBreakpoint()` gives the name of the current breakpoint, such as `"md"`. It has its own widths and does not read the theme: pass your map, `useBreakpoint({ phone: 0, tablet: 768 })`, to use yours. `useMediaQuery("(prefers-contrast: more)")` is `true` or `false` for any media query.

> **Sign-out:** `resetScope('user')` (from `@pyreon/reactivity`) clears what these hooks keep for the user: the collections of `useDatabase()` (also those an earlier page wrote; `useDatabase({ perUser: false })` keeps its own), the secrets of `useSecureStorage()`, picked files, and a crash report that waits to be sent. A `useDatabase()` or `useSecureStorage()` of a component writes nothing any more after its user signed out (`write` returns `false`). Theme and colour-scheme hooks keep their value.
