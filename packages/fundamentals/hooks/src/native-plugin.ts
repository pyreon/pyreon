import { statefulStubs } from './native-plugin/stateful-stubs'
import {
  recognizeStateful,
  recognizeLatest,
  recognizePrevious,
  recognizeUpdateEffect,
} from './native-plugin/stateful-recognize'
import {
  pureStateDecl,
  pureStateReceiver,
  debouncedDecl,
  rateDecl,
  timerDecl,
  latestDecl,
  previousDecl,
  updateEffectDecl,
  prepareStateful,
  refineCounters,
} from './native-plugin/stateful-emit'
import { recognizeTimer } from './native-plugin/timers'
import { keyboardDecl, recognizeKeyboard } from './native-plugin/keyboard'
import {
  recognizeColorScheme,
  recognizeMediaQuery,
  mediaQueryDecl,
  mediaQueryReceiver,
  recognizeSizeClass,
  colorSchemeDecl,
  sizeClassDecl,
} from './native-plugin/environment'
/**
 * `@pyreon/hooks`' native lowering, owned by the library.
 *
 * Each entry says how one platform-service hook crosses to SwiftUI and Compose:
 * the runtime container it holds for the component's lifetime (Swift
 * initialiser, Kotlin declaration lines) and the small data vocabulary for its
 * satellite behaviour (`accessorReads`, `callRead`, `kotlinState`, `lifecycle`,
 * `destructure`, `optionalFields`). The vocabulary is defined by
 * `ServiceDescriptor` in `@pyreon/native-compiler` (`src/services.ts`); the
 * types below are imported as TYPES only, so this package gains no runtime
 * dependency on the compiler.
 *
 * This file is the ONLY copy. `@pyreon/native-compiler` carries no hooks table (it used to keep a
 * generated one): the plugin is discovered from `pyreon.native.plugin` when a source imports
 * `@pyreon/hooks`, like every other library's. The declaration ORDER is meaningful (the Swift
 * lifecycle modifiers emit in registry order) — do not sort it.
 *
 * `legacyKind` keeps each hook's synthesized struct names identical to the
 * output from before the hooks were descriptors (`moduleTag` hashes a service
 * declaration as `{ kind: legacyKind, name }`); droppable when the golden is
 * deliberately re-baselined.
 *
 * Every Swift/Kotlin type named here must be declared in `native/swift` /
 * `native/kotlin` (or the shared runtimes); `scripts/check-native-plugin-types.ts`
 * fails otherwise.
 */
import type { CompilerPlugin, EmitPreparation } from '@pyreon/native-compiler/plugin-api'
import { containerPlugin } from './native-plugin/containers'
import { mapViewLowering } from './native-plugin/map-view'
import { readNatively } from './native-plugin/web-accessors'
import { fetchDecl, fetchReceiver, FETCH_TYPE, recognizeFetch } from './native-plugin/fetch'
import { recognizeFileFromUri, scanFileFromUri, UPLOAD_FILE_TYPE, uploadFileExpr } from './native-plugin/upload-file'

const num = { kind: 'number' as const }
const bool = { kind: 'boolean' as const }
const str = { kind: 'string' as const }
/** A runtime type by name (`PyreonPaymentActions`). */
const ref = (name: string) => ({ kind: 'typeRef' as const, name, args: [] })
/** A closure that returns nothing. */
const VOID = { kind: 'undefined' as const }
/** `Error?` on Swift, `Throwable?` on Kotlin — an error OBJECT, never a string. */
const ERROR_OBJECT = { kind: 'typeRef' as const, name: 'Error', args: [] }
/** What `error()` returns on the web: `undefined` when there is none. */
const OPTIONAL_ERROR = { kind: 'union' as const, branches: [ERROR_OBJECT, { kind: 'undefined' as const }] }
/** A picker's `pick()` / the camera's `capture()`: the URI, or `null` when the user cancelled. */
const OPTIONAL_URI = { kind: 'union' as const, branches: [str, { kind: 'null' as const }] }

/** `string[] | undefined`: an option that may be left out. */
const OPTIONAL_STRINGS = { kind: 'union' as const, branches: [{ kind: 'array' as const, element: str }, { kind: 'undefined' as const }] }

/**
 * The iOS lowering of `useBackgroundTasks()` runs tasks in-process (the main queue and a main-run-loop timer) while
 * the screen is shown: iOS background execution is `BGTaskScheduler`, which needs an Info.plist allow-list and a
 * real device to ever fire, so no credential-free test could prove it. That gap is stated at compile time, once per
 * file, rather than discovered when a task never runs in the background.
 */
export const BACKGROUND_TASKS_IOS_WARNING =
  'useBackgroundTasks() on iOS runs each task in-process while this screen is shown (the main queue; a run-loop timer for schedulePeriodic) and cancels it when the screen goes away. It does not use BGTaskScheduler, so a task never runs with the app in the background or suspended. Android runs the same tasks through WorkManager.'

const warnBackgroundTasksOnIos: EmitPreparation = (input, ctx) => {
  if (ctx.target !== 'swift') return
  const uses = input.components.some((c) => c.decls.some((d) => d.kind === 'service' && d.hook === 'useBackgroundTasks'))
  if (uses) ctx.warnOnce(BACKGROUND_TASKS_IOS_WARNING)
}

/**
 * `pay.connectStore([...])` on Android: StoreKit 2 is wired on iOS, but Google Play Billing only answers an app with a
 * Play Console record, in-app products and a license tester, so no Billing edge exists yet. The runtime reports it in
 * `pay.error`; this names it at compile time, once per file.
 */
export const PAYMENTS_ANDROID_WARNING =
  'usePayments().connectStore(…) on Android has no Google Play Billing edge yet (testing Billing needs a Play Console account): it sets pay.error and loads no products. iOS connects StoreKit 2. Wire Billing on Android through pay.connect(register).'

/** Does `node` (any IR subtree) call `<one of names>.connectStore(…)`? A structural walk: the IR is plain data. */
function callsConnectStore(node: unknown, names: ReadonlySet<string>): boolean {
  if (node === null || typeof node !== 'object') return false
  if (Array.isArray(node)) return node.some((n) => callsConnectStore(n, names))
  const n = node as { kind?: unknown; callee?: { kind?: unknown; property?: unknown; object?: { kind?: unknown; name?: unknown } } }
  if (
    n.kind === 'call' &&
    n.callee?.kind === 'member' &&
    n.callee.property === 'connectStore' &&
    n.callee.object?.kind === 'identifier' &&
    names.has(n.callee.object.name as string)
  ) {
    return true
  }

  return Object.values(node).some((v) => callsConnectStore(v, names))
}

const warnPaymentsStoreOnAndroid: EmitPreparation = (input, ctx) => {
  if (ctx.target !== 'kotlin') return
  for (const c of input.components) {
    const payments = new Set(c.decls.filter((d) => d.kind === 'service' && d.hook === 'usePayments').map((d) => (d as { name: string }).name))
    if (payments.size > 0 && callsConnectStore(c, payments)) {
      ctx.warnOnce(PAYMENTS_ANDROID_WARNING)
      return
    }
  }
}

const nativePlugin = {
  name: '@pyreon/hooks',
  apiVersion: 2,
  stubs: statefulStubs,
  modules: ['@pyreon/hooks'],
  // `<MapView map={map}>` — the renderer for a `useMap()` state (see `map-view.ts`).
  elements: [mapViewLowering],
  // Code-shaped lowerings, beside the data-only service table below: `useFetch<T>(url, init?)` and its container.
  calls: {
    useFetch: recognizeFetch,
    ...containerPlugin.calls,
    useToggle: recognizeStateful,
    useCounter: recognizeStateful,
    useDebouncedValue: recognizeStateful,
    useDebouncedCallback: recognizeStateful,
    useThrottledCallback: recognizeStateful,
    usePrevious: recognizePrevious,
    useLatest: recognizeLatest,
    useColorScheme: recognizeColorScheme,
    useSizeClass: recognizeSizeClass,
    useMediaQuery: recognizeMediaQuery,
  },
  statementCalls: {
    useInterval: recognizeTimer,
    useTimeout: recognizeTimer,
    useUpdateEffect: recognizeUpdateEffect,
    useKeyboard: recognizeKeyboard,
  },
  // `await fileFromUri(uri)` — a picked file to upload (see `upload-file.ts`).
  scanModule: scanFileFromUri,
  callExprs: recognizeFileFromUri,
  exprs: { [UPLOAD_FILE_TYPE]: uploadFileExpr },
  // The type `fileFromUri` resolves to natively, so a helper typed against it resolves.
  runtimeTypes: ['PyreonUploadFile', 'PyreonPurchase', 'PyreonRestore'],
  // `const { data, pending } = useFetch(url)` aliases onto the container.
  destructureCalls: [
    'useFetch',
    'useColorScheme',
    'useSizeClass',
    ...containerPlugin.destructureCalls,
  ],
  decls: {
    [FETCH_TYPE]: fetchDecl,
    ...containerPlugin.decls,
    'pure-state': pureStateDecl,
    'debounced-value': debouncedDecl,
    'rate-limited': rateDecl,
    tick: timerDecl,
    'previous-value': previousDecl,
    'latest-value': latestDecl,
    'update-effect': updateEffectDecl,
    keyboard: keyboardDecl,
    'color-scheme': colorSchemeDecl,
    'size-class': sizeClassDecl,
    'media-query': mediaQueryDecl,
  },
  receivers: {
    [FETCH_TYPE]: fetchReceiver,
    ...containerPlugin.receivers,
    'pure-state': pureStateReceiver,
    'media-query': mediaQueryReceiver,
  },
  // The websocket's implicit connect-on-mount (see `containers.ts`).
  prepareEmit: (input, ctx) => {
    const prepared = containerPlugin.prepareEmit(input, ctx)
    prepareStateful(input, ctx)
    warnBackgroundTasksOnIos(input, ctx)
    warnPaymentsStoreOnAndroid(input, ctx)

    return prepared
  },
  transformIR: (module, ctx) => {
    readNatively(module)
    refineCounters(module, ctx)
  },
  services: {
    // M3.2 — share sheet. iOS presents a UIActivityViewController from the key
    // window itself; Android needs a Context (hoisted from LocalContext because
    // a composition-local cannot be read inside `remember { }`).
    useShare: {
      legacyKind: 'share',
      swift: 'PyreonShare()',
      kotlin: [
        'val {id}Ctx = LocalContext.current',
        'val {id} = remember { PyreonShare({id}Ctx) }',
      ],
    },
    // M3.2b — external-URL open. iOS uses the shared application; Android needs a
    // Context for `startActivity`.
    useLinking: {
      legacyKind: 'linking',
      swift: 'PyreonLinking()',
      kotlin: [
        'val {id}Ctx = LocalContext.current',
        'val {id} = remember { PyreonLinking({id}Ctx) }',
      ],
      // `linking.openUrl(url, { schemes: ['myapp'] })`: the options are the runtime's struct.
      methodParams: { openUrl: [{ type: str }, { type: ref('PyreonOpenUrlOptions'), optional: true }] },
      structs: [{ name: 'PyreonOpenUrlOptions', fields: [{ name: 'schemes', type: OPTIONAL_STRINGS, optional: true }] }],
    },
    // M3.1 — haptics. Fire-and-forget. Compose's `LocalHapticFeedback` is a
    // composition-local (no permission, no Context), hoisted to a sibling val for
    // the same reason as the Context above.
    useHaptics: {
      legacyKind: 'haptics',
      swift: 'PyreonHaptics()',
      kotlin: [
        'val {id}Haptic = LocalHapticFeedback.current',
        'val {id} = remember { PyreonHaptics({id}Haptic) }',
      ],
    },
    // M3.3 — local notifications (iOS UNUserNotificationCenter; Android
    // NotificationManager, which needs a Context).
    useNotifications: {
      legacyKind: 'notifications',
      swift: 'PyreonNotifications()',
      kotlin: [
        'val {id}Ctx = LocalContext.current',
        'val {id} = remember { PyreonNotifications({id}Ctx) }',
      ],
    },
    // M3.5 — biometric gate. `authenticate(reason)` is async/suspend, awaited in
    // an `async` handler. Android needs a Context: BiometricManager reads the
    // enrolment, and BiometricPrompt is shown from the host FragmentActivity.
    useBiometrics: {
      legacyKind: 'biometrics',
      swift: 'PyreonBiometrics()',
      kotlin: [
        'val {id}Ctx = LocalContext.current',
        'val {id} = remember { PyreonBiometrics({id}Ctx) }',
      ],
    },
    // M3.4 — photo picker. `pick()` is async. Android delivers the asset through
    // an ActivityResult callback whose launcher MUST be registered at composition
    // time (`rememberLauncherForActivityResult` is @Composable, so it cannot live
    // inside `remember { }`); the container exposes a settable `launcher` and
    // bridges callback → suspend so `pick()` keeps the Swift `async` shape. The
    // assignment re-runs on recomposition, re-assigning the SAME instance.
    useImagePicker: {
      legacyKind: 'image-picker',
      swift: 'PyreonImagePicker()',
      kotlin: [
        'val {id} = remember { PyreonImagePicker() }',
        '{id}.launcher = rememberLauncherForActivityResult(',
        '    ActivityResultContracts.PickVisualMedia()',
        '  ) { uri -> {id}.onResult(uri?.toString()) }',
      ],
      methodReturns: { pick: OPTIONAL_URI },
    },
    // M3.8 — document picker over the SAF `OpenDocument` contract; same
    // composition-time registration rule as the image picker.
    useFilePicker: {
      legacyKind: 'file-picker',
      swift: 'PyreonFilePicker()',
      kotlin: [
        'val {id} = remember { PyreonFilePicker() }',
        '{id}.launcher = rememberLauncherForActivityResult(',
        '    ActivityResultContracts.OpenDocument()',
        '  ) { uri -> {id}.onResult(uri?.toString()) }',
      ],
      methodReturns: { pick: OPTIONAL_URI },
    },
    // Camera capture. UIImagePickerController presents from the key window, so
    // iOS only needs the presenter; Android assigns the launcher from the
    // composition (TakePicturePreview hands back a bitmap the runtime persists,
    // so the callback feeds a URI).
    useCamera: {
      legacyKind: 'camera',
      swift: 'PyreonCamera(presenter: UIKitCameraPresenter())',
      kotlin: [
        'val {id} = remember { PyreonCamera() }',
        '{id}.launch = rememberCameraLauncher { uri -> {id}.onResult(uri) }',
      ],
      methodReturns: { capture: OPTIONAL_URI },
    },
    // ── Containers with satellite behaviour (see the vocabulary above) ─────────

    // Clipboard. Reads are method calls (`cb.copy("hi")`) + two members the web
    // reads as accessors (`copied`, `text`) — plain properties natively.
    // Compose's clipboard needs a Context AND a composition-bound coroutine
    // scope: `rememberCoroutineScope()` cancels the 2s `copied` reset when the
    // composable leaves composition (a bare self-owned `Dispatchers.IO` scope
    // leaked under repeated remount). Local reads cannot live inside
    // `remember { }`, so both are hoisted to sibling vals.
    useClipboard: {
      legacyKind: 'clipboard',
      swift: 'PyreonClipboard()',
      kotlin: [
        'val {id}Ctx = LocalContext.current',
        'val {id}Scope = rememberCoroutineScope()',
        'val {id} = remember { PyreonClipboard({id}Ctx, {id}Scope) }',
      ],
      accessorReads: ['copied', 'text'],
      destructure: true,
    },
    // Discovery-only BLE; GATT stays platform-specific. The scanner is injected
    // so the runtime's logic stays testable without a radio.
    useBluetooth: {
      legacyKind: 'bluetooth',
      swift: 'PyreonBluetooth(scanner: CoreBluetoothScanner())',
      kotlin: [
        'val {id}Ctx = LocalContext.current',
        'val {id} = remember { PyreonBluetooth(AndroidBluetoothScanner({id}Ctx)) }',
      ],
      accessorReads: ['scanning', 'devices', 'error'],
      kotlinState: ['scanning', 'devices', 'error'],
    },
    // Idle-timer / keep-screen-on. The controller is injected so the
    // held/released machine is testable without UIKit.
    useWakeLock: {
      legacyKind: 'wake-lock',
      swift: 'PyreonWakeLock(controller: UIKitIdleTimer())',
      kotlin: [
        'val {id}Ctx = LocalContext.current',
        'val {id} = remember { PyreonWakeLock(AndroidScreenKeeper({id}Ctx)) }',
      ],
      accessorReads: ['active', 'supported'],
      kotlinState: ['active'],
    },
    // Device description. `platform` is a compile-time constant per target; every
    // read is a plain getter on both (no `.value` on Kotlin).
    useDeviceInfo: {
      legacyKind: 'device-info',
      swift: 'PyreonDeviceInfo(probe: UIKitDeviceProbe())',
      kotlin: [
        'val {id}Ctx = LocalContext.current',
        'val {id} = remember { PyreonDeviceInfo(AndroidDeviceProbe({id}Ctx)) }',
      ],
      accessorReads: ['platform', 'model', 'osVersion', 'isTouch', 'screen'],
    },
    // ONE accessor rather than four (the values move together on rotation, and
    // separate accessors invite a torn pair): `s().top` on the web becomes
    // `s.insets.top`.
    useSafeArea: {
      legacyKind: 'safe-area',
      swift: 'PyreonSafeArea(probe: UIKitSafeAreaProbe())',
      kotlin: [
        'val {id}Ctx = LocalContext.current',
        'val {id} = remember { PyreonSafeArea(AndroidSafeAreaProbe({id}Ctx)) }',
      ],
      callRead: 'insets',
    },
    // Read-only: locking does not cross (Chromium-only + fullscreen on the web;
    // an app-level declaration on iOS).
    useScreenOrientation: {
      legacyKind: 'screen-orientation',
      swift: 'PyreonScreenOrientation(probe: UIKitOrientationProbe())',
      kotlin: [
        'val {id}Ctx = LocalContext.current',
        'val {id} = remember { PyreonScreenOrientation(AndroidOrientationProbe({id}Ctx)) }',
      ],
      accessorReads: ['type', 'angle'],
    },
    // Explicit start/stop (an always-on sensor drains battery for a screen nobody
    // is looking at), so NOT a `lifecycle` service. `supported` is a plain getter.
    useDeviceMotion: {
      legacyKind: 'device-motion',
      swift: 'PyreonDeviceMotion(source: CoreMotionSource())',
      kotlin: [
        'val {id}Ctx = LocalContext.current',
        'val {id} = remember { PyreonDeviceMotion(AndroidMotionSource({id}Ctx)) }',
      ],
      accessorReads: ['active', 'supported', 'acceleration', 'rotation'],
      kotlinState: ['active', 'acceleration', 'rotation'],
    },
    // Rate/pitch/voice are out of scope: the platforms disagree on ranges and
    // voice identity, so one name would mean three different things.
    useSpeech: {
      legacyKind: 'speech',
      swift: 'PyreonSpeech(synth: AVSpeechSynth())',
      kotlin: [
        'val {id}Ctx = LocalContext.current',
        'val {id} = remember { PyreonSpeech(AndroidSpeechSynth({id}Ctx)) }',
      ],
      accessorReads: ['speaking', 'supported'],
      kotlinState: ['speaking'],
    },
    // `start()` returns a Bool rather than throwing (a denied mic permission is
    // an ordinary branch); recording begins on a user action, so no lifecycle.
    useAudioRecorder: {
      legacyKind: 'audio-recorder',
      swift: 'PyreonAudioRecorder(engine: AVFoundationRecordingEngine())',
      kotlin: [
        'val {id}Ctx = LocalContext.current',
        'val {id} = remember { PyreonAudioRecorder(AndroidRecordingEngine({id}Ctx)) }',
      ],
      accessorReads: ['recording', 'error', 'supported'],
      kotlinState: ['recording', 'error'],
    },
    // NOTE: the order of the `lifecycle` entries below (useOnline, usePush,
    // useAppState, useCrashReporter) is the order their Swift modifiers emit in.

    // Connectivity. The runtime shipped a real NWPathMonitor behind `start()` and
    // nothing called it, so `useOnline()` was frozen at `true` (the never-wired
    // class). Android's `rememberPyreonNetworkStatus()` self-installs a
    // ConnectivityManager callback and tears it down on leave.
    useOnline: {
      legacyKind: 'network-status',
      swift: 'PyreonNetworkStatus()',
      kotlin: ['val {id} = rememberPyreonNetworkStatus()'],
      callRead: 'isOnline',
      callReadType: bool,
      kotlinState: ['isOnline'],
      lifecycle: 'start-stop',
      destructure: true,
    },
    // Push. Android's factory self-installs the PYREON_PUSH_ACTION receiver; the
    // no-arg Swift `start()` installs a container-owned UNUserNotificationCenter
    // delegate. The credentialed token half stays app-wired.
    usePush: {
      legacyKind: 'push',
      swift: 'PyreonPushNotifications()',
      kotlin: ['val {id} = rememberPyreonPushNotifications()'],
      kotlinState: ['token', 'lastNotification', 'notifications', 'isAuthorized', 'error'],
      lifecycle: 'start-stop',
      destructure: true,
      optionalFields: { error: OPTIONAL_ERROR },
    },
    // App lifecycle phase (`active` | `inactive` | `background`); `state()` reads
    // `.phase`. `wasBackgrounded` is the sticky flag the lifecycle device test reads.
    useAppState: {
      legacyKind: 'app-state',
      swift: 'PyreonAppState()',
      kotlin: ['val {id} = rememberPyreonAppState()'],
      callRead: 'phase',
      callReadType: str,
      kotlinState: ['phase', 'wasBackgrounded'],
      lifecycle: 'start-stop',
      destructure: true,
    },
    // The web hook is an accessor over `document.visibilityState`; natively the
    // same lifecycle container answers it (`visibility` is derived from
    // `phase`: "hidden" only once backgrounded). `visibility` is a plain getter
    // on both targets — on Kotlin it reads `phase.value` itself, so it is NOT in
    // `kotlinState` (that list is the `MutableState` fields needing `.value`).
    useDocumentVisibility: {
      legacyKind: 'document-visibility',
      swift: 'PyreonAppState()',
      kotlin: ['val {id} = rememberPyreonAppState()'],
      callRead: 'visibility',
      callReadType: str,
      lifecycle: 'start-stop',
    },
    // The OS "reduce motion" preference. The web hook is an accessor over `(prefers-reduced-motion: reduce)`; natively
    // the container holds the same flag (UIAccessibility on iOS, the animator-duration-scale setting on Android) and the
    // accessor call reads it. `enabled` is `MutableState` on Kotlin, so it is listed in `kotlinState`.
    useReducedMotion: {
      legacyKind: 'reduced-motion',
      swift: 'PyreonReducedMotion()',
      kotlin: ['val {id} = rememberPyreonReducedMotion()'],
      callRead: 'enabled',
      callReadType: bool,
      kotlinState: ['enabled'],
      lifecycle: 'start-stop',
    },
    // Crash reporting. `start()` installs the uncaught-exception hook and
    // rehydrates the previous launch's report; a report that vanishes on
    // relaunch is worse than none, so Android's factory installs a file-backed
    // backend. Appear-only: there is nothing to stop.
    useCrashReporter: {
      legacyKind: 'crash-reporter',
      swift: 'PyreonCrashReporter()',
      kotlin: ['val {id} = rememberPyreonCrashReporter()'],
      kotlinState: ['lastCrash', 'hadCrash'],
      lifecycle: 'start',
      destructure: true,
    },
    // Location. Permission-gated, so `start()` stays an explicit user action; but a
    // watch the app started ends with the screen, as the web hook's cleanup ends it
    // (`lifecycle: 'stop'` on iOS; Android's factory disposes it). Android's factory
    // installs the platform LocationManager source (an app-chosen registry source wins).
    useGeolocation: {
      legacyKind: 'geolocation',
      swift: 'PyreonGeolocation()',
      kotlin: ['val {id} = rememberPyreonGeolocation()'],
      lifecycle: 'stop',
      kotlinState: ['latitude', 'longitude', 'accuracy', 'isAuthorized', 'error'],
      destructure: true,
      optionalFields: { latitude: num, longitude: num, accuracy: num, error: OPTIONAL_ERROR },
    },
    // Named deferred work (BG-1). Android's factory schedules through WorkManager and unregisters the screen's
    // handlers when it leaves (the work itself survives); iOS runs tasks in-process and cancels them on disappear
    // (`lifecycle: 'stop'`), which `warnBackgroundTasksOnIos` names at compile time.
    useBackgroundTasks: {
      legacyKind: 'background-tasks',
      swift: 'PyreonBackgroundTasks()',
      kotlin: ['val {id} = rememberPyreonBackgroundTasks()'],
      kotlinState: ['runs', 'lastRun'],
      lifecycle: 'stop',
      methodReturns: { isScheduled: bool },
    },
    // In-app purchase. A purchase flow is user-triggered, so no lifecycle.
    usePayments: {
      legacyKind: 'payments',
      swift: 'PyreonPayments()',
      kotlin: ['val {id} = remember { PyreonPayments() }'],
      kotlinState: ['products', 'ownedProductIds', 'purchasing', 'error'],
      destructure: true,
      optionalFields: { purchasing: str, error: OPTIONAL_ERROR },
      // `pay.connect(() => ({ purchase, restore }))`: the register closure returns the runtime's actions struct.
      methodParams: {
        connect: [{ type: { kind: 'function', params: [], returnType: ref('PyreonPaymentActions') }, swiftLabel: 'register' }],
      },
      structs: [
        {
          name: 'PyreonPaymentActions',
          fields: [
            { name: 'purchase', type: { kind: 'function', params: [{ type: ref('PyreonPurchase') }], returnType: VOID } },
            { name: 'restore', type: { kind: 'function', params: [{ type: ref('PyreonRestore') }], returnType: VOID } },
          ],
        },
      ],
    },
  },
} satisfies CompilerPlugin

export default nativePlugin
