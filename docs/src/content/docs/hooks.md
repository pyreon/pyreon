---
title: Hooks
description: Ready-made functions for state, focus, dialogs, element size, scrolling, timers, device features and app data.
---

<ProductPitch id="hooks" />

<LiveDemo id="hooks" />

`@pyreon/hooks` is a set of small functions for things that most apps need: keep an on/off value, follow the size of an element, close a menu on an outside click, run a timer, copy text, open the camera. The values that change are signals, so the parts of your JSX that read them stay up to date.

<PackageBadge name="@pyreon/hooks" href="/docs/hooks" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/hooks
```

```bash [bun]
bun add @pyreon/hooks
```

```bash [pnpm]
pnpm add @pyreon/hooks
```

```bash [yarn]
yarn add @pyreon/hooks
```

:::

## First example

```tsx
import { Show } from '@pyreon/core'
import { useToggle } from '@pyreon/hooks'

function Delivery() {
  const { value: open, toggle } = useToggle()

  return (
    <div>
      <button onClick={toggle}>{open() ? 'Hide' : 'Show'} delivery times</button>
      <Show when={() => open()}>
        <p>Orders arrive in two days.</p>
      </Show>
    </div>
  )
}
```

Call a hook in the body of a component, not in an event handler and not after an `await`. A hook that adds a listener, a timer or an observer removes it when the component is removed. That is also true for what you start yourself, for example with `push.start()` or `recorder.start()`, in `onMount` or in a click handler. After the component is removed, such a function starts nothing. All hooks can run during server rendering: there they return a start value and do nothing else.

A server does not know the window, the screen or the network. On a page that the server rendered, such a hook has the real value from its first read, in the JSX and in your own code. Where the JSX shows it, the page then differs from the HTML of the server. That is expected, and Pyreon does not report it.

So read it in the JSX. A value that you read once in the body and then show is still a hydration mismatch: the page is right in the end, but the development server reports it.

```tsx
const size = useWindowResize()

const isWide = size().width > 800 // Read once: a mismatch when the page shows it.
const isWide = () => size().width > 800 // A function: the page reads it.

return <p>{isWide() ? 'Wide' : 'Narrow'}</p>
```

A `computed` keeps its value. If something read it before the page did, it is a mismatch too. Use a function for a value that the page shows.

## Find a hook

A name with `()` is a function that you call: see [Read a value](#read-a-value). `…` means that the section lists more. The last column is about an app for iOS and Android.

| Hook | Use it to | You get | Note | iOS / Android |
| ---- | --------- | ------- | ---- | ------------- |
| **State** | | | | |
| [`useToggle`](#usetoggle) | Keep an on/off value | `value()`, `toggle()`, `setTrue()`, `setFalse()` | | works |
| [`useCounter`](#usecounter) | Count up and down between limits | `count()`, `inc()`, `dec()`, `set()`, `reset()` | | works |
| [`usePrevious`](#useprevious) | Know the value before the last change | A function that returns the value or `undefined` | | works |
| [`useControllableState`](#usecontrollablestate) | Write an input that the parent may control or leave alone | `[get(), set()]` | | web only |
| **Mouse, keyboard and focus** | | | | |
| [`useHover`](#usehover) | Know if the pointer is over an element | `hovered()`, `props` to spread | | web only |
| [`useFocus`](#usefocus) | Know if an element has the focus | `focused()`, `props` to spread | | web only |
| [`useClickOutside`](#useclickoutside) | Close a menu when the user presses outside it | Nothing | | web only |
| [`useKeyboard`](#usekeyboard) | Run code when a key is pressed | Nothing | | works |
| [`useEventListener`](#useeventlistener) | Listen to any event of the window, the document or an element | Nothing | | web only |
| **Dialogs and overlays** | | | | |
| [`useDialog`](#usedialog) | Open and close a `<dialog>` element | `open()`, `show()`, `showModal()`, `close()`, `toggle()`, `ref()` | | [`<Modal>`](/docs/primitives) |
| [`useFocusTrap`](#usefocustrap) | Keep the focus inside an open panel | Nothing | | web only |
| [`useFocusReturn`](#usefocusreturn) | Give the focus back when a panel closes | Nothing | | web only |
| [`useInertOthers`](#useinertothers) | Disable everything outside an open panel | Nothing | | web only |
| [`useScrollLock`](#usescrolllock) | Stop the page from scrolling behind a panel | `lock()`, `unlock()` | | web only |
| **Size and layout** | | | | |
| [`useElementSize`](#useelementsize) | Follow the size of an element | A function that returns `{ width, height }` | | web only |
| [`useWindowResize`](#usewindowresize) | Know the window size after the user stops resizing | A function that returns `{ width, height }` | | [`useDeviceInfo`](#usedeviceinfo) |
| [`useMediaQuery`](#usemediaquery) | Follow a CSS media query | A function that returns `true` or `false` | | only the two `prefers-color-scheme` queries |
| [`useBreakpoint`](#usebreakpoint) | Know the name of the current breakpoint | A function that returns a name such as `'md'` | | [`useSizeClass`](#usesizeclass) |
| [`useSizeClass`](#usesizeclass) | Choose between a narrow and a wide layout | A function that returns `'compact'` or `'regular'` | | works |
| [`useSafeArea`](#usesafearea) | Keep content clear of the notch and the home indicator | A function that returns `{ top, right, bottom, left }` | | works |
| [`useScreenOrientation`](#usescreenorientation) | Know if the screen is upright or sideways | `type()`, `angle()` | | works |
| **User preferences** | | | | |
| [`useColorScheme`](#usecolorscheme) | Know if the system is in light or dark mode | A function that returns `'light'` or `'dark'` | | works |
| [`useReducedMotion`](#usereducedmotion) | Know if the user wants less animation | A function that returns `true` or `false` | | works |
| **Scrolling** | | | | |
| [`useWindowScroll`](#usewindowscroll) | Follow the scroll position of the page, or change it | `position()`, `scrollTo()` | | web only |
| [`useIntersection`](#useintersection) | Know when an element comes into view | A function that returns the last observer entry or `null` | | web only |
| [`useInfiniteScroll`](#useinfinitescroll) | Load more items near the end of a list | `ref()`, `triggered()` | | web only |
| **Timers and delays** | | | | |
| [`useDebouncedValue`](#usedebouncedvalue) | Get a value after it stops changing | A function that returns the delayed value | | works |
| [`useDebouncedCallback`](#usedebouncedcallback) | Run a function after the calls stop | The function, with `cancel()` and `flush()` | | works |
| [`useThrottledCallback`](#usethrottledcallback) | Run a function at most once per interval | The function, with `cancel()` | | works |
| [`useInterval`](#useinterval) | Repeat a function, with pause | Nothing | | works |
| [`useTimeout`](#usetimeout) | Run a function once after a delay | `reset()`, `clear()` | | works |
| [`useTimeAgo`](#usetimeago) | Show “5 minutes ago” and keep it current | A function that returns the text | | web only |
| **Page and network state** | | | | |
| [`useOnline`](#useonline) | Know if the browser is online | A function that returns `true` or `false` | | works |
| [`useDocumentVisibility`](#usedocumentvisibility) | Know if the tab is visible | A function that returns `'visible'` or `'hidden'` | | works |
| [`useAppState`](#useappstate) | Know if the app is in the foreground | A function that returns `'active'`, `'inactive'` or `'background'` | | works |
| [`useIdle`](#useidle) | Know if the user has done nothing for a while | A function that returns `true` or `false` | | web only |
| **Device and browser features** | | | | |
| [`useClipboard`](#useclipboard) | Copy text and show “Copied” | `copy()`, `copied()`, `text()` | [https](#hooks-that-need-https) | works |
| [`useShare`](#useshare) | Open the share dialog of the system | `text()`, `url()`, `textUrl()`, `canShare()` | [https](#hooks-that-need-https) | works |
| [`useLinking`](#uselinking) | Open a web, mail, phone or text message link | `openUrl()` | | works |
| [`useNotifications`](#usenotifications) | Show a notification of the system | `requestPermission()`, `notify()` | [https](#hooks-that-need-https), permission | works |
| [`useGeolocation`](#usegeolocation) | Follow the position of the device | `latitude()`, `longitude()`, `accuracy()`, `error()`, `isTracking()`, `start()`, `stop()` | [https](#hooks-that-need-https), permission | works |
| [`useDeviceMotion`](#usedevicemotion) | Follow movement and rotation of the device | `acceleration()`, `rotation()`, `start()`, `stop()`, `active()`, `supported()` | [https](#hooks-that-need-https), permission on iOS | works |
| [`useBluetooth`](#usebluetooth) | Find Bluetooth devices | `devices()`, `scan()`, `stopScan()`, `scanning()`, `supported()`, `error()` | [https](#hooks-that-need-https) | works |
| [`useAudioRecorder`](#useaudiorecorder) | Record from the microphone | `start()`, `stop()`, `recording()`, `supported()`, `error()` | [https](#hooks-that-need-https), permission | works |
| [`useSpeech`](#usespeech) | Read a text aloud | `speak()`, `stop()`, `speaking()`, `supported()` | | works |
| [`useWakeLock`](#usewakelock) | Keep the screen on | `request()`, `release()`, `active()`, `supported()` | [https](#hooks-that-need-https) | works |
| [`useHaptics`](#usehaptics) | Give a short vibration as feedback | `impact()`, `notification()`, `selection()` | | works |
| [`useBiometrics`](#usebiometrics) | Ask for a face or a fingerprint on iOS and Android | `authenticate()`, `supported()` | always `false` on the web | works |
| [`useDeviceInfo`](#usedeviceinfo) | Know the platform and the screen size | `platform()`, `model()`, `osVersion()`, `isTouch()`, `screen()` | | works |
| **Files and camera** | | | | |
| [`useImagePicker`](#useimagepicker) | Let the user choose a picture | `pick()`, `supported()` | | works |
| [`useFilePicker`](#usefilepicker) | Let the user choose a file | `pick()`, `supported()` | | works |
| [`useCamera`](#usecamera) | Take a photo | `capture()`, `supported()` | | works |
| [`fileFromUri`](#filefromuri) | Turn a picked file into a `File` for an upload | A promise of a `File` | not a hook | works |
| **Data and app services** | | | | |
| [`useFetch`](#usefetch) | Load JSON | `data()`, `error()`, `pending()`, `refetch()` | | works |
| [`useWebSocket`](#usewebsocket) | Receive and send text over a WebSocket | `lastMessage()`, `messages()`, `isConnected()`, `error()`, `connect()`, `send()`, `close()` | | works |
| [`useDatabase`](#usedatabase) | Store small records on the device | `insert()`, `get()`, `all()`, `delete()`, `find()`, `count()` | | works |
| [`useSecureStorage`](#usesecurestorage) | Store tokens and other secrets | `write()`, `read()`, `remove()`, `contains()` | | works |
| [`useAuth`](#useauth) | Hold the sign-in state | `status()`, `user()`, `error()`, `isAuthenticated()`, `pending()`, `beginSignIn()`, `signOut()`, … | | works |
| [`useMap`](#usemap) | Hold the state of a map | `camera()`, `markers()`, `selectedMarker()`, `selectedMarkerId()`, `moveTo()`, `addMarker()`, … | | works |
| [`usePush`](#usepush) | Hold the push token and the received notifications | `token()`, `isAuthorized()`, `lastNotification()`, `notifications()`, `error()`, `start()`, `stop()`, … | | works |
| [`usePayments`](#usepayments) | Sell products inside the app | `products()`, `ownedProductIds()`, `purchasing()`, `error()`, `owns()`, `purchase()`, `restore()`, … | | works |
| [`useBackgroundTasks`](#usebackgroundtasks) | Run a named task later or regularly | `runs()`, `lastRun()`, `isScheduled()`, `schedule()`, `schedulePeriodic()`, `cancel()` | | works |
| [`useCrashReporter`](#usecrashreporter) | Know after a restart that the app crashed | `hadCrash()`, `lastCrash()`, `start()`, `recordError()`, `breadcrumb()`, `clear()` | | works |
| [`setCrashTransport`](#usecrashreporter) | Send the reports of `useCrashReporter` to a server | nothing | not a hook | web only |
| **Component helpers** | | | | |
| [`useUpdateEffect`](#useupdateeffect) | Run code when a value changes, but not at the start | Nothing | | works |
| [`useMergedRef`](#usemergedref) | Give one element to two refs | A ref | | web only |
| [`useLatest`](#uselatest) | Put a value into a `{ current }` object | `current` | does not update | works |
| [`useIsomorphicLayoutEffect`](#useisomorphiclayouteffect) | Another name for `onMount` | Nothing | [`onMount`](/docs/core#onmount) | web only |

## Read a value

Hooks give you functions. Call them in JSX:

```tsx
import { useOnline } from '@pyreon/hooks'

function Status() {
  const online = useOnline()

  return <p>{online() ? 'Online' : 'Offline'}</p>
}
```

Many hooks give you an object with several functions:

```tsx
import { useGeolocation } from '@pyreon/hooks'

function Latitude() {
  const geo = useGeolocation()

  return (
    <div>
      <button onClick={geo.start}>Find me</button>
      <p>{geo.latitude()}</p>
    </div>
  )
}
```

- You can take the functions out of the object: `const { latitude } = useGeolocation()`, then `{latitude()}`.
- To pass a value to a component of your own, call the function there: `<Place latitude={geo.latitude()} />`.
- Inside `computed`, `effect` and event handlers, call it too: `geo.latitude()`.

More about this: [Reactivity rules](/docs/reactivity-rules).

## Hooks that need https

Eight hooks use browser features that work only on a secure page: `useAudioRecorder`, `useBluetooth`, `useClipboard`, `useDeviceMotion`, `useGeolocation`, `useNotifications`, `useShare` and `useWakeLock`. A page is secure when it is loaded over `https`, or from `localhost`.

A phone that opens your development server at `http://192.168.x.x` does not have a secure page. If the browser leaves the feature out for this reason, the hook prints a warning during development. To test on a real phone, use the [`https` plugin of `@pyreon/zero`](/docs/zero#https-in-development).

A Zero app lets its own pages use the camera, the microphone and the location, so `useGeolocation` and `useAudioRecorder` need no setting. A page of another origin that you embed does: see [Security Headers](/docs/zero#security-headers).

## Options in an app for iOS or Android

Since 0.63, `useClipboard`, `useDatabase`, `useGeolocation`, `useMap` and `useWebSocket` take the same options in a native app as in a browser. The native build has to know a value before the screen exists:

- Write the options in the call: `useWebSocket(url, { maxMessages: 200 })`. A value can be a constant of the file or a prop.
- The options can also be a constant of the file, and you can spread one: `useFetch(url, { ...POST, body })`. This is the same for every hook of this package that takes options in a native app. A spread of anything else stops the build.
- A name in such a constant means what it means at the top of the file. If the component has the same name for something else, the build stops and names it.
- A signal cannot be an option. Pass a prop, or change the value later: `map.setCamera({ ...map.camera(), zoom: 3 })`.
- The `camera` and the `markers` of `useMap` are written out in the call, or are a constant of the file. Add markers from your data with `addMarker` in `onMount`.
- If the build cannot keep an option, it stops and names the option. That is also the rule for `useFetch`: a `method` or `headers` from a prop stops the build. A header value and the `body` can be any string.

## Pass an element to a hook

Some hooks work on an element of your component. Create it with [`elementRef`](/docs/core#elementref) and give it to `ref` and to the hook:

```tsx
import { elementRef } from '@pyreon/core'
import { useElementSize } from '@pyreon/hooks'

function Panel() {
  const panel = elementRef<HTMLDivElement>()
  const size = useElementSize(panel)

  return <div ref={panel}>{size().width} px wide</div>
}
```

If the element is not there from the start, for example inside `<Show>`, keep it in a signal. Then `useElementSize`, `useIntersection` and `useInertOthers` follow the element when it appears and when it goes away:

```tsx
import { Show } from '@pyreon/core'
import { useElementSize, useToggle } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

function Preview() {
  const { value: open, toggle } = useToggle()
  const box = signal<HTMLElement | null>(null)
  const size = useElementSize(box)

  return (
    <div>
      <button onClick={toggle}>Preview</button>
      <Show when={() => open()}>
        <div ref={(el) => box.set(el)}>{size().width} px wide</div>
      </Show>
    </div>
  )
}
```

## State

### useToggle

Keep an on/off value, such as an open panel or a checked box.

```tsx
// @check
import { Show, type VNodeChild } from '@pyreon/core'
import { useToggle } from '@pyreon/hooks'

function Accordion(props: { title: string; children?: VNodeChild }) {
  const { value: open, toggle } = useToggle()

  return (
    <section>
      <button onClick={toggle} aria-expanded={open()}>
        {props.title}
      </button>
      <Show when={() => open()}>
        <div>{props.children}</div>
      </Show>
    </section>
  )
}
```

<Example file="./examples/hooks/usetoggle-disclosure-pattern" title="useToggle — disclosure pattern" />

```ts
function useToggle(
  initial?: boolean, // default: false
): {
  value: () => boolean
  toggle: () => void
  setTrue: () => void
  setFalse: () => void
}
```

### useCounter

Count up and down. With `min` and `max`, the value never leaves these limits.

```tsx
import { useCounter } from '@pyreon/hooks'

function Quantity() {
  const { count, inc, dec } = useCounter(1, { min: 1, max: 99 })

  return (
    <div>
      <button onClick={() => dec()}>−</button>
      <span>{count()}</span>
      <button onClick={() => inc()}>+</button>
    </div>
  )
}
```

<Example file="./examples/hooks/usecounter-clamped" title="useCounter — clamped counter" />

```ts
function useCounter(
  initial?: number, // default: 0
  options?: { min?: number; max?: number },
): {
  count: Signal<number>
  inc: (delta?: number) => void // default step: 1
  dec: (delta?: number) => void
  set: (value: number) => void
  reset: () => void // back to the initial value
}
```

Write `onClick={() => inc()}`. With `onClick={inc}` the click event becomes the step.

### usePrevious

Know the value that a signal had before its last change.

```tsx
import { usePrevious } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

function Slides() {
  const slide = signal(1)
  const previous = usePrevious(slide)
  const direction = () => (slide() > (previous() ?? 0) ? 'forward' : 'backward')

  return (
    <div class={`slides ${direction()}`}>
      <button onClick={() => slide.update((n) => n - 1)}>Back</button>
      <span>Slide {slide()}</span>
      <button onClick={() => slide.update((n) => n + 1)}>Next</button>
    </div>
  )
}
```

<Example file="./examples/hooks/useprevious-lag-swatches" title="usePrevious — the previous swatch lags one step" />

```ts
function usePrevious<T>(getter: () => T): () => T | undefined
```

The result is `undefined` until the first change. Setting a signal to the value that it already has is not a change.

### useControllableState

Write an input component that works in two ways: the parent sets its value, or the component keeps the value itself.

```tsx
// @check
import { useControllableState } from '@pyreon/hooks'

function Switch(props: {
  checked?: boolean
  defaultChecked?: boolean
  onChange?: (checked: boolean) => void
}) {
  const [checked, setChecked] = useControllableState({
    value: () => props.checked,
    defaultValue: props.defaultChecked ?? false,
    onChange: props.onChange,
  })

  return (
    <button role="switch" aria-checked={checked()} onClick={() => setChecked(!checked())}>
      {checked() ? 'On' : 'Off'}
    </button>
  )
}
```

```ts
function useControllableState<T>(options: {
  value: () => T | undefined
  defaultValue: T
  onChange?: (value: T) => void
}): [get: () => T, set: (next: T | ((previous: T) => T)) => void]
```

- `value` must be a function, so that a change of the prop is seen.
- The hook decides once, when the component is created: if `value()` is not `undefined`, the parent is in control. Then `set` only calls `onChange`, and the parent must pass the new value.
- Do not switch between the two later. To clear a value that the parent controls, pass `null` or `''`, not `undefined`.
- `onChange` is called in both cases.

See also [Controlled / uncontrolled components](/docs/patterns/controllable-state).

## Mouse, keyboard and focus

### useHover

Know if the pointer is over an element.

```tsx
import { useHover } from '@pyreon/hooks'

function Card() {
  const { hovered, props } = useHover()

  return (
    <div {...props} class={hovered() ? 'card raised' : 'card'}>
      Move the pointer here
    </div>
  )
}
```

<Example file="./examples/hooks/usehover-color-tiles" title="useHover — hover to color the tiles" />

```ts
function useHover(): {
  hovered: () => boolean
  props: { onMouseEnter: () => void; onMouseLeave: () => void }
}
```

Spread `props` on the element that you want to watch. If only the style changes, the CSS `:hover` selector is enough.

### useFocus

Know if an element has the focus, for example to style the label around an input.

```tsx
import { useFocus } from '@pyreon/hooks'

function NameField() {
  const { focused, props } = useFocus()

  return (
    <label class={focused() ? 'field active' : 'field'}>
      Name <input {...props} />
    </label>
  )
}
```

<Example file="./examples/hooks/usefocus-ring-tiles" title="useFocus — Tab between the tiles to light them" />

```ts
function useFocus(): {
  focused: () => boolean
  props: { onFocus: () => void; onBlur: () => void }
}
```

### useClickOutside

Run a function when the user presses outside an element, for example to close a menu.

```tsx
import { elementRef, Show } from '@pyreon/core'
import { useClickOutside, useToggle } from '@pyreon/hooks'

function Menu() {
  const { value: open, toggle, setFalse: close } = useToggle()
  const menu = elementRef<HTMLDivElement>()

  useClickOutside(menu, close)

  return (
    <div ref={menu}>
      <button onClick={toggle}>Menu</button>
      <Show when={() => open()}>
        <ul>
          <li><a href="/profile">Profile</a></li>
          <li><a href="/settings">Settings</a></li>
        </ul>
      </Show>
    </div>
  )
}
```

<Example file="./examples/hooks/useclickoutside-dismiss-panel" title="useClickOutside — press outside to dismiss" />

```ts
function useClickOutside(getEl: () => HTMLElement | null, handler: () => void): void
```

- Put the button that opens the menu inside the element. Otherwise a press on the button closes the menu and the click opens it again.
- `handler` runs at the start of the press (`pointerdown`), with a mouse, a finger or a pen. It also runs while the menu is closed.

### useKeyboard

Run a function when the user presses a certain key.

```tsx
import { Show } from '@pyreon/core'
import { useKeyboard, useToggle } from '@pyreon/hooks'

function CommandPalette() {
  const { value: open, toggle, setFalse: close } = useToggle()

  useKeyboard('k', (event) => {
    if (!event.metaKey && !event.ctrlKey) return
    event.preventDefault()
    toggle()
  })
  useKeyboard('Escape', close)

  return (
    <Show when={() => open()}>
      <input placeholder="Type a command" />
    </Show>
  )
}
```

```ts
function useKeyboard(
  key: string, // a KeyboardEvent.key value: 'Escape', 'Enter', 'ArrowDown', 'k'
  handler: (event: KeyboardEvent) => void,
  options?: {
    event?: 'keydown' | 'keyup' // default: 'keydown'
    target?: EventTarget // default: document
    ignoreInputs?: boolean // default: false
  },
): void
```

Set `ignoreInputs: true` for a shortcut that is a single letter. Otherwise it also runs while the user types in a field. For many shortcuts, or for key combinations, use [`@pyreon/hotkeys`](/docs/hotkeys).

### useEventListener

Listen to an event of the window, the document or an element.

```tsx
// @check
import { useEventListener } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

function Editor() {
  const text = signal('')

  // Ask before the user leaves the page with unsaved text.
  useEventListener('beforeunload', (event) => {
    if (text() !== '') event.preventDefault()
  })

  return <textarea value={text()} onInput={(event) => text.set(event.currentTarget.value)} />
}
```

```ts
function useEventListener<K extends keyof WindowEventMap>(
  event: K,
  handler: (event: WindowEventMap[K]) => void,
  options?: boolean | UseEventListenerOptions,
): void

interface UseEventListenerOptions extends AddEventListenerOptions {
  target?: EventTarget | (() => EventTarget | null | undefined) // default: window
}
```

For another target, pass `target`, an element or a function: `useEventListener('scroll', onScroll, { target: () => document })`. If the function returns `null` while the component is created, as an element ref does, the hook calls it again after the component is mounted. After that the target stays the same.

## Dialogs and overlays

For most dialogs, start with `useDialog`: the browser does the hard parts. The other four hooks are for overlays that you build yourself. [Combine hooks](#combine-hooks) has an example that uses them together.

### useDialog

Open and close a native `<dialog>` element. Web only. On iOS and Android, use `<Modal>` from [`@pyreon/primitives`](/docs/primitives).

```tsx
import { useDialog } from '@pyreon/hooks'

function DeleteButton() {
  const dialog = useDialog()

  return (
    <div>
      <button onClick={dialog.showModal}>Delete</button>
      <dialog ref={dialog.ref}>
        <p>Delete this file?</p>
        <button onClick={dialog.close}>Cancel</button>
      </dialog>
    </div>
  )
}
```

```ts
function useDialog(options?: { onClose?: () => void }): {
  open: () => boolean
  show: () => void // without a backdrop
  showModal: () => void // with a backdrop, and the focus stays inside
  close: () => void
  toggle: () => void // opens with showModal
  ref: (el: HTMLDialogElement | null) => void
}
```

When the user closes the dialog with Escape, `open()` changes to `false` and `onClose` runs, as after `close()`.

### useFocusTrap

Keep the keyboard focus inside a panel while it is open. Tab on the last element goes to the first one, and Shift+Tab on the first goes to the last.

```tsx
import { elementRef, Show } from '@pyreon/core'
import { useFocusTrap, useToggle } from '@pyreon/hooks'

function Filter() {
  const { value: open, setTrue: show, setFalse: close } = useToggle()
  const panel = elementRef<HTMLDivElement>()

  useFocusTrap(panel, { enabled: open, initialFocus: true })

  return (
    <div>
      <button onClick={show}>Filter</button>
      <Show when={() => open()}>
        <div ref={panel} role="dialog" aria-modal="true" aria-label="Filter">
          <input type="search" />
          <button onClick={close}>Done</button>
        </div>
      </Show>
    </div>
  )
}
```

```ts
function useFocusTrap(
  getEl: () => HTMLElement | null,
  options?: UseFocusTrapOptions | boolean | (() => boolean), // a boolean or a function is `enabled`
): void

interface UseFocusTrapOptions {
  enabled?: boolean | (() => boolean) // default: true
  initialFocus?: boolean | string | HTMLElement | (() => HTMLElement | null) // default: false
}
```

- The trap does nothing while `getEl` returns `null`. When several traps are active, only the one that was activated last works. An open `Overlay` of `@pyreon/elements` with `type="modal"` counts as one of them.
- With the focus on no control, for example after a click on text, Tab goes to the first one and Shift+Tab to the last.
- Focus that lands outside, for example after a click, comes back to the element with `data-autofocus`, or else to the first element that can have the focus.
- Hidden, `inert` and disabled elements are skipped. Elements with a positive `tabindex` come first.
- Safari skips buttons and links with Tab unless the user changes a setting, and Option+Tab reaches them. With both, the focus does not get to the controls behind the panel.
- `initialFocus: true` moves the focus to the same place when the trap starts, unless the focus is already inside.
- With a selector, an element or a function, `initialFocus` moves the focus to that element when the trap starts for the first time. Later it does so only when a click or a key on the focused element started the trap, for example on a menu button inside the panel. So a trap that starts again after saving does not disturb a user who is typing.

### useFocusReturn

Give the focus back to the button that opened a panel when the panel closes. Without it, keyboard and screen reader users start again at the top of the page.

```tsx
import { Show } from '@pyreon/core'
import { useFocusReturn, useToggle } from '@pyreon/hooks'

function Help() {
  const { value: open, setTrue: show, setFalse: close } = useToggle()

  useFocusReturn(open)

  return (
    <div>
      <button onClick={show}>Help</button>
      <Show when={() => open()}>
        <div role="dialog" aria-label="Help">
          <button onClick={close}>Close</button>
        </div>
      </Show>
    </div>
  )
}
```

```ts
function useFocusReturn(
  isOpen: () => boolean,
  options?: { returnTo?: () => HTMLElement | null }, // default: the element that had the focus
): void
```

Pass `returnTo` if the button may be gone when the panel closes.

### useInertOthers

Disable everything outside an open panel. The rest of the page cannot be clicked, focused or read by a screen reader. `aria-modal="true"` only announces this, the hook makes it true.

```tsx
import { Show } from '@pyreon/core'
import { useInertOthers, useToggle } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

function Consent() {
  const { value: open, setFalse: close } = useToggle(true)
  const panel = signal<HTMLElement | null>(null)

  useInertOthers(panel)

  return (
    <Show when={() => open()}>
      <div ref={(el) => panel.set(el)} role="dialog" aria-modal="true" aria-label="Cookies">
        <button onClick={close}>Accept</button>
      </div>
    </Show>
  )
}
```

```ts
function useInertOthers(
  getEl: () => HTMLElement | null,
  options?:
    | {
        enabled?: boolean | (() => boolean) // default: true
        keep?: string // a CSS selector: what else stays usable
      }
    | boolean
    | (() => boolean),
): void
```

- When the element goes away, every other element gets back the state that it had before. Of several open panels, you can use the one that opened last.
- An element that is added to the page while the panel is open is disabled, too.
- **Messages stay active**, wherever they are: an element with `aria-live`, with `role="alert"`, `"status"` or `"log"`, and `<output>`. A screen reader still announces them, and the user can close a [toast](/docs/toast).
- **What the panel opens in a `<Portal>` stays active**, for example the menu of a select. Call the hook in the component that shows the panel, so that the hook knows which portals belong to it.
- **The popup of another library** that adds itself to `<body>`, such as a date picker, is disabled too. Name it with `keep`, a CSS selector: `useInertOthers(() => dialog(), { keep: '.flatpickr-calendar' })`. In development a warning names an element that was disabled this way.

### useScrollLock

Stop the page from scrolling behind an overlay.

```tsx
import { onMount } from '@pyreon/core'
import { useScrollLock } from '@pyreon/hooks'

function FullScreen(props: { onClose: () => void }) {
  const { lock } = useScrollLock()

  onMount(() => lock())

  return (
    <div class="full-screen">
      <button onClick={props.onClose}>Close</button>
    </div>
  )
}
```

```ts
function useScrollLock(): { lock: () => void; unlock: () => void }
```

- The lock ends with `unlock()` or when the component is removed. A `lock()` after that does nothing.
- Each call of the hook holds one lock, however often you call `lock()`. The page scrolls again when all locks are gone, so a dialog inside a dialog works.

## Size and layout

### useElementSize

Follow the width and height of an element.

```tsx
import { elementRef, type VNodeChild } from '@pyreon/core'
import { useElementSize } from '@pyreon/hooks'

function Grid(props: { children?: VNodeChild }) {
  const grid = elementRef<HTMLDivElement>()
  const size = useElementSize(grid)
  const columns = () => Math.max(1, Math.floor(size().width / 240))

  return (
    <div ref={grid} style={{ display: 'grid', gridTemplateColumns: `repeat(${columns()}, 1fr)` }}>
      {props.children}
    </div>
  )
}
```

```ts
function useElementSize(
  getEl: () => HTMLElement | null,
  options?: {
    box?: 'content-box' | 'border-box' // default: 'content-box'
  },
): () => Size
```

- `Size` is an object with `width` and `height` in pixels. By default it is the room for the children, without padding and border. Pass `box: 'border-box'` for the whole element.
- Both are `0` until the browser has measured the element. That happens before the user sees it, but after `onMount`. Read the size in JSX or in an effect.

For an element that appears later, see [Pass an element to a hook](#pass-an-element-to-a-hook).

### useWindowResize

Know the size of the window. The value changes once, after the user stops resizing. Web only. On iOS and Android, read `screen()` of [`useDeviceInfo`](#usedeviceinfo). With two apps side by side, the window is smaller than the screen.

```tsx
import { useWindowResize } from '@pyreon/hooks'

function WindowSize() {
  const size = useWindowResize()

  return (
    <p>
      {size().width} × {size().height}
    </p>
  )
}
```

```ts
function useWindowResize(options?: {
  debounceMs?: number // wait after the last resize event, default: 200
}): () => WindowSize
```

`WindowSize` is an object with `width` and `height` in pixels. On the server both are `0`.

To change the layout at a certain width, use CSS, `useMediaQuery` or `useBreakpoint`.

### useMediaQuery

Follow a CSS media query.

```tsx
import { Show } from '@pyreon/core'
import { useMediaQuery } from '@pyreon/hooks'

function Navigation() {
  const wide = useMediaQuery('(min-width: 768px)')

  return (
    <Show when={() => wide()} fallback={<button>Menu</button>}>
      <nav>
        <a href="/">Home</a>
        <a href="/about">About</a>
      </nav>
    </Show>
  )
}
```

```ts
function useMediaQuery(query: string | (() => string)): () => boolean
```

- Pass a function if the query itself changes.
- The value is `false` on the server and until the component is mounted. For a layout that must be right in the first paint, use CSS.

### useBreakpoint

Know the name of the current breakpoint, for values that CSS cannot set. Web only. On iOS and Android, use [`useSizeClass`](#usesizeclass).

```tsx
import { For } from '@pyreon/core'
import { useBreakpoint } from '@pyreon/hooks'

const names = ['Ada', 'Grace', 'Linus', 'Margaret', 'Alan', 'Edsger']

function Team() {
  const breakpoint = useBreakpoint()
  const visible = () => (breakpoint() === 'xs' ? names.slice(0, 3) : names)

  return (
    <ul>
      <For each={visible()} by={(name) => name}>
        {(name) => <li>{name}</li>}
      </For>
    </ul>
  )
}
```

```ts
function useBreakpoint(breakpoints?: Record<string, number>): () => string
```

| Parameter     | Type            | Default                                                    | Description                                         |
| ------------- | --------------- | ---------------------------------------------------------- | --------------------------------------------------- |
| `breakpoints` | `BreakpointMap` | `{ xs: 0, sm: 576, md: 768, lg: 992, xl: 1200 }` | Map of breakpoint names to minimum widths in pixels |

A name is active from its width up to the next one. Pass your own map to use other names: `useBreakpoint({ phone: 0, tablet: 768, desktop: 1024 })`. On the server the result is the smallest breakpoint.

### useSizeClass

Choose between a narrow and a wide layout. The result is `'regular'` from a width of 600 px, else `'compact'`.

```tsx
// @check
import { Show } from '@pyreon/core'
import { useSizeClass } from '@pyreon/hooks'

function Mail() {
  const size = useSizeClass()

  return (
    <div>
      <main>Messages</main>
      <Show when={() => size() === 'regular'}>
        <aside>Preview</aside>
      </Show>
    </div>
  )
}
```

```ts
function useSizeClass(): () => 'compact' | 'regular'
```

- The names are those of iOS and Android, so the same component also works in an app for these systems.
- On the server and until the component is mounted the result is `'compact'`.

### useSafeArea

Keep content clear of the notch, rounded corners, the home indicator and the gesture bar.

```tsx
import type { VNodeChild } from '@pyreon/core'
import { useSafeArea } from '@pyreon/hooks'

function Screen(props: { children?: VNodeChild }) {
  const safe = useSafeArea()

  return (
    <main style={() => ({ paddingTop: `${safe().top}px`, paddingBottom: `${safe().bottom}px` })}>
      {props.children}
    </main>
  )
}
```

```ts
function useSafeArea(): () => { top: number; right: number; bottom: number; left: number }
```

- The values are pixels. They change together when the device is turned.
- In a browser they are the CSS values `env(safe-area-inset-*)`. They stay `0` unless the `viewport` meta tag has `viewport-fit=cover`.
- On iOS they come from `safeAreaInsets`, on Android from `WindowInsets`.

### useScreenOrientation

Know if the screen is upright or sideways.

```tsx
import { Show } from '@pyreon/core'
import { useScreenOrientation } from '@pyreon/hooks'

function Player() {
  const orientation = useScreenOrientation()

  return (
    <Show when={() => orientation.type() === 'portrait'}>
      <p>Turn your phone for a larger picture.</p>
    </Show>
  )
}
```

```ts
function useScreenOrientation(): {
  type: () => 'portrait' | 'landscape'
  angle: () => number // 0, 90, 180 or 270
}
```

The hook only reads the orientation. It cannot lock it, because iOS and most browsers do not let a page do that.

## User preferences

### useColorScheme

Know if the system is in light or dark mode.

```tsx
import { useColorScheme } from '@pyreon/hooks'

function Logo() {
  const scheme = useColorScheme()

  return <img src={scheme() === 'dark' ? '/logo-light.svg' : '/logo-dark.svg'} alt="Acme" />
}
```

```ts
function useColorScheme(): () => 'light' | 'dark'
```

- On the server and until the component is mounted the result is `'light'`.
- The hook reads the setting of the system. If users can choose a mode in your app, read that mode with [`useColorMode`](/docs/core#color-mode).

### useReducedMotion

Know if the user asked the system for less animation.

```tsx
import { useReducedMotion, useToggle } from '@pyreon/hooks'

function Panel() {
  const reduced = useReducedMotion()
  const { value: open, toggle } = useToggle()

  return (
    <div>
      <button onClick={toggle}>Move</button>
      <div
        style={{
          transition: reduced() ? 'none' : 'transform 0.3s',
          transform: open() ? 'translateX(200px)' : 'none',
        }}
      >
        Box
      </div>
    </div>
  )
}
```

```ts
function useReducedMotion(): () => boolean
```

On the server and until the component is mounted the result is `false`.

## Scrolling

### useWindowScroll

Follow the scroll position of the page, or scroll it.

```tsx
import { Show } from '@pyreon/core'
import { useWindowScroll } from '@pyreon/hooks'
import { computed } from '@pyreon/reactivity'

function BackToTop() {
  const { position, scrollTo } = useWindowScroll()
  const far = computed(() => position().y > 400)

  return (
    <Show when={() => far()}>
      <button onClick={() => scrollTo({ y: 0, behavior: 'smooth' })}>Back to top</button>
    </Show>
  )
}
```

```ts
function useWindowScroll(): {
  position: () => { x: number; y: number }
  scrollTo: (options: { x?: number; y?: number; behavior?: ScrollBehavior }) => void
}
```

`scrollTo` keeps the axis that you leave out. The `computed` in the example keeps the button in place while the user scrolls on: `far` changes only at 400 px.

### useIntersection

Know when an element comes into view, for example to load a picture late or to start an animation.

```tsx
import { elementRef, Show } from '@pyreon/core'
import { useIntersection } from '@pyreon/hooks'
import { effect, signal } from '@pyreon/reactivity'

function LazyImage(props: { src: string; alt: string }) {
  const box = elementRef<HTMLDivElement>()
  const entry = useIntersection(box, { rootMargin: '200px' })
  const seen = signal(false)

  effect(() => {
    if (entry()?.isIntersecting) seen.set(true)
  })

  return (
    <div ref={box} style="min-height: 200px">
      <Show when={() => seen()}>
        <img src={props.src} alt={props.alt} />
      </Show>
    </div>
  )
}
```

```ts
function useIntersection(
  getEl: () => HTMLElement | null,
  options?: IntersectionObserverInit, // root, rootMargin, threshold
): () => IntersectionObserverEntry | null
```

The result is `null` until the browser reports for the first time. The options are read once. To load the next page of a list, use `useInfiniteScroll`.

### useInfiniteScroll

Load more items when the user comes near the end of a list.

```tsx
import { For } from '@pyreon/core'
import { useInfiniteScroll } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

type Post = { id: number; title: string }

function Posts() {
  const posts = signal<Post[]>([])
  const hasMore = signal(true)

  const loadMore = async () => {
    const response = await fetch(`/api/posts?after=${posts().at(-1)?.id ?? 0}`)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const next: Post[] = await response.json()
    posts.update((all) => [...all, ...next])
    if (next.length === 0) hasMore.set(false)
  }

  const { ref } = useInfiniteScroll(loadMore, { hasMore })

  return (
    <div ref={ref} style="height: 400px; overflow-y: auto">
      <For each={posts()} by={(post) => post.id}>
        {(post) => <article>{post.title}</article>}
      </For>
    </div>
  )
}
```

```ts
function useInfiniteScroll(
  onLoadMore: () => void | Promise<void>,
  options?: {
    threshold?: number // distance from the end in pixels, default: 100
    hasMore?: () => boolean // no more calls while this is false
    pending?: () => boolean // no calls while this is true
    direction?: 'up' | 'down' // default: 'down'
  },
): {
  ref: (el: HTMLElement | null) => void
  triggered: () => boolean // the end is in view
}
```

- Give `ref` to the element that scrolls. It needs a height and `overflow-y: auto`.
- Set `hasMore` to `false` after the last page. If a page does not fill the element, the hook loads the next one.
- If `onLoadMore` returns a promise, the hook waits for it before the next call. Pass `pending` only if it does not return one.
- If `onLoadMore` throws or its promise rejects, the hook reports the error once to [`registerErrorHandler`](/docs/core#registererrorhandler), and tries again when the user scrolls. To show the error to the user, catch it yourself.

## Timers and delays

### useDebouncedValue

Get a value only after it has stopped changing for a while, for example a search text.

```tsx
import { useDebouncedValue } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

function Search() {
  const text = signal('')
  const query = useDebouncedValue(text, 300)

  return (
    <div>
      <input
        type="search"
        value={text()}
        onInput={(event) => text.set(event.currentTarget.value)}
      />
      <p>Results for “{query()}”</p>
    </div>
  )
}
```

```ts
function useDebouncedValue<T>(getter: () => T, delayMs: number): () => T
```

To load results, use `query()` in the key of a [`useQuery`](/docs/query) call. A late answer to an old text is then ignored.

### useDebouncedCallback

Run a function only after its calls have stopped for a while, for example to save a text.

```tsx
// @check
import { useDebouncedCallback } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

function Draft() {
  const status = signal('')

  const save = useDebouncedCallback(async (text: string) => {
    try {
      const response = await fetch('/api/draft', { method: 'PUT', body: text })
      status.set(response.ok ? 'Saved' : 'Not saved')
    } catch {
      status.set('Not saved')
    }
  }, 1000)

  return (
    <label>
      Draft
      <textarea
        onInput={(event) => save(event.currentTarget.value)}
        onBlur={() => save.flush()}
      />
      <span role="status">{status()}</span>
    </label>
  )
}
```

```ts
function useDebouncedCallback<T extends (...args: any[]) => any>(
  callback: T,
  delay: number,
): {
  (...args: Parameters<T>): void
  cancel: () => void // drop the waiting call
  flush: () => void // run the waiting call now
}
```

A call that still waits when the component is removed is dropped.

### useThrottledCallback

Run a function at most once per interval while its calls keep coming, for example during a drag.

```tsx
import { useThrottledCallback } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

function Pointer() {
  const x = signal(0)
  const follow = useThrottledCallback((event: PointerEvent) => x.set(event.clientX), 100)

  return <div onPointerMove={(event) => follow(event)}>x: {x()}</div>
}
```

```ts
function useThrottledCallback<T extends (...args: any[]) => any>(
  callback: T,
  delay: number,
): {
  (...args: Parameters<T>): void
  cancel: () => void
}
```

The first call runs at once. After a burst, the function runs once more with the last arguments.

### useInterval

Repeat a function, and pause it when you want.

```tsx
// @check
import { useInterval, useToggle } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

function Stopwatch() {
  const seconds = signal(0)
  const { value: running, toggle } = useToggle()

  useInterval(() => seconds.update((n) => n + 1), () => (running() ? 1000 : null))

  return (
    <button onClick={toggle}>
      {running() ? 'Pause' : 'Start'}: {seconds()} s
    </button>
  )
}
```

```ts
function useInterval(
  callback: () => void,
  delay: number | null | (() => number | null), // null pauses
): void
```

### useTimeout

Run a function once after a delay. The timer starts when the component is created.

```tsx
// @check
import { useTimeout } from '@pyreon/hooks'

function Toast(props: { message: string; onClose: () => void }) {
  const timer = useTimeout(() => props.onClose(), 3000)

  return (
    <div role="status" onMouseEnter={timer.clear} onMouseLeave={timer.reset}>
      {props.message}
    </div>
  )
}
```

```ts
function useTimeout(
  callback: () => void,
  delay: number | null, // null: no timer
): {
  reset: () => void // start again with the full delay
  clear: () => void // stop
}
```

### useTimeAgo

Show a time as “5 minutes ago” or “in 2 hours”, and keep it current. The text is in the language of the nearest locale source (an `<I18nProvider>`, `provideLocale`, the locale of a Zero route) and follows a switch. Without one it is English. Pass `formatter` for your own wording.

```tsx
// @check
import { useTimeAgo } from '@pyreon/hooks'

function Posted(props: { at: Date }) {
  const ago = useTimeAgo(() => props.at)

  return <time datetime={props.at.toISOString()}>{ago()}</time>
}
```

```ts
function useTimeAgo(
  date: Date | number | (() => Date | number),
  options?: {
    intervalMs?: number // time between updates
    formatter?: (value: number, unit: TimeUnit, isPast: boolean) => string
  },
): () => string

type TimeUnit = 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year'
```

- The text is English. For another language pass a `formatter`. It gets `0` and `'second'` for “just now”, which is less than 5 seconds.
- Without `intervalMs` the text is updated every second in the first minute, then every 30 seconds in the first hour, every 5 minutes in the first day, and every hour after that.

## Page and network state

### useOnline

Know if the browser has a network connection.

```tsx
// @check
import { Show } from '@pyreon/core'
import { useOnline } from '@pyreon/hooks'

function OfflineNote() {
  const online = useOnline()

  return (
    <Show when={() => !online()}>
      <p role="status">You are offline.</p>
    </Show>
  )
}
```

```ts
function useOnline(): () => boolean
```

The value comes from `navigator.onLine`. On the server it is `true`.

### useDocumentVisibility

Know if the user can see the browser tab, for example to stop work while it is hidden.

```tsx
import { useDocumentVisibility, useInterval } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

function TimeOnPage() {
  const visibility = useDocumentVisibility()
  const seconds = signal(0)

  useInterval(
    () => seconds.update((n) => n + 1),
    () => (visibility() === 'visible' ? 1000 : null),
  )

  return <p>You have read this page for {seconds()} s</p>
}
```

```ts
function useDocumentVisibility(): () => 'visible' | 'hidden'
```

On the server the value is `'visible'`.

### useAppState

Know if the app is in front. The value is the same on the web, iOS and Android.

```tsx
import { Show } from '@pyreon/core'
import { useAppState } from '@pyreon/hooks'

function Player() {
  const state = useAppState()

  return (
    <Show when={() => state() === 'active'} fallback={<p>Paused</p>}>
      <p>Playing</p>
    </Show>
  )
}
```

```ts
function useAppState(): () => 'active' | 'inactive' | 'background'
```

- `'active'`: visible and focused. This is also the value on the server.
- `'inactive'`: visible, but another window has the focus.
- `'background'`: hidden, for example because the user changed to another tab.

### useIdle

Know if the user has done nothing for a while.

```tsx
import { Show } from '@pyreon/core'
import { useIdle } from '@pyreon/hooks'

function AwayNote() {
  const idle = useIdle({ timeoutMs: 30_000 })

  return (
    <Show when={() => idle()}>
      <p role="status">Are you still there?</p>
    </Show>
  )
}
```

```ts
function useIdle(options?: {
  timeoutMs?: number // default: 60000
  events?: readonly string[] // events on document that count as activity
  initialState?: boolean // default: false
}): () => boolean
```

By default these events count: `mousemove`, `mousedown`, `keydown`, `touchstart`, `scroll` and `wheel`.

## Device and browser features

The hooks in this group and in [Files and camera](#files-and-camera) also work in apps for iOS and Android. There, use elements from [`@pyreon/primitives`](/docs/primitives), such as `<Text>` and `<Button onPress>`, in place of the HTML elements in the examples.

### useClipboard

Copy text to the clipboard and show for a moment that it worked.

```tsx
// @check
import { useClipboard } from '@pyreon/hooks'

function InviteCode(props: { code: string }) {
  const { copy, copied } = useClipboard()

  return <button onClick={() => copy(props.code)}>{copied() ? 'Copied' : 'Copy the code'}</button>
}
```

```ts
function useClipboard(options?: {
  timeoutMs?: number // how long copied() stays true, default: 2000
}): {
  copy: (text: string) => Promise<boolean> // false if it failed, never throws
  copied: () => boolean
  text: () => string // the last text that was copied with this hook
}
```

The hook writes to the clipboard. It does not read it. In a browser it [needs https](#hooks-that-need-https).

### useShare

Open the share dialog of the system.

```tsx
import { onMount, Show } from '@pyreon/core'
import { useShare } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

function ShareButton(props: { url: string }) {
  const share = useShare()
  const supported = signal(false)

  onMount(() => supported.set(share.canShare()))

  return (
    <Show when={() => supported()}>
      <button onClick={() => share.url(props.url)}>Share</button>
    </Show>
  )
}
```

```ts
function useShare(): {
  text: (text: string) => void
  url: (url: string) => void
  textUrl: (text: string, url: string) => void
  canShare: () => boolean
}
```

Not every browser can share. There `canShare()` is `false` and the other functions do nothing, so offer a copy button with `useClipboard` as well. In a browser the hook [needs https](#hooks-that-need-https).

### useLinking

Open a link outside the app: a web page, an e-mail, a phone number or a text message.

```tsx
import { useLinking } from '@pyreon/hooks'

function Contact() {
  const { openUrl } = useLinking()

  return <button onClick={() => openUrl('mailto:hello@example.com')}>Write to us</button>
}
```

```ts
function useLinking(): {
  openUrl: (url: string, options?: { schemes?: readonly string[] }) => void
}
```

It opens `http:`, `https:`, `mailto:`, `tel:` and `sms:` URLs on every platform (and, on web, relative paths); any other URL is not opened. In a browser the link opens in a new tab. On a web page, prefer a normal `<a href>`.

Since 0.64, one call can open another app through its own scheme. Name the scheme without the colon; upper and lower case do not matter:

```ts
openUrl('myapp://orders/42', { schemes: ['myapp'] })
```

`schemes` adds to the list above for this call only, and works the same on the web, iOS and Android. `javascript:`, `data:`, `file:`, `content:` and `intent:` URLs are never opened, even when a call names them. Write the names in your code; do not take them from the same place as the URL.

On iOS, `openUrl` needs no entry in `Info.plist`. Only if your own Swift code asks `canOpenURL` first, add the scheme to `LSApplicationQueriesSchemes`.

### useNotifications

Show a notification of the system, for example when a long task is done.

```tsx
import { useNotifications } from '@pyreon/hooks'

function ExportButton() {
  const { requestPermission, notify } = useNotifications()

  const runExport = async () => {
    requestPermission()
    const response = await fetch('/api/export', { method: 'POST' })
    if (response.ok) notify('Export finished', 'Your file is ready')
  }

  return <button onClick={runExport}>Export</button>
}
```

```ts
function useNotifications(): {
  requestPermission: () => void
  notify: (title: string, body: string) => void
}
```

- The user must give permission. `notify` asks for it if nobody has asked yet, and does nothing if the user said no.
- In a browser the hook [needs https](#hooks-that-need-https).
- For messages that a server sends, see [`usePush`](#usepush).

### useGeolocation

Follow the position of the device.

```tsx
import { useGeolocation } from '@pyreon/hooks'

function Position() {
  const geo = useGeolocation()

  return (
    <div>
      <button onClick={geo.start}>Find me</button>
      <p>
        {() => geo.latitude()}, {() => geo.longitude()}
      </p>
      <p>{() => geo.error()}</p>
    </div>
  )
}
```

```ts
function useGeolocation(options?: {
  enableHighAccuracy?: boolean // default: false
  timeout?: number // default: 10000 ms
  maximumAge?: number // accept a position up to this old, default: 0 ms
}): {
  latitude: () => number | null
  longitude: () => number | null
  accuracy: () => number | null // meters
  error: () => string | undefined
  isTracking: () => boolean
  start(): void
  stop(): void
}
```

- The hook does not start by itself, because the browser asks the user for permission. Call `start()` in a click handler. A refusal is in `geo.error()`.
- After `timeout` without a position, `geo.error()` is set. The hook keeps looking.
- On iOS, `start()` asks for the permission too. On Android the app asks for it before; without it `geo.error()` is set.
- The defaults are for browsers. In an app for iOS or Android, an option that you leave out keeps the behaviour of the platform: there is no timeout, and the hook does not check how old a position is. See [Options in an app for iOS or Android](#options-in-an-app-for-ios-or-android).
- In a browser the hook [needs https](#hooks-that-need-https).

### useDeviceMotion

Follow how the device moves and turns, for a shake gesture or a tilt control.

```tsx
import { useDeviceMotion } from '@pyreon/hooks'

function Tilt() {
  const motion = useDeviceMotion()

  return (
    <div>
      <button onClick={() => motion.start()}>Use tilt</button>
      <p>{motion.active() ? `Turning at ${Math.round(motion.rotation().x)}° per second` : 'Off'}</p>
    </div>
  )
}
```

```ts
function useDeviceMotion(): {
  supported: () => boolean
  active: () => boolean
  start: () => Promise<boolean> // false if refused or not supported, never throws
  stop: () => void
  acceleration: () => { x: number; y: number; z: number } // m/s², with gravity
  rotation: () => { x: number; y: number; z: number } // degrees per second
}
```

- Safari on iOS asks the user for permission, and only when `start()` is called from a click or a tap. Other browsers do not ask.
- In a browser the hook [needs https](#hooks-that-need-https).

### useBluetooth

Find Bluetooth devices. The hook only finds them: it does not connect to them.

```tsx
import { For, Show } from '@pyreon/core'
import { useBluetooth } from '@pyreon/hooks'

function Devices() {
  const bluetooth = useBluetooth()

  return (
    <div>
      <button onClick={() => bluetooth.scan()}>
        {bluetooth.scanning() ? 'Searching…' : 'Search'}
      </button>
      <ul>
        <For each={bluetooth.devices()} by={(device) => device.id}>
          {(device) => <li>{device.name || device.id}</li>}
        </For>
      </ul>
      <Show when={() => bluetooth.error() !== ''}>
        <p>{bluetooth.error()}</p>
      </Show>
    </div>
  )
}
```

```ts
function useBluetooth(): {
  supported: () => boolean
  scanning: () => boolean
  devices: () => { id: string; name: string }[] // in the order they were found, each one once
  error: () => string // '' if there is none
  scan: () => Promise<void>
  stopScan: () => void
}
```

- In a browser, `scan()` opens a dialog where the user chooses one device. `devices()` then has this one device. A closed dialog sets `error()`.
- `supported()` is `false` in browsers without Web Bluetooth. The hook [needs https](#hooks-that-need-https) there.

### useAudioRecorder

Record from the microphone.

```tsx
import { Show } from '@pyreon/core'
import { useAudioRecorder } from '@pyreon/hooks'
import { effect, onCleanup, signal } from '@pyreon/reactivity'

function VoiceNote() {
  const recorder = useAudioRecorder()
  const clip = signal<string | null>(null)

  // Release the file in memory when there is a new recording, and at the end.
  effect(() => {
    const uri = clip()
    if (uri !== null) onCleanup(() => URL.revokeObjectURL(uri))
  })

  const toggle = async () => {
    if (recorder.recording()) clip.set(await recorder.stop())
    else await recorder.start()
  }

  return (
    <div>
      <button onClick={toggle}>{recorder.recording() ? 'Stop' : 'Record'}</button>
      <p>{recorder.error()}</p>
      <Show when={() => clip() !== null}>
        <audio controls src={clip() ?? ''} />
      </Show>
    </div>
  )
}
```

```ts
function useAudioRecorder(): {
  supported: () => boolean
  recording: () => boolean
  start: () => Promise<boolean> // false if the user refused, never throws
  stop: () => Promise<string | null> // a URL, or null if nothing was recorded
  error: () => string // '' if there is none
}
```

- The user must allow the microphone. The hook lets go of it after `stop()` and when the component is removed.
- In a browser the URL is an [object URL](#files-and-camera), so the example releases it. On iOS and Android it is the URL of a file.
- In a browser the hook [needs https](#hooks-that-need-https).

### useSpeech

Read a text aloud with the voice of the system.

```tsx
import { useSpeech } from '@pyreon/hooks'

function ReadAloud(props: { text: string }) {
  const speech = useSpeech()

  return (
    <button onClick={() => (speech.speaking() ? speech.stop() : speech.speak(props.text))}>
      {speech.speaking() ? 'Stop' : 'Read aloud'}
    </button>
  )
}
```

```ts
function useSpeech(): {
  supported: () => boolean
  speaking: () => boolean
  speak: (text: string) => Promise<boolean> // false if not supported
  stop: () => void
}
```

- A new `speak()` replaces the text that is being read. Speech stops when the component is removed.
- There is no option for speed, pitch or voice, because browsers, iOS and Android define them differently. The hook does not listen: there is no speech recognition.

### useWakeLock

Keep the screen on, for a video, a map or a recipe.

```tsx
// @check
import { useWakeLock } from '@pyreon/hooks'

function CookingMode() {
  const wake = useWakeLock()

  return (
    <button onClick={() => (wake.active() ? wake.release() : wake.request())}>
      {wake.active() ? 'Let the screen turn off' : 'Keep the screen on'}
    </button>
  )
}
```

```ts
function useWakeLock(): {
  supported: () => boolean
  active: () => boolean
  request: () => Promise<boolean> // false if it was not possible, never throws
  release: () => Promise<void>
}
```

- A browser ends the lock when the tab is hidden. The hook asks for it again when the tab is visible. The lock ends when the component is removed.
- In a browser the hook [needs https](#hooks-that-need-https).

### useHaptics

Give a short vibration as feedback for a tap.

```tsx
import { useHaptics } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

function LikeButton() {
  const haptics = useHaptics()
  const likes = signal(0)

  const like = () => {
    haptics.impact('light')
    likes.update((n) => n + 1)
  }

  return <button onClick={like}>Like ({likes()})</button>
}
```

```ts
function useHaptics(): {
  impact: (style?: 'light' | 'medium' | 'heavy' | 'soft' | 'rigid') => void // default: 'medium'
  notification: (type: 'success' | 'warning' | 'error') => void
  selection: () => void
}
```

In a browser it uses `navigator.vibrate`. Where that is missing, nothing happens.

### useBiometrics

Ask the user for a face or a fingerprint, on iOS (Face ID, Touch ID) and Android (BiometricPrompt).

```tsx
import { useBiometrics } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

function Unlock() {
  const biometrics = useBiometrics()
  const status = signal('Locked')

  const unlock = async () => {
    const ok = await biometrics.authenticate('Unlock your notes')
    status.set(ok ? 'Unlocked' : 'Not recognized')
  }

  return <button onClick={unlock}>{status()}</button>
}
```

```ts
function useBiometrics(): {
  authenticate: (reason: string) => Promise<boolean>
  supported: () => boolean
}
```

In a browser `authenticate` always gives `false`, because the browser can do this only together with your server. There, use [passkeys](/docs/auth). `supported()` tells you if the browser knows WebAuthn.

### useDeviceInfo

Know the platform, the kind of input and the size of the screen.

```tsx
import { useDeviceInfo } from '@pyreon/hooks'

function SupportInfo() {
  const device = useDeviceInfo()

  return (
    <p>
      {device.platform()} {device.model()} {device.osVersion()}
    </p>
  )
}
```

```ts
function useDeviceInfo(): {
  platform: () => 'web' | 'ios' | 'android'
  model: () => string // '' in a browser
  osVersion: () => string // '' in a browser
  isTouch: () => boolean
  screen: () => { width: number; height: number; scale: number }
}
```

- `model()` and `osVersion()` are empty in a browser, because browsers do not give them reliably.
- In a browser the values are read once, when the component is created. On iOS and Android, `screen()` also follows a fold or a rotation.

## Files and camera

In a browser, `useImagePicker`, `useFilePicker`, `useCamera` and `useAudioRecorder` give you an object URL such as `blob:https://…`. The file stays in memory until you call `URL.revokeObjectURL(uri)` or the page is closed, and the hooks do not call it. Do it when you no longer show the file, as the examples do. On iOS and Android the result is the address of a file, and there is nothing to release.

### useImagePicker

Let the user choose a picture.

```tsx
import { Show } from '@pyreon/core'
import { useImagePicker } from '@pyreon/hooks'
import { effect, onCleanup, signal } from '@pyreon/reactivity'

function Avatar() {
  const picker = useImagePicker()
  const picture = signal<string | null>(null)

  // Release the file in memory when another one is chosen, and at the end.
  effect(() => {
    const uri = picture()
    if (uri !== null) onCleanup(() => URL.revokeObjectURL(uri))
  })

  const choose = async () => {
    const uri = await picker.pick()
    if (uri !== null) picture.set(uri)
  }

  return (
    <div>
      <button onClick={choose}>Choose a picture</button>
      <Show when={() => picture() !== null}>
        <img src={picture() ?? ''} alt="Your avatar" />
      </Show>
    </div>
  )
}
```

```ts
function useImagePicker(): {
  pick: () => Promise<string | null>
  supported: () => boolean
}
```

- The result is a URI, or `null` if the user cancels. The promise never rejects.
- To upload the picture, pass the URI to [`fileFromUri`](#filefromuri).
- iOS uses `PHPickerViewController`, Android the Photo Picker, a browser a file input. None of them needs permission for the photo library.

### useFilePicker

Let the user choose a file of any kind.

```tsx
import { useFilePicker } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

function Import() {
  const files = useFilePicker()
  const status = signal('No file yet')

  const choose = async () => {
    const uri = await files.pick(['application/pdf', '.csv'])
    status.set(uri === null ? 'Cancelled' : 'File chosen')
  }

  return (
    <div>
      <button onClick={choose}>Choose a file</button>
      <p>{status()}</p>
    </div>
  )
}
```

```ts
function useFilePicker(): {
  pick: (accept?: readonly string[]) => Promise<string | null>
  supported: () => boolean
}
```

- `accept` takes MIME types such as `'application/pdf'` or `'image/*'`, and extensions such as `'.csv'`. Without it, every file can be chosen.
- The result is a URI, or `null` if the user cancels. The promise never rejects.
- iOS uses `UIDocumentPickerViewController`, Android the Storage Access Framework, a browser a file input. None of them needs a storage permission. The hook does not save files.

### useCamera

Take a photo with the camera app of the device.

```tsx
import { Show } from '@pyreon/core'
import { useCamera } from '@pyreon/hooks'
import { effect, onCleanup, signal } from '@pyreon/reactivity'

function Receipt() {
  const camera = useCamera()
  const photo = signal<string | null>(null)

  // Release the file in memory when another one is chosen, and at the end.
  effect(() => {
    const uri = photo()
    if (uri !== null) onCleanup(() => URL.revokeObjectURL(uri))
  })

  const shoot = async () => {
    const uri = await camera.capture()
    if (uri !== null) photo.set(uri)
  }

  return (
    <div>
      <button onClick={shoot}>Take a photo</button>
      <Show when={() => photo() !== null}>
        <img src={photo() ?? ''} alt="Receipt" />
      </Show>
    </div>
  )
}
```

```ts
function useCamera(): {
  capture: () => Promise<string | null>
  supported: () => boolean
}
```

- The result is a URI, or `null` if the user cancels or there is no camera. The promise never rejects.
- In a browser it is a file input with `capture`. A desktop browser usually shows a file dialog instead.
- A camera view inside your own screen is not part of this hook. On iOS and Android, build it with `useNativeModule` from `@pyreon/primitives`.

### fileFromUri

Turn the URI from a picker or the camera into a `File` that you can upload. The URI only points to the file: if you send the URI itself, the server receives a short text.

```tsx
import { fileFromUri, useImagePicker } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

function AvatarUpload() {
  const picker = useImagePicker()
  const status = signal('')

  const upload = async () => {
    const uri = await picker.pick()
    if (uri === null) return
    try {
      const body = new FormData()
      body.append('avatar', await fileFromUri(uri, { name: 'avatar.jpg' }))
      const response = await fetch('/api/avatar', { method: 'POST', body })
      status.set(response.ok ? 'Saved' : 'Not saved')
    } catch {
      status.set('Not saved')
    } finally {
      URL.revokeObjectURL(uri)
    }
  }

  return (
    <div>
      <button onClick={upload}>Change the picture</button>
      <span role="status">{status()}</span>
    </div>
  )
}
```

```ts
function fileFromUri(uri: string, options?: { name?: string; type?: string }): Promise<File>
```

- In a browser the default is the name and type of the file that the user chose. On iOS and Android the name can differ from the original, so pass `name`, and `type` if the server needs it.
- The promise rejects if the URI cannot be read.
- For an upload that also works on iOS and Android, see [Uploading a picked file](/docs/http#uploading-a-picked-file). There the file is sent from disk and not read into memory.

## Data and app services

You can use these hooks in one component for the web, iOS and Android. For that reason the examples use `<Text>`, `<Button>` and `<Stack>` from [`@pyreon/primitives`](/docs/primitives). In an app for the web only, HTML elements work as well.

Each call of `useAuth`, `useMap`, `usePush`, `usePayments`, `useWebSocket` or `useBackgroundTasks` creates its own state. To share it, call the hook once in a parent and pass the result down with props or [context](/docs/core#context).

### useFetch

Load JSON when the component is created.

```tsx
// @check
import { For, Show } from '@pyreon/core'
import { useFetch } from '@pyreon/hooks'
import { Stack, Text } from '@pyreon/primitives'

type Quote = { id: number; text: string }

function Quotes() {
  const quotes = useFetch<Quote[]>('/api/quotes.json')

  return (
    <Stack>
      <Show when={() => quotes.pending()}>
        <Text>Loading…</Text>
      </Show>
      <Show when={() => quotes.error() !== undefined}>
        <Text>The quotes could not be loaded.</Text>
      </Show>
      <For each={() => quotes.data() ?? []} by={(quote) => quote.id}>
        {(quote) => <Text>{quote.text}</Text>}
      </For>
    </Stack>
  )
}
```

```ts
function useFetch<T>(
  source: string | PromiseLike<T>,
  init?: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
    headers?: Record<string, string>
    body?: string
  },
): {
  data: Signal<T | undefined>
  error: Signal<unknown>
  pending: Signal<boolean>
  refetch: () => void
}
```

- `refetch()` cancels the request before it, and so does removing the component. The request does not run on the server: the page is rendered in the loading state.
- An HTTP status such as 404 or 500 sets `error()`.
- `source` can be a promise, such as an endpoint call of [`@pyreon/http`](/docs/http): `useFetch(getUser({ params: { id: '1' } }))`. Then `refetch()` does nothing.
- `init` is read once. For iOS and Android, write `method` as a literal. If a header changes later, such as a token after sign-in, use `@pyreon/query`.
- There is no cache and no retry. For these, use [`@pyreon/query`](/docs/query).

### useWebSocket

Receive and send text over a WebSocket. It connects when the component is created and closes when the component is removed.

```tsx
import { useWebSocket } from '@pyreon/hooks'
import { Text } from '@pyreon/primitives'

function Feed() {
  const socket = useWebSocket('wss://example.com/feed')

  return <Text>{() => (socket.isConnected() ? socket.lastMessage() : 'Connecting…')}</Text>
}
```

```ts
function useWebSocket(
  url: string,
  options?: {
    autoConnect?: boolean // default: true
    maxMessages?: number // keep only the newest ones, default: all
  },
): {
  isConnected: () => boolean
  lastMessage: () => string | null
  messages: () => string[]
  error: () => string | undefined
  connect(): void // does nothing if the socket is open
  send(text: string): void // does nothing if the socket is not open
  close(): void
}
```

- The hook does not connect again after a lost connection. Call `connect()` for that.
- Set `maxMessages` for a feed that runs for a long time. Binary messages are ignored.

### useDatabase

Store small records on the device. In a browser they are in `localStorage`, in an app for iOS or Android in a store on the device.

```tsx
import { onMount } from '@pyreon/core'
import { useDatabase } from '@pyreon/hooks'
import { Button, Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

function Notes() {
  const db = useDatabase()
  const count = signal(0)
  const problem = signal('')

  onMount(() => {
    count.set(db.count('notes'))
  })

  const add = () => {
    const saved = db.insert('notes', { id: String(Date.now()), fields: { text: 'New note' } })
    problem.set(saved ? '' : 'This note is not saved. The storage may be full.')
    count.set(db.count('notes'))
  }

  return (
    <Stack>
      <Text>Notes: {count()}</Text>
      <Button onPress={add}>Add a note</Button>
      <Text>{problem()}</Text>
    </Stack>
  )
}
```

```ts
type PyreonRecord = { readonly id: string; readonly fields: Readonly<Record<string, string>> }

function useDatabase(options?: {
  perUser?: boolean // false: resetScope('user') keeps the records, default: true
}): {
  insert(collection: string, record: PyreonRecord): boolean // true: saved. Replaces a record with the same id
  get(collection: string, id: string): PyreonRecord | null
  all(collection: string): PyreonRecord[]
  delete(collection: string, id: string): boolean // true: it was there and is gone for good
  find(collection: string, field: string, equals: string): PyreonRecord[]
  count(collection: string): number
}
```

- The records are not signals. After a change, read them again into a signal, as in the example.
- All fields are strings. A value that JSON cannot hold, such as a `BigInt`, makes `insert` throw. On the server the store is empty, and `insert` answers `false`.
- `insert` answers `false` when the record is not saved: the storage is full, or the browser blocks it. The record can still be read until the page is reloaded or the app is closed. To try again, insert it again. The next change of the same collection that leaves room for it saves it too, unless another tab has saved a newer record with that id. If the storage could not be read when you inserted the record, and it has a record with that id that the app did not know, the saved one counts.
- `delete` answers `false` when there is no such record, or when the change is not saved. In the second case the record is back after a reload, unless a later change of the same collection saves the deletion too. A full storage takes a delete, also while a larger record waits for room. On iOS and Android there must be room to write the file of the collection once more.
- `all` and `find` give the records in the order in which they were inserted. On the web a record that had to wait for room comes after the others.
- On iOS and Android each collection is a file in the `PyreonDatabase` folder of the app. It has the name of the collection. The letters a to z and A to Z, the digits, `-` and `_` stay, and every other character is a code: `my list` is in `my=0020list.json`. A name has room for 50 codes, and an emoji is two. On a Mac and in the iOS Simulator two names that differ only in capitals have one file. If your app deletes the file, the collection is empty.
- A private window saves the records and deletes them when it is closed. The browser does not say so, and `insert` answers `true` there.
- A browser may write `localStorage` to the disk a few seconds later. If it crashes before that, a change can be missing after `true`.
- If two browser tabs change the same collection at the same moment, one can write over the other. Records can be lost that way, also after `true`.
- Since 0.64 `insert` answers, and `delete` answers `false` for a change that is not saved. Before, `insert` returned nothing.
- For values that are signals, use [`@pyreon/storage`](/docs/storage).
- In an app for iOS or Android, `resetScope('user')` does not delete the records, so `perUser` can only be `false` there. Delete them in your own sign-out.

### useSecureStorage

Store auth tokens, API keys and other secrets. Use it instead of `useStorage` for them, because every script on your page can read `localStorage`.

```tsx
// @check
import { onMount } from '@pyreon/core'
import { useSecureStorage } from '@pyreon/hooks'
import { Button, Field, Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

function ApiKey() {
  const secrets = useSecureStorage()
  const key = signal('')
  const saved = signal(false)

  onMount(() => {
    saved.set(secrets.contains('api-key'))
  })

  const save = () => {
    saved.set(secrets.write('api-key', key()))
  }

  return (
    <Stack>
      <Field placeholder="API key" value={key()} onChangeText={(text) => key.set(text)} />
      <Button onPress={save}>Save the key</Button>
      <Text>{saved() ? 'A key is saved' : 'No key yet'}</Text>
    </Stack>
  )
}
```

```ts
function useSecureStorage(options?: { accessibility?: SecureStorageAccessibility }): {
  write(key: string, value: string): boolean // the key comes first
  read(key: string): string | null
  remove(key: string): boolean
  contains(key: string): boolean
}
```

| Where | The secrets are in | They last until |
| ----- | ------------------ | --------------- |
| iOS | Keychain | you remove them |
| Android | encrypted storage, with a key from the Keystore | you remove them |
| Browser | memory, because a browser has no store for secrets | the page is reloaded |
| Server | nowhere: `read` gives `null`, `write` gives `false` | – |

The methods are not signals: read a secret where you need it, for example `secrets.read('api-key')` for the header of a request.

**Secrets stay on the device.** On iOS every item is stored with `kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly` unless you pass another class: readable from the first unlock after a boot (background refresh, push handlers and background tasks can read a token while the screen is locked), never restored onto another device from an encrypted backup or a device-to-device transfer, never synced to iCloud Keychain. A user who moves to a new phone signs in again there. Items written by 0.55 and earlier (`AfterFirstUnlock`, which an encrypted backup moved) are re-protected in place the next time they are read or written; the item is never deleted to change its class, so a refused upgrade leaves the secret readable and is retried on the next access.

| `accessibility` | iOS | Android | Web / server |
| --- | --- | --- | --- |
| `'afterFirstUnlockThisDeviceOnly'` (default) | readable after the first unlock; stays on the device | the same (what Android always does) | ignored |
| `'afterFirstUnlock'` | readable after the first unlock; **moves** with an encrypted backup (the 0.55 behaviour) | stays on the device: the Keystore key is never backed up | ignored |
| `'whenUnlocked'` | readable only while unlocked; moves with an encrypted backup | as the default: the unlock requirement is not enforced | ignored |
| `'whenUnlockedThisDeviceOnly'` | readable only while unlocked; stays on the device | as the default: the unlock requirement is not enforced | ignored |
| `'whenPasscodeSetThisDeviceOnly'` | readable only while unlocked on a device with a passcode; deleted when the passcode is removed | as the default | ignored |

The value must be a string literal for the native compiler to read it (anything else warns and keeps the default; `undefined` is the default). When the Keychain refuses to apply the class to an existing item, `read` still returns the value, `write` returns `false` if the requested class is stricter than the one the item keeps (nothing is written, the previous value stays readable), and one `[Pyreon]` warning per key names the item and both classes. `'whenPasscodeSetThisDeviceOnly'` writes fail on a device without a passcode, which includes most simulators. A `whenUnlocked…` class makes the secret unreadable to work that runs while the device is locked, so keep refresh tokens on the default. Use one class per key: a store with another class re-protects the item when it reads it. On Android the values are encrypted with an AndroidKeyStore key that never leaves the device, and the `create-multiplatform` scaffold excludes the encrypted file (`pyreon_secure.xml`) from backups and device transfer; an existing app adds the same `res/xml/backup_rules.xml` and `res/xml/data_extraction_rules.xml` (see the [multiplatform guide](/docs/multiplatform)).

Upgrading from 0.55, including what users notice after a restore and how to keep the old class: [Secure storage stays on the device](/docs/upgrading-to-v1#secure-storage-stays-on-the-device).

**Encryption keys for backed-up data.** If you keep the key of data that IS backed up (an encrypted database, end-to-end encryption keys) in `useSecureStorage`, a restore or device transfer brings the data back without the key, and the data is permanently unreadable. Choose deliberately: `accessibility: 'afterFirstUnlock'` so the key travels with the backup (iOS; on Android the Keystore key never travels, so exclude the data there), or exclude the encrypted data from backup too.

### useAuth

Hold the sign-in state: who is signed in, and if a sign-in is running or has failed. The hook does not sign anybody in, your code does and reports the result.

```tsx
// @check
import { Show } from '@pyreon/core'
import { useAuth } from '@pyreon/hooks'
import { Button, Field, Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

function Account() {
  const auth = useAuth<{ name: string }>()
  const name = signal('')

  // This example accepts every name. In your app, ask your server here.
  const signIn = () => {
    if (name() === '') auth.signInFailed('Enter your name')
    else auth.signInSucceeded({ name: name() })
  }

  return (
    <Stack>
      <Show
        when={() => auth.status() === 'signedIn'}
        fallback={
          <Stack>
            <Field placeholder="Name" value={name()} onChangeText={(text) => name.set(text)} />
            <Button onPress={signIn}>Sign in</Button>
          </Stack>
        }
      >
        <Text>Welcome, {() => auth.user()?.name}</Text>
        <Button onPress={() => auth.signOut()}>Sign out</Button>
      </Show>
      <Text>{() => auth.error()}</Text>
    </Stack>
  )
}
```

```ts
function useAuth<User = unknown>(): {
  status: () => 'signedOut' | 'signingIn' | 'signedIn' | 'error'
  user: () => User | null
  error: () => string | undefined
  isAuthenticated: () => boolean // status() is 'signedIn'
  pending: () => boolean // status() is 'signingIn'
  beginSignIn(): void
  signInSucceeded(user: User): void
  signInFailed(failure: string): void
  signOut(): void
}
```

- Around a request to your server, call `beginSignIn()` before it and `signInSucceeded(user)` or `signInFailed(text)` after it.
- `beginSignIn` and `signInFailed` keep the current `user()`, so the page stays as it is while you refresh a token. Only `signOut` removes the user.
- The hook does not store the token. Use [`useSecureStorage`](#usesecurestorage) for that, and remove the token when the user signs out. In a browser such a token is gone after a reload: use a session cookie from your server there.
- For a complete sign-in with sessions, see [`@pyreon/auth`](/docs/auth).

### useMap

Hold the state of a map: the camera, the markers and the selected marker.

```tsx
import { onMount } from '@pyreon/core'
import { useMap } from '@pyreon/hooks'
import { Button, Stack, Text } from '@pyreon/primitives'

function Places() {
  const map = useMap()

  onMount(() => {
    map.moveTo(51.5, -0.1, 12)
    map.addMarker({ id: 'museum', latitude: 51.519, longitude: -0.127, title: 'Museum' })
  })

  return (
    <Stack>
      <Text>Selected: {() => map.selectedMarker()?.title ?? 'none'}</Text>
      <Button onPress={() => map.selectMarker('museum')}>Select the museum</Button>
    </Stack>
  )
}
```

```ts
type PyreonMapCamera = { latitude: number; longitude: number; zoom: number }
type PyreonMapMarker = { id: string; latitude: number; longitude: number; title?: string }

function useMap(options?: { camera?: PyreonMapCamera; markers?: PyreonMapMarker[] }): {
  camera: () => PyreonMapCamera
  markers: () => PyreonMapMarker[]
  selectedMarkerId: () => string | null
  selectedMarker: () => PyreonMapMarker | null
  setCamera(camera: PyreonMapCamera): void
  moveTo(latitude: number, longitude: number, zoom?: number): void // keeps the zoom if you leave it out
  setMarkers(markers: PyreonMapMarker[]): void
  addMarker(marker: PyreonMapMarker): void // replaces a marker with the same id
  removeMarker(id: string): void
  selectMarker(id: string | null): void
}
```

The hook does not draw the map. In a browser, `<MapView map={map} />` from `@pyreon/hooks` shows the state on a map from OpenStreetMap, or pass `map.camera()` and `map.markers()` to another map library. For iOS and Android, see [`MapView` in the reference](/docs/reference/hooks#mapview-component).

### usePush

Hold the state of push notifications: the token of the device, the permission and the notifications that arrived.

```tsx
import { usePush } from '@pyreon/hooks'
import { Text } from '@pyreon/primitives'

function PushStatus() {
  const push = usePush()

  return <Text>{() => (push.isAuthorized() ? `Token: ${push.token()}` : 'Not authorized')}</Text>
}
```

```ts
type PyreonPushNotification = {
  readonly title: string | null
  readonly body: string | null
  readonly data: Readonly<Record<string, string>>
}

function usePush(): {
  token: () => string | null // null until the device is registered
  isAuthorized: () => boolean
  lastNotification: () => PyreonPushNotification | null
  notifications: () => PyreonPushNotification[]
  error: () => string | undefined
  isRegistered: () => boolean // between start and stop, not a signal
  start(register: (handlers: PyreonPushHandlers) => () => void): void
  stop(): void
  // to report a result yourself:
  tokenReceived(token: string): void
  notificationReceived(notification: PyreonPushNotification): void
  authorize(granted: boolean): void
  fail(failure: string): void
}
```

In a browser nothing arrives until you connect your push service. `push.start(register)` calls your `register` function with four handlers. The function connects the service and returns another function that disconnects it:

```tsx
import { onMount } from '@pyreon/core'
import { type PyreonPushHandlers, usePush } from '@pyreon/hooks'

function connectPush(handlers: PyreonPushHandlers) {
  const onMessage = (event: MessageEvent) => {
    handlers.onNotification({ title: event.data.title, body: event.data.body, data: {} })
  }

  navigator.serviceWorker.addEventListener('message', onMessage)
  return () => navigator.serviceWorker.removeEventListener('message', onMessage)
}

function News() {
  const push = usePush()

  onMount(() => push.start(connectPush))

  return <p>{() => push.lastNotification()?.title ?? 'No news yet'}</p>
}
```

- **The connection ends with the component.** The function that you return runs once: when the component is removed, or earlier when you call `push.stop()`. To stay connected in the whole app, call `usePush()` in your top component.
- The other handlers are `onToken`, `onAuthorization` and `onError`.
- In this example your service worker sends each message to the page with `client.postMessage({ title, body })`.

### usePayments

Sell products inside the app: load the products, start a purchase, and know what the user owns.

```tsx
import { onMount } from '@pyreon/core'
import { usePayments } from '@pyreon/hooks'
import { Button, Stack, Text } from '@pyreon/primitives'

function Upgrade() {
  const payments = usePayments()

  onMount(() => payments.connectStore(['pro', 'coins']))

  return (
    <Stack>
      <Text>{payments.owns('pro') ? 'Pro is unlocked' : 'You have the free plan'}</Text>
      <Button onPress={() => payments.purchase('pro')}>Buy Pro</Button>
      <Button onPress={() => payments.restore()}>Restore purchases</Button>
    </Stack>
  )
}
```

```ts
function usePayments(): {
  products: () => PyreonProduct[] // { id, displayName, price }
  ownedProductIds: () => ReadonlySet<string>
  purchasing: () => string | null // the product that is being bought
  error: () => string | undefined
  owns(productId: string): boolean
  purchase(productId: string): void
  restore(): void
  connectStore(productIds: readonly string[]): void // the store of the platform
  connect(register: () => PyreonPaymentActions): void // your own payment provider
  // to report a result, see below:
  productsStarted(): PyreonProductsLoad
  productsLoaded(load: PyreonProductsLoad, products: readonly PyreonProduct[]): void
  productsFailed(load: PyreonProductsLoad, failure: string): void
  purchaseStarted(productId: string): PyreonPurchase
  purchaseSucceeded(purchase: PyreonPurchase): void
  purchaseFailed(purchase: PyreonPurchase, failure: string): void
  restoreStarted(): PyreonRestore
  restored(restore: PyreonRestore, productIds: readonly string[]): void
  restoreFailed(restore: PyreonRestore, failure: string): void
  entitled(productIds: readonly string[]): void
}
```

`connectStore(productIds)` connects the store of the platform without more code:

- **iOS**: StoreKit 2. The products load in the order in which you pass them. `purchase(id)` runs `Product.purchase()` and finishes the verified transaction. What the user owns comes from the store, when it connects and after `restore()`. The hook also follows transactions that arrive later.
- **Android**: Google Play Billing is not included. `connectStore` sets `error()`, and the compiler prints a warning.
- **Browser**: there is no store. `connectStore` sets `error()` and prints a warning during development.

On Android and in a browser, connect your payment provider with `connect`. Here `shop` stands for your provider:

```tsx
payments.connect(() => ({
  purchase: (purchase) =>
    shop.buy(purchase.productId).then(
      () => payments.purchaseSucceeded(purchase),
      (error) => payments.purchaseFailed(purchase, String(error)),
    ),
  restore: (restore) =>
    shop.restorePurchases().then(
      (ids) => payments.restored(restore, ids),
      (error) => payments.restoreFailed(restore, String(error)),
    ),
}))
```

**Report each result with the object that you received.** Your `purchase` and `restore` functions receive an object that stands for this one operation. Pass it back with the result. Then a slow answer to an older operation does not end a newer one and does not hide its error. What was bought still counts as owned. For the product list, call `productsStarted()` first and pass its result to `productsLoaded` or `productsFailed`. The [usePayments reference](/docs/reference/hooks#usepayments-hook) has the full rule and says what clears `error()`.

**Check the purchase on your server too.** `owns()` tells you what the device knows, and it is right for showing or hiding a button. Before your server sends anything that costs money, it has to ask the store or the payment provider itself.

`ownedProductIds()` only grows. After a refund or the end of a subscription, the product stays in the set until the app starts again and reads the purchases from the store.

### useBackgroundTasks

Run a named task as soon as the system has time, or repeat it.

```tsx
import { useBackgroundTasks } from '@pyreon/hooks'
import { Button, Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

function Sync() {
  const tasks = useBackgroundTasks()
  const synced = signal(0)

  return (
    <Stack>
      <Button onPress={() => tasks.schedule('sync', () => synced.set(synced() + 1))}>
        Sync later
      </Button>
      <Text>Runs: {() => tasks.runs()}</Text>
    </Stack>
  )
}
```

```ts
function useBackgroundTasks(): {
  runs: () => number // finished runs since the component was created
  lastRun: () => string // the name of the last task that ran, or ''
  isScheduled(name: string): boolean
  schedule(name: string, run: () => void): void
  schedulePeriodic(name: string, everyMinutes: number, run: () => void): void // at least 15
  cancel(name: string): void
}
```

| Target | Runs a task with | Runs outside the foreground |
| --- | --- | --- |
| Android | WorkManager (unique work per name) | Yes; a run with no mounted screen to own it is retried |
| iOS | The main queue and a run-loop timer, while the screen is shown | No: BGTaskScheduler is not used, and the compiler warns by name |
| Web | `requestIdleCallback` (or a 0 ms timer) and `setInterval`, while the page is open | No: a one-time development warning says so |

- A second task with the same name replaces the first one.
- `run` is not async: the run counts as finished when the function returns. You can start async work in it and put the result into a signal.

### useCrashReporter

Record an error that nobody caught, and know about it after the next start of the app.

```tsx
import { onMount, Show } from '@pyreon/core'
import { useCrashReporter } from '@pyreon/hooks'
import { Button, Stack, Text } from '@pyreon/primitives'

function CrashNotice() {
  const crash = useCrashReporter()

  onMount(() => crash.start())

  return (
    <Show when={() => crash.hadCrash()}>
      <Stack>
        <Text>Something went wrong last time. We are sorry.</Text>
        <Button onPress={() => crash.clear()}>Close</Button>
      </Stack>
    </Show>
  )
}
```

```ts
function useCrashReporter(): {
  hadCrash: () => boolean
  lastCrash: () => string // the report as JSON, or ''
  start(): void // read the last report and listen for errors
  recordError(message: string): void // record an error that you caught
  breadcrumb(message: string): void // a note for the next report, at most 32 are kept
  clear(): void // forget the last report
}

function setCrashTransport(send: ((report: string) => void) | undefined): void
```

- **Call `start()` in `onMount` of your top component.** It listens until this component is removed.
- **A report stays until you call `clear()`.** Until then every start of the app finds it again, `hadCrash()` is `true`, and the report is sent again.
- **`recordError` stores a report too.** After it, `hadCrash()` is `true` on the next start, although the app did not stop.

On the web, to send reports to a service such as Sentry or to your own server, call `setCrashTransport(send)` from `@pyreon/hooks`. `send` gets the last report as JSON when `start()` finds one, and the message of each `recordError`. Pass `undefined` to stop.

A report is this object, the same on the web, iOS and Android:

```ts
interface CrashReport {
  platform: 'web' | 'ios' | 'macos' | 'android'
  message: string
  stack: string            // minified / obfuscated in a native release build
  breadcrumbs: string[]    // oldest first, at most 32
  timestamp: string        // ISO-8601
  // native only — which build crashed:
  build?: { appId: string; version: string; buildNumber: string; mappingId?: string }
  image?: { name: string; uuid: string; loadAddress: string; arch: string } // iOS
  addresses?: string[]     // iOS: raw return addresses (hex)
}
```

A native release stack is unreadable by design (R8 renames classes; an iOS release binary reports addresses). The `build` / `image` fields name the exact build, so `pyreon-native symbolicate crash.json --symbols=symbols` can pick that build's retained R8 `mapping.txt` or dSYM and print the original classes, methods and lines — see [Readable crash stacks](/docs/native-packages#readable-crash-stacks-symbolicate).

## Component helpers

You need these only sometimes. A Pyreon component runs once, so most reasons to use them in React do not exist here.

### useUpdateEffect

Run code when a value changes, but not when the component is created.

```tsx
import { useUpdateEffect } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

function Volume() {
  const volume = signal(50)

  useUpdateEffect(volume, (value) => {
    localStorage.setItem('volume', String(value))
  })

  return (
    <input
      type="range"
      value={volume()}
      onInput={(event) => volume.set(event.currentTarget.valueAsNumber)}
    />
  )
}
```

```ts
function useUpdateEffect<T>(
  source: () => T,
  callback: (newValue: T, oldValue: T | undefined) => undefined | (() => void),
): void
```

- The order is source first, callback second. This is not the order of React's `useEffect`.
- Only `source` is followed, not the signals that the callback reads.
- Write the callback with braces. It can return a function that cleans up before the next change, and nothing else, so an `async` function is a type error.

### useMergedRef

Give one element to two refs, for example to your own ref and to the one that the parent passed.

```tsx
// @check
import { elementRef } from '@pyreon/core'
import { useMergedRef } from '@pyreon/hooks'

function TextField(props: { inputRef?: (el: HTMLInputElement | null) => void }) {
  const input = elementRef<HTMLInputElement>()
  const ref = useMergedRef(input, props.inputRef)

  return (
    <div>
      <input ref={ref} aria-label="Name" />
      <button type="button" onClick={() => input()?.focus()}>
        Edit the name
      </button>
    </div>
  )
}
```

```ts
function useMergedRef<T>(
  ...refs: (((el: T | null) => void) | { current: T | null } | undefined)[]
): (el: T | null) => void
```

Every ref gets the element when it is added and `null` when it is removed.

### useLatest

Put a value into an object with a `current` property. The object does not follow later changes. React libraries have a hook with this name that does: there the component runs again and stores the new value. A Pyreon component runs once.

```tsx
// @check
import { useLatest } from '@pyreon/hooks'

function SaveButton(props: { onSave: () => void }) {
  const save = useLatest(() => props.onSave())

  return <button onClick={() => save.current()}>Save</button>
}
```

```ts
function useLatest<T>(value: T): { readonly current: T }
```

You rarely need it. In Pyreon, `props.onSave` and a signal always give the current value when you read them, so read them in the callback.

### useIsomorphicLayoutEffect

Another name for [`onMount`](/docs/core#onmount), for code that comes from React. You can measure an element in it, [as in `onMount`](/docs/core#focus-and-measure) (since 0.62; in 0.61 measure in a `queueMicrotask`):

```tsx
import { elementRef } from '@pyreon/core'
import { useIsomorphicLayoutEffect } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

function Measured() {
  const box = elementRef<HTMLDivElement>()
  const width = signal(0)

  useIsomorphicLayoutEffect(() => {
    width.set(box()?.getBoundingClientRect().width ?? 0)
  })

  return <div ref={box}>{width()} px wide at the start</div>
}
```

```ts
function useIsomorphicLayoutEffect(fn: () => void | (() => void)): void
```

It does not run on the server, and it does not run again when a signal changes. In new code use `onMount`.

## Combine hooks

A dialog of your own needs several hooks at once. The parent shows this one inside `<Show>`, so everything ends when the dialog is removed:

```tsx
import { elementRef, onMount, type VNodeChild } from '@pyreon/core'
import { useClickOutside, useFocusTrap, useKeyboard, useScrollLock } from '@pyreon/hooks'

function Modal(props: { title: string; onClose: () => void; children?: VNodeChild }) {
  const panel = elementRef<HTMLDivElement>()
  const { lock } = useScrollLock()

  onMount(() => lock())
  useFocusTrap(panel, { initialFocus: true })
  useKeyboard('Escape', () => props.onClose())
  useClickOutside(panel, () => props.onClose())

  return (
    <div class="backdrop">
      <div ref={panel} role="dialog" aria-modal="true" aria-label={props.title}>
        <h2>{props.title}</h2>
        {props.children}
        <button onClick={() => props.onClose()}>Close</button>
      </div>
    </div>
  )
}
```

The parent keeps the open state and gives the focus back with `useFocusReturn`:

```tsx
import { Show } from '@pyreon/core'
import { useFocusReturn, useToggle } from '@pyreon/hooks'
import { Modal } from './Modal'

function Page() {
  const { value: open, setTrue: show, setFalse: close } = useToggle()

  useFocusReturn(open)

  return (
    <main>
      <button onClick={show}>Terms</button>
      <Show when={() => open()}>
        <Modal title="Terms" onClose={close}>
          <p>You can send everything back within 30 days.</p>
        </Modal>
      </Show>
    </main>
  )
}
```

A tooltip that waits half a second combines `useHover` and `useDebouncedValue`:

```tsx
import { Show, type VNodeChild } from '@pyreon/core'
import { useDebouncedValue, useHover } from '@pyreon/hooks'

function Tooltip(props: { text: string; children?: VNodeChild }) {
  const { hovered, props: hover } = useHover()
  const visible = useDebouncedValue(hovered, 500)

  return (
    <span {...hover}>
      {props.children}
      <Show when={() => visible()}>
        <span role="tooltip">{props.text}</span>
      </Show>
    </span>
  )
}
```

## Type Exports

Every export with its exact type is in the [hooks reference](/docs/reference/hooks). Types that you may want to import:

| Type              | Description                                                                                         |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| `UseToggleResult` | `{ value: () => boolean; toggle: () => void; setTrue: () => void; setFalse: () => void }` |
| `UseHoverResult`  | `{ hovered: () => boolean; props: { onMouseEnter, onMouseLeave } }`             |
| `UseFocusResult`  | `{ focused: () => boolean; props: { onFocus, onBlur } }`                        |
| `Size`            | `{ width: number; height: number }`                                                       |
| `WindowSize`      | `{ width: number; height: number }`                                                       |
| `BreakpointMap`   | `Record<string, number>`                                                                            |

<BenchCallout id="hooks" />

<ComingFrom id="hooks" />

<InlineSell id="reactivity" />

<CrossSell id="hooks" />
