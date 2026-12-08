// Canonical multi-platform UI primitives — one semantic vocabulary that compiles
// to DOM (web), SwiftUI (iOS) and Compose (Android).
//
// Per target: on WEB these resolve to the real `ComponentFn` implementations in
// `src/web/`, which render DOM via `h()` with token resolution built in. On
// iOS/Android the PMTC compiler INTERCEPTS the JSX and emits platform-native
// code before the runtime is reached, so the imports are TYPE-ANCHOR ONLY there
// — they exist so the TSX typechecks; `src/web/` is never invoked.
//
// The per-target emit table (platform names + prop translations such as
// `onPress` -> Swift `action:`) lives in
// `packages/native/compiler/src/canonical-primitives.ts`.
//
// `<Link>` is router-AGNOSTIC — this package has NO router dependency. Internal
// links render a plain `<a href>` and upgrade to SPA navigation only when the
// app wires a handler via `init({ navigate })` (see `./config`); external links
// stay a plain `<a target="_blank">`.
//
// End-user docs: `docs/src/content/docs/multiplatform.md`

// ===== Type exports — the canonical primitives + animation wrappers =====
export type {
  AccessibilityProps,
  Align,
  BaseLayoutProps,
  ChildrenProp,
  ColorToken,
  ColorTokens,
  Justify,
  Radius,
  Space,
  StyleObject,
  StyleValue,
  TransformProps,
  ValueOrSignal,
} from './types/shared'
export type {
  GesturePhase,
  GestureProps,
  PanEvent,
  PinchEvent,
  RotateEvent,
} from './types/gesture'
export type {
  CanvasCircleProps,
  CanvasLineProps,
  CanvasPathProps,
  CanvasProps,
  CanvasRectProps,
  CanvasTextProps,
  ShapeColor,
  ShapePaintProps,
} from './types/canvas'

export type { InlineProps, LayerProps, ScrollProps, SpacerProps, StackProps } from './types/layout'
export type { AudioProps, HeadingProps, IconProps, ImageProps, TextProps, VideoProps } from './types/content'
export type { ButtonProps, LinkProps, PressProps } from './types/interaction'
export type {
  DateFieldProps,
  FieldBaseProps,
  FieldProps,
  ModalProps,
  MultilineFieldProps,
  SelectOption,
  SelectProps,
  SingleLineFieldProps,
  ToggleProps,
} from './types/input'
export type { SplitProps, TabProps, TabsProps, TabsRouter, TabsRouterProps, TabsSignalProps } from './types/navigation'
export type {
  TransitionEasing,
  TransitionGroupProps,
  TransitionPreset,
  TransitionProps,
} from './types/animation'

// ===== Runtime config — one-time app-boot hook (rocketstyle-style) =====
//
// Router-agnostic navigation wiring for `<Link>`. Call `init({ navigate })`
// once at app boot to upgrade internal links to SPA navigation.

export { init, resetPrimitivesConfig } from './config'
export type { PrimitivesInitOptions } from './config'

// ===== Web runtime exports — the 22 canonical primitives =====
//
// Stack … Split below are the canonical set (`<Tab>` excepted — it is
// `<Tabs>`' entry marker); the compiler's
// `CANONICAL_PRIMITIVES` (packages/native/compiler/src/canonical-primitives.ts)
// must list exactly these, and a test there fails if the two disagree. The
// exports after `Split` (animation, WebView, escape hatches) are not members.
//
// On native targets these imports are intercepted by the PMTC
// compiler before the JSX call site reaches runtime — these
// implementations only run on web.

export { Stack } from './web/Stack'
export { Inline } from './web/Inline'
export { Layer } from './web/Layer'
export { Scroll } from './web/Scroll'
export { Spacer } from './web/Spacer'
export { Text } from './web/Text'
export { Heading } from './web/Heading'
export { Image } from './web/Image'
export { Audio } from './web/Audio'
export { Video } from './web/Video'
export { Icon } from './web/Icon'
export { Button } from './web/Button'
export { Press } from './web/Press'
export { Gesture } from './web/Gesture'
export { Canvas } from './web/Canvas'
export { Link } from './web/Link'
export { Field } from './web/Field'
export { Toggle } from './web/Toggle'
export { Select } from './web/Select'
export { Modal } from './web/Modal'
// Top-level navigation — a tab bar that keeps each tab's state, and an
// adaptive list/detail split. `<Tab>` is `<Tabs>`' entry marker, not a
// standalone primitive.
export { Tabs } from './web/Tabs'
export { Tab } from './web/Tabs'
export { Split } from './web/Split'
// Animation vocabulary — the ONE import path where `<Transition name>` /
// `<TransitionGroup>` resolve on every target. PMTC has lowered both to
// real platform animation since M2.7/M2.8 (SwiftUI `.transition(…)` +
// `.animation(_:value:)`, Compose `AnimatedVisibility`), but the only
// runtime export lived in `@pyreon/runtime-dom` — which PMTC correctly
// flags WEB-ONLY. Importing them from here works on web AND native.
export { Transition } from './web/Transition'
export { TransitionGroup } from './web/TransitionGroup'
// Escape-hatch primitives (Layer 4) — per-platform branch selection. On
// web, `<Web>` renders its children and `<NativeIOS>`/`<NativeAndroid>`
// render nothing; PMTC mirrors this per native target (iOS renders the
// `<NativeIOS>` branch, Android the `<NativeAndroid>` branch).
export { Web, NativeIOS, NativeAndroid } from './web/escape-hatch'
export type { EscapeHatchProps } from './types/escape-hatch'
// `<WebView>` — native host (WKWebView / Android WebView) for embedding
// web content; an `<iframe>` on web. The path to using web-only-rich viz
// (charts / flow / tables) inside a native shell.
export { WebView } from './web/WebView'

// ===== Canvas shapes — children of <Canvas>, each with its own emitter =====
export { CanvasRect, CanvasCircle, CanvasLine, CanvasPath, CanvasText } from './web/Canvas'
export type { WebViewDownload, WebViewDownloadError, WebViewDownloadErrorReason, WebViewError, WebViewProps } from './types/webview'
// Guest-side glue for the WebView bridge — the reusable other half of the
// WebView-host pattern. A web-only-rich component built as a self-contained
// bundle runs `connectWebHost()` INSIDE the hosted page to read host-pushed
// props (`data()`/`onData`) and send events back (`emit`) on every platform.
export {
  connectWebHost,
  webHostDocument,
  parseWebHostGroupMessage,
  WEB_HOST_GROUP_MARKER,
  WEB_HOST_GROUP_RELAY_FN,
  WEB_HOST_READY_EVENT,
} from './web-host-bridge'
export type { WebHostConnection, WebHostDocumentOptions, WebHostGroupMessage } from './web-host-bridge'
// User-defined native modules (Layer 4) — the FFI escape hatch. The
// canonical primitives + built-in service hooks are a fixed set; this is
// how an APP adds a platform capability the framework does not ship
// (Bluetooth, AR, a vendor SDK) without a framework change. PMTC lowers
// `useNativeModule('X')` to an instance of the app's own Swift/Kotlin
// class; on web it resolves the `defineNativeModule` registration.
export {
  defineNativeModule,
  useNativeModule,
  hasNativeModule,
} from './native-module'
export type { NativeModuleShape } from './native-module'
