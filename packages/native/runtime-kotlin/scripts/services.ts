/**
 * The service model — one source of truth for WHICH Kotlin sources get verified
 * and HOW.
 *
 * This used to be three hand-written `&&` chains in package.json (`build` with
 * 38 invocations, `test` with 44, `typecheck` with 37), each a ~3,000-character
 * JSON string. A list repeated three times fails in one specific way: it goes
 * wrong exactly when a service is ADDED, and nothing says so.
 *
 * It had already gone wrong — eight services were missing from at least one
 * chain. Seven (PyreonBiometrics, PyreonFilePicker, PyreonHaptics,
 * PyreonImagePicker, PyreonLinking, PyreonNotifications, PyreonShare) were
 * verified by `test` but by neither `build` nor `typecheck`; PyreonGeolocation-
 * Android by `build` alone.
 *
 * Both consumers (`verify-all.ts`, `check-service-coverage.ts`) import from
 * here, which is also why the model lives in its own file: they used to import
 * from each other, and a cycle between a gate and its runner is a startup crash
 * waiting for whichever one is entered first.
 */

/**
 * Sources that genuinely cannot be verified against stubs yet.
 *
 * A ratchet: the list may only SHRINK. An entry whose file is gone — or that
 * turns out to be verifiable after all — FAILS `check-service-coverage`, so it
 * cannot quietly outlive its reason. Each needs one.
 */
export const EXEMPT: Record<string, string> = {
  PyreonAssets: 'needs android.util.Log + androidx.compose.ui.text.font stubs',
  PyreonCanvas:
    'Compose Canvas + DrawScope + androidx PathParser — real-SDK surface, device-gate territory (the kotlinSdkOnly twin in package.json)',
  PyreonChartCanvas:
    'Compose Canvas + android.graphics.Paint — real-SDK surface, device-gate territory (the kotlinSdkOnly twin in package.json)',
  PyreonGesture:
    'Compose pointerInput + awaitEachGesture + calculatePan/Zoom/Rotation — real-SDK surface, device-gate territory (the kotlinSdkOnly twin in package.json); its state machine lives in the dependency-free PyreonGestureCore, which IS verified and RUN',
  PyreonNavigation:
    'Material BottomNavigation / NavigationRail + androidx.activity BackHandler — real-SDK Compose surface, device-gate territory (the kotlinSdkOnly twin in package.json)',
  PyreonPressState:
    'Compose MutableInteractionSource + collectIsPressedAsState — real-SDK surface, device-gate territory (the kotlinSdkOnly twin in package.json); the counter example\'s pressed-style device test exercises it',
  PyreonTimers:
    'android.os.Handler (the main looper) — real-SDK surface (the kotlinSdkOnly twin in package.json); its whole contract RUNS on a plain JVM in @pyreon/native-compiler native-timers.test.ts, through the replaceable `scheduler` seam with stand-in android.os classes',
  PyreonDateJson:
    'kotlinx-serialization KSerializer / descriptors / JsonDecoder — a stub of that surface would be the drift-prone copy the harness warns about; compiled and RUN against the REAL kotlinx-serialization jars by @pyreon/native-compiler native-date-json.test.ts (and the differential harness links it)',
  PyreonChartEngine:
    'GENERATED (gen-native-engine.ts) — references the canvas-owned PyreonChartPt/Rect/DrawCmd, so a single-file stub compile would need a drift-prone copy; verified END-TO-END by @pyreon/native-compiler native-chart-engine-generated.test.ts (regenerate + byte-equality + kotlinc compile with the canvas types extracted verbatim)',
}

/**
 * Services that cannot run their smoke `main()` and are typechecked only.
 *
 * Whether a service can RUN is a fact about the service — an Android-surface
 * module needs a device wherever it is invoked from. Recording it once is what
 * removed a real inconsistency: `build` and `test` previously disagreed about
 * the mode of 22 services, with no principled basis for the difference.
 */
export const TYPECHECK_ONLY = new Set([
  // A Material 3 composable: it RUNS on the emulator (the tasks showcase's
  // /dates page), and is typechecked here against the mirrored M3 surface. Its
  // value contract (PyreonDateValue) is pure and RUNS on the JVM.
  'PyreonDateField',
  // Only the BASE runtimes remain in this package; the feature runtimes (store,
  // machine, model, storage, and the hook services + their Android/OkHttp
  // variants) co-located into their own packages, verified by the co-source gate.
  'PyreonStorageBackends',
  'PyreonJson',
  // Needs the real OkHttp to run: `run-kotlin-tests.ts` runs its test with the jars of 4.12 and 5.x.
  'PyreonHttpOkHttp',
  // A Material 3 composable: it RUNS on the emulator (the tasks showcase's
  // /select page), and is typechecked here against the mirrored M3 surface.
  'PyreonSelect',
  // android.icu exists only on a device; the emulator RUNS it against the V8
  // table (examples/native-tasks/android IntlDifferentialTest).
  'PyreonIntl',
  // Resolves `content://` through a real ContentResolver: nothing to run without a device.
  'PyreonUploadAndroid',
])

export interface ServicePlan {
  name: string
  typecheckOnly: boolean
}

/**
 * The services to verify, DERIVED from the sources on disk.
 *
 * Derivation is the point: a new `.kt` file is verified the moment it exists,
 * rather than when someone remembers to edit three strings.
 *
 * This decides the LIST only. Services still compile ONE at a time against
 * per-service stubs, which is deliberate — several declare their own minimal
 * `android.content.Context` with just the members that module touches, because
 * a superset stub masks real breakage. Compiling them as one set would force
 * those stubs to merge and weaken the gates that already work.
 *
 * Pure — unit-tested.
 */
export function planServices(
  sourceFiles: readonly string[],
  mode: 'full' | 'typecheck',
  exempt: Readonly<Record<string, string>> = EXEMPT,
): ServicePlan[] {
  return sourceFiles
    .filter((f) => f.endsWith('.kt'))
    .map((f) => f.slice(0, -'.kt'.length))
    .filter((name) => !(name in exempt))
    .sort()
    .map((name) => ({
      name,
      typecheckOnly: mode === 'typecheck' || TYPECHECK_ONLY.has(name),
    }))
}
