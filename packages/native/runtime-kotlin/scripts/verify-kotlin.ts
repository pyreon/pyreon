#!/usr/bin/env bun
/**
 * verify-kotlin.ts — typecheck-validate the PyreonStorage.kt source
 * against kotlinc + the minimum-viable Compose + kotlinx-serialization
 * stubs needed for compilation.
 *
 * Why this instead of Gradle: the runtime-kotlin package intentionally
 * has no Android-SDK dependency — that would require contributors to
 * install Android Studio + a full Android emulator just to verify a
 * Kotlin source file parses. `kotlinc` is enough to validate the
 * type-level surface (the same gate the @pyreon/native-compiler
 * validate-kotlin tests use for the compiler-emitted Compose code).
 *
 * Stubs are split into multiple files, each declaring the real package
 * the runtime imports from. This lets PyreonStorage.kt's `import
 * androidx.compose.runtime.Composable` etc. resolve cleanly.
 *
 * ## Modes
 *
 * - **default (build / test)**: full path — compiles to a runnable JAR
 *   with `-include-runtime` (so the Kotlin stdlib is bundled), then
 *   runs the smoke `main()` when Java is available. Slower (~15-30s
 *   locally; can hit 60s+ under CI parallel-load contention) but
 *   exercises the runtime contract.
 *
 * - **`--typecheck-only`**: light path — runs kotlinc as a
 *   typecheck-only step (no `-include-runtime`, no JAR bundling, no
 *   smoke run). ~3-5x faster, safe to run under CI parallel-load.
 *   Used by the workspace `typecheck` script to avoid the 3-minute
 *   CI timeout that the full path hits when many packages typecheck
 *   in parallel.
 *
 * Skipped gracefully when `kotlinc` is absent (CI runners without the
 * Kotlin toolchain, etc.) so the workspace test script doesn't break
 * on cross-platform setups.
 */

import { execSync, spawnSync } from 'node:child_process'
import { SMOKE_SKIPPED_MARKER } from './smoke-marker'
import { mkdtempSync, writeFileSync, rmSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolveJava } from './java-runtime'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PACKAGE_ROOT = resolve(HERE, '..')

// Which runtime service to verify. Each service is `<Name>.kt` +
// `<Name>Test.kt`; `--service=<Name>` selects it (default PyreonStorage,
// back-compat). Each service compiles into its OWN JAR and runs its OWN
// `main()`, so multiple services with their own smoke entry points don't
// collide. The workspace `test` script invokes this once per service.
const SERVICE =
  process.argv.find((a) => a.startsWith('--service='))?.split('=')[1] ?? 'PyreonStorage'

// `--files=a,b,c` compiles an EXPLICIT set of `.kt` together — the per-service
// GROUP mode for a co-located package whose runtime is SEVERAL independent
// services needing DIFFERENT mutually-exclusive stubs. In this mode the caller
// provides the COMPLETE runtime set, so the monolith companion-file append
// (the `resolve(PACKAGE_ROOT, 'src/main/...')` siblings each service pulls in)
// is SUPPRESSED — see the `kotlincArgs` filter below. `--source-dir=<dir>`
// compiles ALL `.kt` in a directory together (a runtime spanning interdependent
// files sharing ONE stub bundle — e.g. PyreonForm + PyreonFieldArray).
// `--source=<path>` / `--test=<path>` override a single file. `--service` still
// selects the stub bundle. Precedence: --files > --source-dir > --source >
// default. Used by scripts/check-native-cosource.ts to verify
// @pyreon/<pkg>/native/kotlin/.
const FILES_OVERRIDE = process.argv.find((a) => a.startsWith('--files='))?.split('=')[1]
const SOURCE_DIR = process.argv.find((a) => a.startsWith('--source-dir='))?.split('=')[1]
const SOURCE_OVERRIDE = process.argv.find((a) => a.startsWith('--source='))?.split('=')[1]
const TEST_OVERRIDE = process.argv.find((a) => a.startsWith('--test='))?.split('=')[1]

const SOURCE_FILES: string[] = FILES_OVERRIDE
  ? FILES_OVERRIDE.split(',')
      .map((f) => f.trim())
      .filter(Boolean)
      .map((f) => resolve(f))
  : SOURCE_DIR
    ? (function walk(d: string): string[] {
        const out: string[] = []
        for (const e of readdirSync(d)) {
          const p = join(d, e)
          if (statSync(p).isDirectory()) out.push(...walk(p))
          else if (p.endsWith('.kt')) out.push(p)
        }

        return out
      })(resolve(SOURCE_DIR))
    : [
        SOURCE_OVERRIDE
          ? resolve(SOURCE_OVERRIDE)
          : resolve(PACKAGE_ROOT, `src/main/kotlin/com/pyreon/runtime/${SERVICE}.kt`),
      ]

const SOURCE_FILE = SOURCE_FILES[0]!

const TEST_FILE = TEST_OVERRIDE
  ? resolve(TEST_OVERRIDE)
  : resolve(PACKAGE_ROOT, `src/test/kotlin/com/pyreon/runtime/${SERVICE}Test.kt`)

// CLI: `bun verify-kotlin.ts` runs the full path; `bun verify-kotlin.ts
// --typecheck-only` skips the JAR bundling + smoke run (used by the
// workspace `typecheck` script to avoid CI parallel-load timeouts).
const typecheckOnly = process.argv.includes('--typecheck-only')


const kotlinc = (() => {
  try {
    return execSync('command -v kotlinc', { encoding: 'utf8' }).trim()
  } catch {
    return null
  }
})()

if (!kotlinc) {
  console.log('[verify-kotlin] kotlinc not on PATH; skipping verification')
  process.exit(0)
}

// Stubs split by real package — each file mocks just enough of the
// real API for the typechecker to accept the runtime source as
// well-typed. NOT runtime replacements.

const COMPOSE_RUNTIME_STUBS = `package androidx.compose.runtime

@Target(
  AnnotationTarget.FUNCTION,
  AnnotationTarget.TYPE,
  AnnotationTarget.TYPE_PARAMETER,
  AnnotationTarget.PROPERTY_GETTER,
)
@Retention(AnnotationRetention.SOURCE)
annotation class Composable

// androidx.compose.runtime.RememberObserver: Compose calls these on a remembered
// object as it enters/leaves composition (the hook state classes release their
// engine there).
interface RememberObserver {
  fun onRemembered()
  fun onForgotten()
  fun onAbandoned()
}

abstract class State<out T> {
  abstract val value: T
}

interface MutableState<T> {
  var value: T
  operator fun component1(): T
  operator fun component2(): (T) -> Unit
}

class MutableStateImpl<T>(initial: T) : MutableState<T> {
  override var value: T = initial
  override fun component1(): T = value
  override fun component2(): (T) -> Unit = { value = it }
}

inline operator fun <T> State<T>.getValue(
  thisRef: Any?,
  property: kotlin.reflect.KProperty<*>,
): T = value

inline operator fun <T> MutableState<T>.getValue(
  thisRef: Any?,
  property: kotlin.reflect.KProperty<*>,
): T = value

inline operator fun <T> MutableState<T>.setValue(
  thisRef: Any?,
  property: kotlin.reflect.KProperty<*>,
  newValue: T,
) {
  value = newValue
}

fun <T> mutableStateOf(initial: T): MutableState<T> = MutableStateImpl(initial)

// DisposableEffect + its DisposableEffectScope — how a composable registers
// something with a teardown (the connectivity callback). Mirrors the real
// signature: the block RETURNS the disposal handle via onDispose.
class DisposableEffectResult
class DisposableEffectScope {
  fun onDispose(onDisposeEffect: () -> Unit): DisposableEffectResult = DisposableEffectResult()
}
@Suppress("UNUSED_PARAMETER")
fun DisposableEffect(key1: Any?, effect: DisposableEffectScope.() -> DisposableEffectResult) {
  DisposableEffectScope().effect()
}

// SnapshotStateList — the reactive list PyreonFieldArray builds on. The stub
// is FUNCTIONAL (a MutableList delegate), not type-only, because the
// PyreonFieldArray smoke test RUNS: append/remove/values must actually
// mutate. Mirrors the real surface the runtime touches (MutableList ops).
class SnapshotStateList<T> internal constructor(
  private val backing: MutableList<T>,
) : MutableList<T> by backing

fun <T> mutableStateListOf(vararg elements: T): SnapshotStateList<T> =
  SnapshotStateList(elements.toMutableList())

// SnapshotStateMap — the per-KEY reactive map PyreonFlowState keys its nodes
// and selection on (a position write recomposes only that key's readers).
// FUNCTIONAL for the same reason as the list: the PyreonFlowState smoke test
// RUNS and its get/put/remove/containsKey must actually work. Mirrors the
// real surface the runtime touches (MutableMap ops + keys) — a stub that
// is narrower than the runtime manufactures a phantom bug in correct code.
class SnapshotStateMap<K, V> internal constructor(
  private val backing: MutableMap<K, V>,
) : MutableMap<K, V> by backing

fun <K, V> mutableStateMapOf(vararg pairs: Pair<K, V>): SnapshotStateMap<K, V> =
  SnapshotStateMap(mutableMapOf(*pairs))

@Composable
fun <T> remember(key: Any?, calculation: () -> T): T = calculation()

// The keyless overload — real androidx.compose.runtime ships both; the
// geolocation composable uses \`remember { PyreonGeolocation() }\`.
@Composable
fun <T> remember(calculation: () -> T): T = calculation()
`

const COMPOSE_SNAPSHOT_STUBS = `package androidx.compose.runtime.snapshots

object Snapshot {
  fun <T> withMutableSnapshot(block: () -> T): T = block()
}
`

const ANDROIDX_COMPOSE_GRAPHICS_STUBS = `// androidx.compose.ui.graphics — the surface PyreonFlowEdgeGeometry.kt touches
// (Path mutators, Color(int,int,int) + Gray + float channels, dashPathEffect).
// FUNCTIONAL, not type-only, because the geometry smoke test RUNS: the stub
// Path RECORDS the commands it receives so the test can assert the builder's
// command sequence (the real Path exposes no such list — the recorder is
// test-only state the runtime never reads). Mirrored to the members used, no
// wider: a stub broader than the real surface masks breakage.
package androidx.compose.ui.graphics

class Path {
  val ops = mutableListOf<String>()
  fun moveTo(x: Float, y: Float) { ops.add("move($x,$y)") }
  fun lineTo(x: Float, y: Float) { ops.add("line($x,$y)") }
  fun cubicTo(x1: Float, y1: Float, x2: Float, y2: Float, x3: Float, y3: Float) { ops.add("cubic($x1,$y1,$x2,$y2,$x3,$y3)") }
  fun quadraticTo(x1: Float, y1: Float, x2: Float, y2: Float) { ops.add("quad($x1,$y1,$x2,$y2)") }
}

data class Color(val red: Float, val green: Float, val blue: Float) {
  constructor(red: Int, green: Int, blue: Int) : this(red / 255f, green / 255f, blue / 255f)
  companion object {
    val Gray = Color(0.5f, 0.5f, 0.5f)
  }
}

class PathEffect private constructor(val intervals: FloatArray) {
  companion object {
    fun dashPathEffect(intervals: FloatArray): PathEffect = PathEffect(intervals)
  }
}
`

const KOTLINX_SERIALIZATION_STUBS = `package kotlinx.serialization

abstract class KSerializer<T> {
  abstract val descriptor: Any
}

// The real annotation's targets and parameter (PyreonSelectOption is @Serializable,
// so an emitted @Serializable struct may hold one).
@Target(AnnotationTarget.PROPERTY, AnnotationTarget.CLASS, AnnotationTarget.TYPE)
annotation class Serializable(val with: kotlin.reflect.KClass<out KSerializer<*>> = KSerializer::class)

inline fun <reified T> serializer(): KSerializer<T> {
  @Suppress("UNCHECKED_CAST")
  return object : KSerializer<T>() {
    override val descriptor: Any = "stub-" + T::class.qualifiedName
  } as KSerializer<T>
}

// Mirrors the REAL kotlinx-serialization JVM signature:
//   public fun serializer(type: java.lang.reflect.Type): KSerializer<Any>
// — NON-generic. The previous stub declared a generic
// \`fun <T> serializer(cls: Class<*>): KSerializer<T>\` that does not
// exist upstream, so \`serializer<Any>(x)\` verified green here while
// real kotlinc (device CI's gradle compile of the example apps)
// rejected it with "none of the following candidates is applicable".
// Stub-vs-real signature drift — keep this byte-aligned with the
// upstream declaration.
@Suppress("UNUSED_PARAMETER")
fun serializer(type: java.lang.reflect.Type): KSerializer<Any> {
  return object : KSerializer<Any>() {
    override val descriptor: Any = "stub-runtime"
  }
}

// What every kotlinx decode failure extends (PyreonJson.parse rewraps it). The
// real class extends IllegalArgumentException, which is why a lowered
// \`catch (e: Exception)\` catches it.
open class SerializationException(message: String? = null) : IllegalArgumentException(message)
`

const KOTLINX_SERIALIZATION_JSON_STUBS = `package kotlinx.serialization.json

import kotlinx.serialization.KSerializer

// The real kotlinx surface is BOTH: a \`Json\` object (the default instance)
// and a top-level \`Json(builderAction)\` FUNCTION returning a configured one.
// PyreonFetchJson uses the builder form, so the stub must carry both or the
// gate rejects correct code. Mirrored, not approximated — a stub that is a
// SUPERSET masks, and one that is a SUBSET manufactures failures.
class JsonBuilder {
  var ignoreUnknownKeys: Boolean = false
  var isLenient: Boolean = false
  var encodeDefaults: Boolean = false
  // PyreonSchema's typed-value conversion writes a null property as null (kotlinx's default, set explicitly there).
  var explicitNulls: Boolean = true
  // PyreonJson.stringify writes NaN / Infinity as tokens, then maps them to
  // JS's null, rather than letting the encode throw.
  var allowSpecialFloatingPointValues: Boolean = false
}

@Suppress("UNUSED_PARAMETER", "FunctionName")
fun Json(builderAction: JsonBuilder.() -> Unit): Json {
  JsonBuilder().builderAction()
  return Json
}

object Json {
  @Suppress("UNUSED_PARAMETER")
  inline fun <reified T> encodeToString(value: T): String = value.toString()

  @Suppress("UNUSED_PARAMETER")
  fun <T> encodeToString(serializer: KSerializer<T>, value: T): String = value.toString()

  @Suppress("UNCHECKED_CAST", "UNUSED_PARAMETER")
  inline fun <reified T> decodeFromString(value: String): T = (null as Any?) as T

  @Suppress("UNCHECKED_CAST", "UNUSED_PARAMETER")
  fun <T> decodeFromString(serializer: KSerializer<T>, value: String): T = (null as Any?) as T
}
`

// PyreonClipboard-specific stubs — Android Context + ClipboardManager
// + ContextCompat + kotlinx.coroutines. PyreonClipboard.kt is the only
// runtime file pulling in these surfaces (verified via grep against
// all 6 runtime files), so the stubs are gated behind `--service=
// PyreonClipboard` to keep the other services' verify runs fast.
const ANDROID_CONTENT_STUBS = `package android.content

open class Context {
  open fun getApplicationContext(): Context = this
}

class ClipData {
  companion object {
    @Suppress("UNUSED_PARAMETER")
    fun newPlainText(label: CharSequence, text: CharSequence): ClipData = ClipData()
  }
}

interface ClipboardManager {
  @Suppress("UNUSED_PARAMETER")
  fun setPrimaryClip(clip: ClipData)
}
`

// PyreonDatabase-specific stub — Android Context exposing ONLY `filesDir`,
// the single member PyreonDatabase.kt touches (its Context convenience
// constructor resolves the app-private storage dir). Mirrored exactly rather
// than reusing the clipboard Context stub: that one lacks `filesDir`, and a
// stub that is a SUPERSET of the real surface is itself a masking source
// (the rule kotlin-stubs.ts documents).
const ANDROID_CONTENT_DATABASE_STUBS = `package android.content

import java.io.File

interface SharedPreferences {
  fun getString(key: String, defValue: String?): String?
  fun edit(): Editor
  interface Editor {
    fun putString(key: String, value: String?): Editor
    fun remove(key: String): Editor
    fun apply()
  }
}

open class Context {
  open val filesDir: File get() = File(System.getProperty("java.io.tmpdir"), "pyreon-stub-files")
  open val applicationContext: Context get() = this
  open fun getSharedPreferences(name: String, mode: Int): SharedPreferences =
    throw UnsupportedOperationException("stub")
  companion object {
    const val MODE_PRIVATE: Int = 0
  }
}
`

// PyreonCrashReporterAndroid-only stubs — the Context the factory touches
// (filesDir for the report file; packageName + packageManager for the build
// identity stamped on every report) and the PackageManager/PackageInfo
// surface it reads, mirrored EXACTLY (no superset). Own Context rather than
// widening the database one: a stub broader than a service's real surface
// masks breakage in that service.
const ANDROID_CRASH_CONTEXT_STUBS = `package android.content

import java.io.File

open class Context {
  open val filesDir: File get() = File(System.getProperty("java.io.tmpdir"), "pyreon-stub-files")
  open val packageName: String get() = "com.pyreon.stub"
  open val packageManager: android.content.pm.PackageManager get() = android.content.pm.PackageManager()
}
`

const ANDROID_CRASH_PM_STUBS = `package android.content.pm

open class PackageInfo {
  @JvmField var versionName: String? = null
  @Deprecated("API 28: longVersionCode") @JvmField var versionCode: Int = 0
}

open class PackageManager {
  open fun getPackageInfo(packageName: String, flags: Int): PackageInfo = PackageInfo()
  open class NameNotFoundException : Exception()
}
`

// PyreonSecureStorageAndroid-only stub — the android.security.keystore
// surface KeystoreSecureBackend touches, mirrored EXACTLY (no superset).
// javax.crypto / java.security / java.util.Base64 are real JDK classes
// kotlinc resolves natively — only the android.* names need stubs.
const ANDROID_KEYSTORE_STUBS = `package android.security.keystore

import java.security.spec.AlgorithmParameterSpec

object KeyProperties {
  const val KEY_ALGORITHM_AES: String = "AES"
  const val PURPOSE_ENCRYPT: Int = 1
  const val PURPOSE_DECRYPT: Int = 2
  const val BLOCK_MODE_GCM: String = "GCM"
  const val ENCRYPTION_PADDING_NONE: String = "NoPadding"
}

class KeyGenParameterSpec private constructor() : AlgorithmParameterSpec {
  class Builder(keystoreAlias: String, purposes: Int) {
    fun setBlockModes(vararg blockModes: String): Builder = this
    fun setEncryptionPaddings(vararg paddings: String): Builder = this
    fun setKeySize(keySize: Int): Builder = this
    fun build(): KeyGenParameterSpec = throw UnsupportedOperationException("stub")
  }
}
`

const ANDROIDX_CORE_CONTENT_STUBS = `package androidx.core.content

import android.content.Context

object ContextCompat {
  @Suppress("UNUSED_PARAMETER")
  fun <T : Any> getSystemService(context: Context, serviceClass: Class<T>): T? = null
}
`

// PyreonHaptics-specific stubs — the Compose haptic-feedback surface
// PyreonHaptics.kt uses, mirrored EXACTLY (no superset — a superset stub
// masks; the rule kotlin-stubs.ts documents 4×). Real Compose ships
// `HapticFeedback` as an interface + `HapticFeedbackType` with companion
// `LongPress` / `TextHandleMove` vals (the only two the runtime maps to).
// Gated behind --service=PyreonHaptics.
// PyreonStorage-only stub — `LocalContext`, the CompositionLocal
// `rememberPyreonStorage` reads to install persistent storage by default.
// Mirrored exactly (a `current` that is @Composable), not a superset.
const ANDROIDX_COMPOSE_PLATFORM_STUBS = `package androidx.compose.ui.platform

import android.content.Context
import androidx.compose.runtime.Composable

object LocalContext {
  val current: Context @Composable get() = Context()
}
`

const ANDROIDX_COMPOSE_HAPTIC_STUBS = `package androidx.compose.ui.hapticfeedback

class HapticFeedbackType {
  companion object {
    val LongPress = HapticFeedbackType()
    val TextHandleMove = HapticFeedbackType()
  }
}

interface HapticFeedback {
  fun performHapticFeedback(hapticFeedbackType: HapticFeedbackType)
}
`

// PyreonShare-specific stubs — the android.content.Context + Intent
// surface PyreonShare.kt uses, mirrored EXACTLY (no superset — a superset
// stub masks; the rule kotlin-stubs.ts documents 4×). Gated behind
// --service=PyreonShare. Own copy of Context (with startActivity) rather
// than reusing ANDROID_CONTENT_STUBS — that one carries clipboard-only
// members; per-service stubs stay minimal + independent.
const ANDROID_SHARE_STUBS = `package android.content

open class Context {
  @Suppress("UNUSED_PARAMETER")
  open fun startActivity(intent: Intent) {}
}

class Intent {
  companion object {
    const val ACTION_SEND = "android.intent.action.SEND"
    const val EXTRA_TEXT = "android.intent.extra.TEXT"
    const val FLAG_ACTIVITY_NEW_TASK = 0
    @Suppress("UNUSED_PARAMETER")
    fun createChooser(target: Intent, title: CharSequence?): Intent = Intent()
  }
  constructor()
  @Suppress("UNUSED_PARAMETER")
  constructor(action: String)
  var type: String? = null
  @Suppress("UNUSED_PARAMETER")
  fun putExtra(name: String, value: String): Intent = this
  @Suppress("UNUSED_PARAMETER")
  fun addFlags(flags: Int): Intent = this
}
`

// PyreonLinking-specific stubs — the android.content.Context + Intent
// (ACTION_VIEW) + android.net.Uri surface PyreonLinking.kt uses, mirrored
// EXACTLY. Gated behind --service=PyreonLinking. Split into two files
// because a .kt file declares a single package (content + net).
const ANDROID_LINKING_CONTENT_STUBS = `package android.content

import android.net.Uri

open class Context {
  @Suppress("UNUSED_PARAMETER")
  open fun startActivity(intent: Intent) {}
}

// Thrown by startActivity when nothing on the device resolves the intent; the
// test throws it, and openUrl reports false.
// (No backticks in this comment: it lives inside a TS template literal.)
class ActivityNotFoundException(message: String? = null) : RuntimeException(message)

class Intent {
  companion object {
    const val ACTION_VIEW = "android.intent.action.VIEW"
    const val FLAG_ACTIVITY_NEW_TASK = 0
  }
  @Suppress("UNUSED_PARAMETER")
  constructor(action: String, uri: Uri)
  @Suppress("UNUSED_PARAMETER")
  fun addFlags(flags: Int): Intent = this
}
`

/**
 * `android.content.Context` for the connectivity edge — exactly the members
 * PyreonNetworkStatusAndroid touches (applicationContext, getSystemService,
 * CONNECTIVITY_SERVICE). Separate from the location Context stub because each
 * mirrors only its own file's usage; a shared superset would mask a break.
 */
/**
 * `android.net` connectivity surface for PyreonNetworkStatusAndroid — exactly
 * the members that file touches. Named CONNECTIVITY, not NET: ANDROID_NET_STUBS
 * is already the linking service's `android.net.Uri` stub.
 */
const ANDROID_CONNECTIVITY_STUBS = `package android.net

public class Network

public class NetworkCapabilities {
  public fun hasCapability(capability: Int): Boolean = true
  public companion object {
    public const val NET_CAPABILITY_INTERNET: Int = 12
    public const val NET_CAPABILITY_VALIDATED: Int = 16
  }
}

public class NetworkRequest {
  public class Builder {
    public fun addCapability(capability: Int): Builder = this
    public fun build(): NetworkRequest = NetworkRequest()
  }
}

public open class ConnectivityManager {
  public open class NetworkCallback {
    public open fun onAvailable(network: Network) {}
    public open fun onLost(network: Network) {}
    public open fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {}
  }
  public val activeNetwork: Network? = null
  public fun getNetworkCapabilities(network: Network): NetworkCapabilities? = null
  public fun registerNetworkCallback(request: NetworkRequest, callback: NetworkCallback) {}
  // The API-26 Handler overload. Present because the REAL ConnectivityManager
  // has it and the runtime depends on it: without a Handler the callback is
  // delivered on a binder thread and its Compose state writes race the UI
  // thread's measure/layout. Omitting it would make the stub a SUBSET and
  // reject correct code — the mirror image of a superset masking a break.
  public fun registerNetworkCallback(
    request: NetworkRequest,
    callback: NetworkCallback,
    handler: android.os.Handler,
  ) {}
  public fun unregisterNetworkCallback(callback: NetworkCallback) {}
}
`

const ANDROID_NET_CONTEXT_STUBS = `package android.content

public open class Context {
  public val applicationContext: Context get() = this
  public fun getSystemService(name: String): Any? = null
  public companion object {
    public const val CONNECTIVITY_SERVICE: String = "connectivity"
  }
}
`

/** `android.util.Log` as PyreonLinking and PyreonPushNotificationsAndroid use it — the one `w` overload. */
const ANDROID_LOG_STUBS = `package android.util

object Log {
  @Suppress("UNUSED_PARAMETER")
  fun w(tag: String?, msg: String): Int = 0
}
`

const ANDROID_NET_STUBS = `package android.net

class Uri {
  companion object {
    @Suppress("UNUSED_PARAMETER")
    fun parse(uriString: String): Uri = Uri()
  }
}
`

/**
 * androidx.media3 surface for PyreonVideoPlayerAndroid — exactly the members
 * that file touches, split by real package. Player carries the playback
 * surface (media3 puts setMediaItem/prepare/release/repeatMode/volume/
 * playWhenReady on Player, not ExoPlayer); ExoPlayer only adds its Builder.
 * Mirror-exact per the stub discipline: a superset masks, a subset
 * manufactures failures on correct code.
 */
const ANDROIDX_MEDIA3_COMMON_STUBS = `package androidx.media3.common

public class MediaItem {
  public companion object {
    @Suppress("UNUSED_PARAMETER")
    public fun fromUri(uri: String): MediaItem = MediaItem()
  }
}

public interface Player {
  public interface Listener {
    public fun onIsPlayingChanged(isPlaying: Boolean) {}
    public fun onPlaybackStateChanged(playbackState: Int) {}
  }
  public val playbackState: Int
  public var repeatMode: Int
  public var volume: Float
  public var playWhenReady: Boolean
  public fun setMediaItem(mediaItem: MediaItem)
  public fun prepare()
  public fun release()
  public fun addListener(listener: Listener)
  public fun removeListener(listener: Listener)
  public companion object {
    public const val REPEAT_MODE_OFF: Int = 0
    public const val REPEAT_MODE_ONE: Int = 1
    public const val STATE_BUFFERING: Int = 2
  }
}
`

const ANDROIDX_MEDIA3_EXOPLAYER_STUBS = `package androidx.media3.exoplayer

import android.content.Context
import androidx.media3.common.MediaItem
import androidx.media3.common.Player

public class ExoPlayer private constructor() : Player {
  override val playbackState: Int = 1
  override var repeatMode: Int = 0
  override var volume: Float = 1f
  override var playWhenReady: Boolean = false
  @Suppress("UNUSED_PARAMETER")
  override fun setMediaItem(mediaItem: MediaItem) {}
  override fun prepare() {}
  override fun release() {}
  @Suppress("UNUSED_PARAMETER")
  override fun addListener(listener: Player.Listener) {}
  @Suppress("UNUSED_PARAMETER")
  override fun removeListener(listener: Player.Listener) {}
  public class Builder(@Suppress("UNUSED_PARAMETER") context: Context) {
    public fun build(): ExoPlayer = ExoPlayer()
  }
}
`

const ANDROIDX_MEDIA3_UI_STUBS = `package androidx.media3.ui

import android.content.Context
import androidx.media3.common.Player

public class PlayerView(@Suppress("UNUSED_PARAMETER") context: Context) {
  public var player: Player? = null
  public var useController: Boolean = true
}
`

/** androidx.compose.ui surface for the video edge: the Modifier companion +
 *  the AndroidView interop composable (factory receives the view Context). */
const ANDROIDX_COMPOSE_UI_VIDEO_STUBS = `package androidx.compose.ui

public interface Modifier {
  public companion object : Modifier
}
`

/**
 * The layout surface for PyreonAudioPlayerAndroid — exactly the members that
 * file touches (a modifier-only `Box`, `Modifier.size`, and the `Dp` unit).
 *
 * Its own copy, per the per-service discipline: a shared superset would mask a
 * break. Signatures mirror the real API — `Box`'s content parameter is
 * defaulted, as it is in Compose, so calling it without one resolves the same
 * way the real overload does.
 */
const ANDROIDX_COMPOSE_UI_AUDIO_STUBS = `package androidx.compose.ui

public interface Modifier {
  public companion object : Modifier
}
`

const ANDROIDX_COMPOSE_UNIT_AUDIO_STUBS = `package androidx.compose.ui.unit

public data class Dp(public val value: Float)

public val Int.dp: Dp get() = Dp(this.toFloat())
public val Double.dp: Dp get() = Dp(this.toFloat())
`

const ANDROIDX_COMPOSE_FOUNDATION_LAYOUT_AUDIO_STUBS = `package androidx.compose.foundation.layout

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp

public class BoxScope

@Composable
@Suppress("UNUSED_PARAMETER")
public fun Box(
  modifier: Modifier = Modifier,
  content: @Composable BoxScope.() -> Unit = {},
) {}

@Suppress("UNUSED_PARAMETER")
public fun Modifier.size(size: Dp): Modifier = this
`

const ANDROIDX_COMPOSE_VIEWINTEROP_STUBS = `package androidx.compose.ui.viewinterop

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier

@Composable
@Suppress("UNUSED_PARAMETER")
public fun <T> AndroidView(factory: (Context) -> T, modifier: Modifier = Modifier) {}
`

const ANDROID_VIDEO_CONTEXT_STUBS = `package android.content

public open class Context
`

/**
 * `android.content` surface for PyreonPushNotificationsAndroid — exactly the
 * members that file touches (BroadcastReceiver, unregisterReceiver, Intent
 * extras, IntentFilter). Context has no registerReceiver here ON PURPOSE: the
 * file registers through ContextCompat, which keeps the receiver private on every
 * API level, and a direct call must not compile. Own copy of
 * Context per the per-service discipline: a shared superset would mask a
 * break. Signatures mirror the real SDK (nullable receiver/intent params,
 * `Intent?` returns) — a subset stub manufactures failures on correct code.
 */
const ANDROID_PUSH_CONTENT_STUBS = `package android.content

import android.os.Bundle

public abstract class BroadcastReceiver {
  public abstract fun onReceive(context: Context?, intent: Intent?)
}

public class Intent {
  public val extras: Bundle? = null
  @Suppress("UNUSED_PARAMETER")
  public fun getStringExtra(name: String): String? = null
}

public class IntentFilter(@Suppress("UNUSED_PARAMETER") action: String)

public open class Context {
  @Suppress("UNUSED_PARAMETER")
  public fun unregisterReceiver(receiver: BroadcastReceiver) {}
}
`

/** `androidx.core` for the push edge: the one registration call, with the one flag that file may pass. */
const ANDROIDX_PUSH_CORE_STUBS = `package androidx.core.content

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter

public object ContextCompat {
  public const val RECEIVER_NOT_EXPORTED: Int = 4
  @Suppress("UNUSED_PARAMETER")
  public fun registerReceiver(context: Context, receiver: BroadcastReceiver?, filter: IntentFilter, flags: Int): Intent? = null
}
`

/**
 * androidx.lifecycle surface for PyreonAppStateAndroid — exactly the members
 * that file touches (Lifecycle.Event values it branches on, the observer
 * interface, the owner's lifecycle + add/removeObserver). The fun-interface
 * form mirrors the real LifecycleEventObserver so the lambda shape compiles.
 */
const ANDROIDX_LIFECYCLE_STUBS = `package androidx.lifecycle

public abstract class Lifecycle {
  public enum class Event { ON_CREATE, ON_START, ON_RESUME, ON_PAUSE, ON_STOP, ON_DESTROY, ON_ANY }
  public abstract fun addObserver(observer: LifecycleEventObserver)
  public abstract fun removeObserver(observer: LifecycleEventObserver)
}

public fun interface LifecycleEventObserver {
  public fun onStateChanged(source: LifecycleOwner, event: Lifecycle.Event)
}

public interface LifecycleOwner {
  public val lifecycle: Lifecycle
}
`

const ANDROID_APPSTATE_CONTEXT_STUBS = `package android.content

public open class Context
`

/**
 * The android.* surface PyreonReducedMotionAndroid touches, each mirror holding ONLY the members that file uses (a shared
 * superset would mask a break): Context + ContentResolver (content), ContentObserver (database), Settings.Global
 * (provider). Handler/Looper and Uri reuse the connectivity / linking mirrors.
 */
const ANDROID_REDUCED_MOTION_CONTENT_STUBS = `package android.content

public open class Context {
  public val contentResolver: ContentResolver = ContentResolver()
}

public class ContentResolver {
  public fun registerContentObserver(uri: android.net.Uri, notifyForDescendants: Boolean, observer: android.database.ContentObserver) {}
  public fun unregisterContentObserver(observer: android.database.ContentObserver) {}
}
`

const ANDROID_REDUCED_MOTION_DATABASE_STUBS = `package android.database

public abstract class ContentObserver(handler: android.os.Handler?) {
  public open fun onChange(selfChange: Boolean) {}
}
`

const ANDROID_REDUCED_MOTION_PROVIDER_STUBS = `package android.provider

public class Settings {
  public object Global {
    public const val ANIMATOR_DURATION_SCALE: String = "animator_duration_scale"
    public fun getFloat(resolver: android.content.ContentResolver, name: String, default: Float): Float = default
    public fun getUriFor(name: String): android.net.Uri = android.net.Uri()
  }
}
`

/**
 * `android.os` for the push edge — the Bundle members the data-extras walk
 * reads. Separate from the connectivity Handler mirror: push does not touch
 * Handler, and per-service stubs mirror only their own file's usage.
 */
const ANDROID_PUSH_OS_STUBS = `package android.os

public class Bundle {
  public fun keySet(): Set<String> = emptySet()
  @Suppress("UNUSED_PARAMETER")
  public fun getString(key: String): String? = null
}
`

// PyreonNotifications-specific stubs — the android.app + android.content +
// android.os + android.R + androidx.core.app surface PyreonNotifications.kt
// uses, mirrored EXACTLY. Split by package (a .kt file declares one
// package). Gated behind --service=PyreonNotifications.
const ANDROID_APP_NOTIF_STUBS = `package android.app

class Notification

class NotificationChannel(
  @Suppress("UNUSED_PARAMETER") id: String,
  @Suppress("UNUSED_PARAMETER") name: CharSequence,
  @Suppress("UNUSED_PARAMETER") importance: Int,
)

class NotificationManager {
  companion object {
    const val IMPORTANCE_DEFAULT = 3
  }
  @Suppress("UNUSED_PARAMETER")
  fun createNotificationChannel(channel: NotificationChannel) {}
}
`

const ANDROID_CONTENT_NOTIF_STUBS = `package android.content

open class Context {
  @Suppress("UNUSED_PARAMETER")
  open fun <T> getSystemService(serviceClass: Class<T>): T? = null
}
`

// android.os.LocaleList for @pyreon/i18n's PyreonLocales (co-located, whole-dir
// service PyreonI18n or PyreonLocales) — EXACTLY what PyreonLocales.kt touches: the static
// getDefault() and toLanguageTags(). The real class has a varargs
// constructor, so the no-argument one here is not a superset. The behaviour
// test replaces PyreonLocales.source, so these bodies never run.
const ANDROID_OS_LOCALELIST_STUBS = `package android.os

class LocaleList {
  fun toLanguageTags(): String = ""
  companion object {
    @JvmStatic
    fun getDefault(): LocaleList = LocaleList()
  }
}
`

const ANDROID_OS_STUBS = `package android.os

object Build {
  object VERSION {
    const val SDK_INT = 34
  }
  object VERSION_CODES {
    const val O = 26
  }
}
`

const ANDROID_R_STUBS = `package android

object R {
  object drawable {
    const val ic_dialog_info = 0
  }
}
`

const ANDROIDX_CORE_APP_STUBS = `package androidx.core.app

import android.app.Notification
import android.content.Context

class NotificationCompat {
  class Builder(
    @Suppress("UNUSED_PARAMETER") context: Context,
    @Suppress("UNUSED_PARAMETER") channelId: String,
  ) {
    @Suppress("UNUSED_PARAMETER") fun setContentTitle(title: CharSequence): Builder = this
    @Suppress("UNUSED_PARAMETER") fun setContentText(text: CharSequence): Builder = this
    @Suppress("UNUSED_PARAMETER") fun setSmallIcon(icon: Int): Builder = this
    @Suppress("UNUSED_PARAMETER") fun setAutoCancel(autoCancel: Boolean): Builder = this
    fun build(): Notification = Notification()
  }
}

class NotificationManagerCompat {
  companion object {
    @Suppress("UNUSED_PARAMETER")
    fun from(context: Context): NotificationManagerCompat = NotificationManagerCompat()
  }
  @Suppress("UNUSED_PARAMETER")
  fun notify(id: Int, notification: Notification) {}
}
`

// PyreonWebSocketOkHttp-specific stubs — the okhttp3 4.x surface the
// transport file uses, mirrored EXACTLY (no superset — a superset stub
// masks; the same rule the compiler's kotlin-stubs.ts documents 4×).
// Gated behind --service=PyreonWebSocketOkHttp.
// android.os for the WEBSOCKET service — EXACTLY what PyreonWebSocketOkHttp.kt
// touches: a Handler built from the main Looper, used only to move OkHttp's
// reader-thread callbacks onto the thread that owns the Compose state.
// Deliberately separate from ANDROID_OS_STUBS (which mirrors Build.VERSION for
// PyreonNotifications): each service compiles alone against only its own stubs,
// so merging the two would hand every notification check a Handler it never
// uses — a superset, and supersets mask.
const ANDROID_OS_HANDLER_STUBS = `package android.os

public class Looper {
  public companion object {
    public fun getMainLooper(): Looper = Looper()
  }
}

public class Handler(looper: Looper) {
  @Suppress("UNUSED_PARAMETER")
  public fun post(r: Runnable): Boolean = true
}
`

// android.os for the RATE-LIMIT service — EXACTLY what PyreonRateLimit.kt
// touches: a main-looper Handler used to hop the debounced/throttled body off
// the Timer thread and onto the thread that owns the Compose state. A separate
// mirror from the websocket one even though the surface is identical today,
// because a shared stub is a superset the moment either file grows a member —
// and supersets mask (the rule this file states four times).
const ANDROID_OS_RATELIMIT_HANDLER_STUBS = `package android.os

public class Looper {
  public companion object {
    public fun getMainLooper(): Looper = Looper()
  }
}

public class Handler(looper: Looper) {
  // Runs INLINE. The stub environment has no looper to drain, and the smoke
  // test asserts the debounced body actually fired — a stub that queued and
  // dropped would make every rate-limit assertion vacuous.
  public fun post(r: Runnable): Boolean {
    r.run()
    return true
  }
}
`

// android.webkit for the <WebView> document-start SEAM (@pyreon/primitives
// native/kotlin-webview-host PyreonWebViewDocumentStart.kt): the WebView type
// only. Deliberately NO androidx.webkit beside it for the
// PyreonWebViewDocumentStart service: that file is compiled into every app that
// renders a WebView, with or without the artifact, so it must compile without it
// (#4958) — this compile is the proof.
const ANDROID_WEBKIT_WEBVIEW_STUBS = `package android.webkit

public open class WebView
`

// androidx.webkit for the use-gated PyreonWebViewDocumentStartWebkit service
// (primitives native/kotlin-webview) — EXACTLY the three members it calls, with the
// real signatures (webkit 1.18.0: static Java methods, hence @JvmStatic objects).
const ANDROIDX_WEBKIT_STUBS = `package androidx.webkit

import android.webkit.WebView

public interface ScriptHandler {
  public fun remove()
}

public object WebViewFeature {
  public const val DOCUMENT_START_SCRIPT: String = "DOCUMENT_START_SCRIPT"

  @JvmStatic
  public fun isFeatureSupported(feature: String): Boolean = false
}

public object WebViewCompat {
  @JvmStatic
  @Suppress("UNUSED_PARAMETER")
  public fun addDocumentStartJavaScript(webview: WebView, script: String, allowedOriginRules: Set<String>): ScriptHandler =
    object : ScriptHandler {
      override fun remove() {}
    }
}
`

// android.os for the STREAM service — EXACTLY what PyreonStreamAndroid.kt
// touches: a main-looper Handler whose `post` carries every observable write
// of the stream loop off the reader thread. Its own mirror, per the rule above.
const ANDROID_OS_STREAM_HANDLER_STUBS = `package android.os

public class Looper {
  public companion object {
    public fun getMainLooper(): Looper = Looper()
  }
}

public class Handler(looper: Looper) {
  @Suppress("UNUSED_PARAMETER")
  public fun post(r: Runnable): Boolean = true
}
`

// android.os for the CONNECTIVITY service — EXACTLY what
// PyreonNetworkStatusAndroid.kt touches: a main-looper Handler used for (a)
// the registerNetworkCallback delivery thread and (b) the reconciliation
// re-read loop (postDelayed / removeCallbacks). Separate from
// ANDROID_OS_HANDLER_STUBS (websocket — `post` only): per-service exact
// mirrors, because a shared superset masks (the 4x-documented rule).
const ANDROID_OS_CONNECTIVITY_HANDLER_STUBS = `package android.os

public class Looper {
  public companion object {
    public fun getMainLooper(): Looper = Looper()
  }
}

public class Handler(looper: Looper) {
  @Suppress("UNUSED_PARAMETER")
  public fun postDelayed(r: Runnable, delayMillis: Long): Boolean = true
  @Suppress("UNUSED_PARAMETER")
  public fun removeCallbacks(r: Runnable) {}
}
`

const OKHTTP3_STUBS = `package okhttp3

open class OkHttpClient {
    fun newWebSocket(request: Request, listener: WebSocketListener): WebSocket =
        throw UnsupportedOperationException("stub")
}

class Request private constructor() {
    class Builder {
        fun url(url: String): Builder = this
        fun build(): Request = throw UnsupportedOperationException("stub")
    }
}

class Response

interface WebSocket {
    fun send(text: String): Boolean
    fun close(code: Int, reason: String?): Boolean
}

abstract class WebSocketListener {
    open fun onOpen(webSocket: WebSocket, response: Response) {}
    open fun onMessage(webSocket: WebSocket, text: String) {}
    open fun onClosing(webSocket: WebSocket, code: Int, reason: String) {}
    open fun onClosed(webSocket: WebSocket, code: Int, reason: String) {}
    open fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {}
}
`

// PyreonSelect-specific stubs — the Compose UI / foundation / Material 3
// (1.4) surface the composable uses, mirrored by NAME and parameter type for
// every member it touches (the real functions carry more defaulted parameters;
// the call sites name every argument, so omitting an unused default cannot
// mask a wrong one). The composable RUNS on the emulator, against the real
// Material 3, in the tasks showcase's `/select` page test.
const SELECT_COMPOSE_UI_STUBS = `package androidx.compose.ui
interface Modifier {
    companion object : Modifier
}
`

const SELECT_COMPOSE_LAYOUT_STUBS = `package androidx.compose.foundation.layout
import androidx.compose.ui.Modifier
interface ColumnScope
fun Modifier.fillMaxWidth(fraction: Float = 1f): Modifier = this
`

const SELECT_MATERIAL3_STUBS = `package androidx.compose.material3
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
@RequiresOptIn(level = RequiresOptIn.Level.WARNING)
annotation class ExperimentalMaterial3Api
@JvmInline
value class ExposedDropdownMenuAnchorType private constructor(private val name: String) {
    companion object {
        val PrimaryNotEditable = ExposedDropdownMenuAnchorType("PrimaryNotEditable")
        val PrimaryEditable = ExposedDropdownMenuAnchorType("PrimaryEditable")
        val SecondaryEditable = ExposedDropdownMenuAnchorType("SecondaryEditable")
    }
}
abstract class ExposedDropdownMenuBoxScope {
    abstract fun Modifier.menuAnchor(type: ExposedDropdownMenuAnchorType, enabled: Boolean = true): Modifier
    @Composable
    fun ExposedDropdownMenu(
        expanded: Boolean,
        onDismissRequest: () -> Unit,
        modifier: Modifier = Modifier,
        content: @Composable ColumnScope.() -> Unit,
    ) {}
}
@ExperimentalMaterial3Api
@Composable
fun ExposedDropdownMenuBox(
    expanded: Boolean,
    onExpandedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    content: @Composable ExposedDropdownMenuBoxScope.() -> Unit,
) {}
object ExposedDropdownMenuDefaults {
    @Composable
    fun TrailingIcon(expanded: Boolean, modifier: Modifier = Modifier) {}
}
@Composable
fun OutlinedTextField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    readOnly: Boolean = false,
    placeholder: (@Composable () -> Unit)? = null,
    trailingIcon: (@Composable () -> Unit)? = null,
    singleLine: Boolean = false,
) {}
@Composable
fun DropdownMenuItem(
    text: @Composable () -> Unit,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {}
@Composable
fun Text(text: String, modifier: Modifier = Modifier) {}
`

// PyreonIntl-specific stubs — the android.icu surface PyreonIntl.kt uses,
// mirrored EXACTLY (member names, nullability, constant values). android.icu is
// Android's bundled ICU4J (API 24+); the JVM has no equivalent, so the runtime
// is typechecked here and RUN on the emulator (IntlDifferentialTest, against the
// V8 oracle table). Java getters/setters appear as Kotlin properties, which is
// how the source reads them (`f.timeZone = …`, `f.isGroupingUsed = …`).
const ICU_STUBS = `package android.icu.util
class ULocale private constructor() {
    companion object {
        @JvmStatic fun getDefault(): ULocale = ULocale()
        @JvmStatic fun forLanguageTag(languageTag: String): ULocale = ULocale()
    }
}
open class TimeZone {
    companion object {
        @JvmStatic fun getTimeZone(ID: String): TimeZone = TimeZone()
        @JvmStatic fun getCanonicalID(ID: String): String? = null
    }
}
open class Currency {
    companion object {
        @JvmStatic fun getInstance(theISOCode: String): Currency = Currency()
    }
}
`

const ICU_TEXT_STUBS = `package android.icu.text
import android.icu.util.Currency
import android.icu.util.TimeZone
import android.icu.util.ULocale
abstract class DateFormat {
    var timeZone: TimeZone = TimeZone()
    fun format(date: java.util.Date): String = ""
    companion object {
        const val NONE: Int = -1
        const val FULL: Int = 0
        const val LONG: Int = 1
        const val MEDIUM: Int = 2
        const val SHORT: Int = 3
        @JvmStatic fun getDateTimeInstance(dateStyle: Int, timeStyle: Int, locale: ULocale): DateFormat = SimpleDateFormat("", locale)
    }
}
open class SimpleDateFormat(pattern: String, locale: ULocale) : DateFormat()
open class DateTimePatternGenerator {
    fun getBestPattern(skeleton: String, options: Int): String = ""
    companion object {
        const val MATCH_HOUR_FIELD_LENGTH: Int = 1 shl 11
        @JvmStatic fun getInstance(uLocale: ULocale): DateTimePatternGenerator = DateTimePatternGenerator()
    }
}
abstract class NumberFormat {
    var currency: Currency? = null
    var roundingMode: Int = 6
    var minimumFractionDigits: Int = 0
    var maximumFractionDigits: Int = 3
    var minimumIntegerDigits: Int = 1
    var isGroupingUsed: Boolean = true
    fun format(number: Double): String = ""
    companion object {
        const val NUMBERSTYLE: Int = 0
        const val CURRENCYSTYLE: Int = 1
        const val PERCENTSTYLE: Int = 2
        const val ISOCURRENCYSTYLE: Int = 5
        const val PLURALCURRENCYSTYLE: Int = 6
        @JvmStatic fun getInstance(desiredLocale: ULocale, choice: Int): NumberFormat = object : NumberFormat() {}
    }
}
`

const ICU_MATH_STUBS = `package android.icu.math
class BigDecimal {
    companion object {
        const val ROUND_HALF_UP: Int = 4
    }
}
`

// PyreonHttpOkHttp-specific stubs — the okhttp3 REQUEST/RESPONSE surface of
// the supported versions (4.12 and 5.x), mirrored EXACTLY; the one member whose
// shape differs, `Response.body`, is filled in per version (`okhttpHttpStubs`). Deliberately SEPARATE from OKHTTP3_STUBS above (which
// mirrors the websocket surface): each service compiles alone against only its
// own stubs, and merging the two would hand the websocket check a
// `newCall`/`execute` it never uses, and this one a `newWebSocket` it never
// uses — supersets, and supersets mask.
//
// The shapes that matter and are easy to get wrong: `Request.Builder.method`
// takes `(String, RequestBody?)` — a NULLABLE body, which is the whole reason
// the executor branches per verb; `toRequestBody` and `toMediaTypeOrNull` are
// COMPANION extensions in 4.x (not top-level functions); `Response` is
// `Closeable` so `use { }` resolves; `Response.body` is NULLABLE in 4.x and
// NON-NULL in 5.x, and the runtime ships as SOURCE compiled against whichever
// the app pins (create-multiplatform 0.52/0.53 scaffolded 4.12.0, 0.54+ pins
// 5.x), so the service is compiled against BOTH shapes and must be free of
// warnings on each (#4946: a `?.` on the 5.x body warned in every app; a bare
// `.string()` does not compile on 4.x); and `string()` consumes the stream; and `Headers` is `Iterable<Pair<String,
// String>>`, which is what makes the destructuring loop compile.
// The Android surface PyreonUploadAndroid.kt resolves a `content://` URI through — exactly
// what that file touches, one file per real package (per-service stubs stay minimal:
// a superset masks, a subset manufactures failures).
const UPLOAD_ANDROID_CONTENT_STUBS = `package android.content

import android.database.Cursor
import android.net.Uri

open class Context {
  open val applicationContext: Context get() = this
  open val contentResolver: ContentResolver get() = ContentResolver()
}

open class ContentResolver {
  @Suppress("UNUSED_PARAMETER")
  fun query(uri: Uri, projection: Array<String>?, selection: String?, selectionArgs: Array<String>?, sortOrder: String?): Cursor? = null
  @Suppress("UNUSED_PARAMETER")
  fun getType(uri: Uri): String? = null
  @Suppress("UNUSED_PARAMETER")
  fun openInputStream(uri: Uri): java.io.InputStream? = null
}
`

const UPLOAD_ANDROID_DATABASE_STUBS = `package android.database

interface Cursor : java.io.Closeable {
  fun moveToFirst(): Boolean
  fun getColumnIndex(columnName: String): Int
  fun isNull(columnIndex: Int): Boolean
  fun getString(columnIndex: Int): String
  fun getLong(columnIndex: Int): Long
}
`

const UPLOAD_ANDROID_NET_STUBS = `package android.net

abstract class Uri {
  abstract val lastPathSegment: String?
  companion object {
    @Suppress("UNUSED_PARAMETER")
    fun parse(uriString: String): Uri = throw UnsupportedOperationException("stub")
  }
}
`

const UPLOAD_ANDROID_PROVIDER_STUBS = `package android.provider

object OpenableColumns {
  const val DISPLAY_NAME: String = "_display_name"
  const val SIZE: String = "_size"
}
`

// okio's BufferedSink, exactly as far as a streamed RequestBody uses it: `outputStream()`.
const OKIO_SINK_STUBS = `package okio

interface BufferedSink {
  fun outputStream(): java.io.OutputStream
}
`

/** `Response.body` per supported OkHttp major: nullable in 4.x, non-null in 5.x. */
const OKHTTP_RESPONSE_BODY = {
  '4': 'val body: ResponseBody? = null',
  '5': 'val body: ResponseBody = ResponseBody()',
} as const

const okhttpHttpStubs = (major: keyof typeof OKHTTP_RESPONSE_BODY): string =>
  OKHTTP3_HTTP_STUBS.replace('__RESPONSE_BODY__', OKHTTP_RESPONSE_BODY[major])

const OKHTTP3_HTTP_STUBS = `package okhttp3

import java.io.Closeable

class MediaType {
  companion object {
    fun String.toMediaTypeOrNull(): MediaType? = null
  }
}

// The members a STREAMED body overrides, as declared by OkHttp 4: contentType and
// writeTo are abstract, contentLength is open with -1 meaning "unknown, send chunked".
abstract class RequestBody {
  abstract fun contentType(): MediaType?
  open fun contentLength(): Long = -1L
  open fun isOneShot(): Boolean = false
  abstract fun writeTo(sink: okio.BufferedSink)
  companion object {
    @Suppress("UNUSED_PARAMETER")
    fun String.toRequestBody(contentType: MediaType? = null): RequestBody =
      throw UnsupportedOperationException("stub")
    @Suppress("UNUSED_PARAMETER")
    fun ByteArray.toRequestBody(contentType: MediaType? = null, offset: Int = 0, byteCount: Int = size): RequestBody =
      throw UnsupportedOperationException("stub")
  }
}

class Headers : Iterable<Pair<String, String>> {
  override fun iterator(): Iterator<Pair<String, String>> = emptyList<Pair<String, String>>().iterator()
}

class ResponseBody {
  fun string(): String = ""
}

class Response : Closeable {
  val code: Int = 0
  val headers: Headers = Headers()
  __RESPONSE_BODY__
  override fun close() {}
}

interface Call {
  fun execute(): Response
}

class Request private constructor() {
  val method: String = ""
  val body: RequestBody? = null
  fun newBuilder(): Builder = Builder()
  class Builder {
    fun url(url: String): Builder = this
    fun addHeader(name: String, value: String): Builder = this
    fun removeHeader(name: String): Builder = this
    @Suppress("UNUSED_PARAMETER")
    fun method(method: String, body: RequestBody?): Builder = this
    fun build(): Request = throw UnsupportedOperationException("stub")
  }
}

fun interface Interceptor {
  fun intercept(chain: Chain): Response
  interface Chain {
    fun request(): Request
    fun proceed(request: Request): Response
  }
}

open class OkHttpClient {
  fun newCall(request: Request): Call = throw UnsupportedOperationException("stub")
  // A per-call deadline (\`timeoutMs\`): the real \`newBuilder()\` shares the pool and dispatcher.
  fun newBuilder(): Builder = throw UnsupportedOperationException("stub")
  class Builder {
    @Suppress("UNUSED_PARAMETER")
    fun callTimeout(timeout: Long, unit: java.util.concurrent.TimeUnit): Builder = this
    @Suppress("UNUSED_PARAMETER")
    fun addNetworkInterceptor(interceptor: Interceptor): Builder = this
    fun build(): OkHttpClient = throw UnsupportedOperationException("stub")
  }
}
`

// PyreonImagePicker-specific stubs — the androidx.activity ActivityResult
// surface the Android Photo Picker is driven through.
//
// STUB FIDELITY (the load-bearing rule — a stub that is a SUPERSET of the real
// library MASKS the exact bug it exists to catch): these mirror the REAL
// androidx.activity signatures. `ActivityResultLauncher<I>` is an abstract
// class (not an interface) whose `launch(input: I)` is the single-arg overload;
// `PickVisualMediaRequest` is BOTH a class and a same-named builder FUNCTION
// taking a `VisualMediaType`; `ImageOnly` is an object implementing that
// interface, nested under `ActivityResultContracts.PickVisualMedia`. Getting
// any of those shapes wrong here would let a mis-typed launch() call through.
const ANDROIDX_ACTIVITY_RESULT_STUBS = `package androidx.activity.result

import androidx.activity.result.contract.ActivityResultContracts

abstract class ActivityResultLauncher<I> {
  @Suppress("UNUSED_PARAMETER")
  fun launch(input: I) {}
}

class PickVisualMediaRequest

@Suppress("UNUSED_PARAMETER", "FunctionName")
fun PickVisualMediaRequest(
  mediaType: ActivityResultContracts.PickVisualMedia.VisualMediaType =
    ActivityResultContracts.PickVisualMedia.ImageAndVideo,
): PickVisualMediaRequest = PickVisualMediaRequest()
`

// Mirrors the REAL androidx.activity nesting: VisualMediaType is a SEALED
// interface and ImageOnly/VideoOnly/ImageAndVideo are objects nested DIRECTLY
// in PickVisualMedia (NOT in its companion — a companion-nested object would
// resolve as PickVisualMedia.Companion.ImageOnly and silently diverge from the
// real call site). kotlinc rejected the first draft of this stub for exactly
// that, which is the stub-fidelity rule earning its keep.
const ANDROIDX_ACTIVITY_CONTRACT_STUBS = `package androidx.activity.result.contract

class ActivityResultContracts {
  class PickVisualMedia {
    sealed interface VisualMediaType
    object ImageOnly : VisualMediaType
    object VideoOnly : VisualMediaType
    object ImageAndVideo : VisualMediaType
  }
}
`

// PyreonDateField-specific stubs — the Android / Compose UI / foundation /
// Material 3 (1.4) surface the date / time field uses, by NAME and parameter
// type for every member it touches (the real functions carry more defaulted
// parameters; the call sites name every argument, so an omitted unused default
// cannot mask a wrong one). The composable RUNS on the emulator against the
// real Material 3, in the tasks showcase's /dates page test.
const DATEFIELD_ANDROID_STUBS = `package android.content
open class Context
`

const DATEFIELD_ANDROID_R_STUBS = `package android
object R {
    object string {
        const val ok: Int = 17039370
        const val cancel: Int = 17039360
    }
}
`

const DATEFIELD_ANDROID_FORMAT_STUBS = `package android.text.format
import android.content.Context
open class DateFormat {
    companion object {
        @JvmStatic fun is24HourFormat(context: Context): Boolean = true
    }
}
`

const DATEFIELD_COMPOSE_UI_STUBS = `package androidx.compose.ui
interface Modifier {
    companion object : Modifier
}
`

const DATEFIELD_COMPOSE_PLATFORM_STUBS = `package androidx.compose.ui.platform
import android.content.Context
import androidx.compose.runtime.Composable
object LocalContext {
    val current: Context @Composable get() = Context()
}
`

const DATEFIELD_COMPOSE_RES_STUBS = `package androidx.compose.ui.res
import androidx.compose.runtime.Composable
@Composable fun stringResource(id: Int): String = ""
`

const DATEFIELD_COMPOSE_GRAPHICS_STUBS = `package androidx.compose.ui.graphics.vector
class ImageVector
`

const DATEFIELD_FOUNDATION_STUBS = `package androidx.compose.foundation
import androidx.compose.ui.Modifier
fun Modifier.clickable(enabled: Boolean = true, onClick: () -> Unit): Modifier = this
`

const DATEFIELD_LAYOUT_STUBS = `package androidx.compose.foundation.layout
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
interface ColumnScope
interface BoxScope {
    fun Modifier.matchParentSize(): Modifier = this
}
interface RowScope {
    fun Modifier.weight(weight: Float, fill: Boolean = true): Modifier = this
}
fun Modifier.fillMaxWidth(fraction: Float = 1f): Modifier = this
@Composable fun Box(modifier: Modifier = Modifier, content: @Composable BoxScope.() -> Unit) {}
// The content-less overload real Compose has, for a box that is only a modifier.
@Composable fun Box(modifier: Modifier) {}
@Composable fun Row(modifier: Modifier = Modifier, content: @Composable RowScope.() -> Unit) {}
`

const DATEFIELD_ICONS_STUBS = `package androidx.compose.material.icons
object Icons {
    object Filled
}
`

const DATEFIELD_ICONS_FILLED_STUBS = `package androidx.compose.material.icons.filled
import androidx.compose.material.icons.Icons
import androidx.compose.ui.graphics.vector.ImageVector
val Icons.Filled.Clear: ImageVector get() = ImageVector()
`

const DATEFIELD_MATERIAL3_STUBS = `package androidx.compose.material3
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
@RequiresOptIn(level = RequiresOptIn.Level.WARNING)
annotation class ExperimentalMaterial3Api
interface SelectableDates {
    fun isSelectableDate(utcTimeMillis: Long): Boolean = true
    fun isSelectableYear(year: Int): Boolean = true
}
interface DatePickerState {
    var selectedDateMillis: Long?
}
interface TimePickerState {
    val hour: Int
    val minute: Int
}
@ExperimentalMaterial3Api
@Composable
fun rememberDatePickerState(
    initialSelectedDateMillis: Long? = null,
    selectableDates: SelectableDates = object : SelectableDates {},
): DatePickerState = object : DatePickerState { override var selectedDateMillis: Long? = null }
@ExperimentalMaterial3Api
@Composable
fun rememberTimePickerState(initialHour: Int = 0, initialMinute: Int = 0, is24Hour: Boolean = true): TimePickerState =
    object : TimePickerState { override val hour = initialHour; override val minute = initialMinute }
@ExperimentalMaterial3Api
@Composable
fun DatePicker(state: DatePickerState, modifier: Modifier = Modifier) {}
@ExperimentalMaterial3Api
@Composable
fun TimePicker(state: TimePickerState, modifier: Modifier = Modifier) {}
@ExperimentalMaterial3Api
@Composable
fun DatePickerDialog(
    onDismissRequest: () -> Unit,
    confirmButton: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    dismissButton: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {}
@Composable
fun AlertDialog(
    onDismissRequest: () -> Unit,
    confirmButton: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    dismissButton: (@Composable () -> Unit)? = null,
    text: (@Composable () -> Unit)? = null,
) {}
@Composable
fun TextButton(onClick: () -> Unit, modifier: Modifier = Modifier, content: @Composable () -> Unit) {}
@Composable
fun IconButton(onClick: () -> Unit, modifier: Modifier = Modifier, content: @Composable () -> Unit) {}
@Composable
fun Icon(imageVector: ImageVector, contentDescription: String?, modifier: Modifier = Modifier) {}
@Composable
fun OutlinedTextField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    readOnly: Boolean = false,
    placeholder: (@Composable () -> Unit)? = null,
    singleLine: Boolean = false,
) {}
@Composable
fun Text(text: String, modifier: Modifier = Modifier) {}
`

const DATEFIELD_STUB_FILES: ReadonlyArray<readonly [string, string]> = [
  ['DateFieldAndroidContent.kt', DATEFIELD_ANDROID_STUBS],
  ['DateFieldAndroidR.kt', DATEFIELD_ANDROID_R_STUBS],
  ['DateFieldAndroidFormat.kt', DATEFIELD_ANDROID_FORMAT_STUBS],
  ['DateFieldComposeUi.kt', DATEFIELD_COMPOSE_UI_STUBS],
  ['DateFieldComposePlatform.kt', DATEFIELD_COMPOSE_PLATFORM_STUBS],
  ['DateFieldComposeRes.kt', DATEFIELD_COMPOSE_RES_STUBS],
  ['DateFieldComposeGraphics.kt', DATEFIELD_COMPOSE_GRAPHICS_STUBS],
  ['DateFieldFoundation.kt', DATEFIELD_FOUNDATION_STUBS],
  ['DateFieldLayout.kt', DATEFIELD_LAYOUT_STUBS],
  ['DateFieldIcons.kt', DATEFIELD_ICONS_STUBS],
  ['DateFieldIconsFilled.kt', DATEFIELD_ICONS_FILLED_STUBS],
  ['DateFieldMaterial3.kt', DATEFIELD_MATERIAL3_STUBS],
]

const KOTLINX_COROUTINES_STUBS = `package kotlinx.coroutines

import kotlin.coroutines.CoroutineContext
import kotlin.coroutines.EmptyCoroutineContext

interface CoroutineContextElement : CoroutineContext.Element
abstract class CoroutineDispatcher : CoroutineContext.Element {
  override val key: CoroutineContext.Key<*> get() = Key
  companion object Key : CoroutineContext.Key<CoroutineDispatcher>
}

object Dispatchers {
  val IO: CoroutineDispatcher = object : CoroutineDispatcher() {}
  val Main: CoroutineDispatcher = object : CoroutineDispatcher() {}
  val Unconfined: CoroutineDispatcher = object : CoroutineDispatcher() {}
  val Default: CoroutineDispatcher = object : CoroutineDispatcher() {}
}

interface Job {
  fun cancel()
}

@Suppress("UNUSED_PARAMETER")
class CoroutineScope(context: CoroutineContext = EmptyCoroutineContext)

// Real kotlinx.coroutines: \`launch\` is an EXTENSION function on
// CoroutineScope whose block has a CoroutineScope receiver — \`fun
// CoroutineScope.launch(block: suspend CoroutineScope.() -> Unit)\`.
// Stubbing it as a member function with a plain \`suspend () -> Unit\`
// block makes kotlinc reject \`scope.launch { delay(...); ... }\`
// because the trailing-closure lambda type doesn't match. Mirror
// the real shape (extension + CoroutineScope receiver) so the call
// site resolves.
@Suppress("UNUSED_PARAMETER")
fun CoroutineScope.launch(block: suspend CoroutineScope.() -> Unit): Job {
  // Stub no-op — tests should NOT depend on the body actually
  // running (the 2s reset timing is covered by Swift's
  // PyreonRuntimeTests). delay() in the body is also stubbed as
  // a no-op so the body would complete instantly if it did run.
  return object : Job { override fun cancel() {} }
}

@Suppress("UNUSED_PARAMETER")
suspend fun delay(timeMillis: Long) { /* no-op stub */ }

// CompletableDeferred — PyreonImagePicker's callback-to-suspend bridge. Real
// shape: \`Deferred<T> : Job\` with \`suspend fun await(): T\`;
// \`CompletableDeferred<T> : Deferred<T>\` adds \`complete(value: T): Boolean\`
// (false when already completed); the same-named FUNCTION is the factory.
//
// Unlike the no-op \`launch\`/\`delay\` stubs above, this one is FUNCTIONAL:
// the picker's whole contract is "launch, suspend, resume when the
// ActivityResult callback fires", and a no-op await could not exercise it. It
// is built on kotlin-stdlib coroutine primitives only (suspendCoroutine), so it
// stays dependency-free like the rest of this harness.
interface Deferred<T> : Job {
  suspend fun await(): T
}

interface CompletableDeferred<T> : Deferred<T> {
  fun complete(value: T): Boolean
}

private val NOT_COMPLETED = Any()

private class CompletableDeferredImpl<T> : CompletableDeferred<T> {
  private var settled: Any? = NOT_COMPLETED
  private var waiter: kotlin.coroutines.Continuation<T>? = null

  override fun cancel() {}

  override fun complete(value: T): Boolean {
    if (settled !== NOT_COMPLETED) return false
    settled = value
    val pending = waiter
    waiter = null
    pending?.resumeWith(Result.success(value))
    return true
  }

  @Suppress("UNCHECKED_CAST")
  override suspend fun await(): T =
    kotlin.coroutines.suspendCoroutine { cont ->
      if (settled !== NOT_COMPLETED) cont.resumeWith(Result.success(settled as T))
      else waiter = cont
    }
}

@Suppress("UNUSED_PARAMETER", "FunctionName")
fun <T> CompletableDeferred(parent: Job? = null): CompletableDeferred<T> =
  CompletableDeferredImpl()
`

// PyreonGeolocationAndroid-only stubs — the android.location +
// android.os.Looper + Manifest/PackageManager/Context surface
// AndroidLocationSource touches, mirrored EXACTLY (per-service, minimal —
// a superset stub masks). The Context carries getSystemService +
// checkSelfPermission (the members the source calls); LOCATION_SERVICE is
// the companion constant the lookup keys on.
/**
 * Minimal `android.net` + Context surface for PyreonNetworkStatusAndroid.
 * Mirrors ONLY the members that file touches — a superset stub masks a real
 * break, a subset manufactures one, so this is deliberately exact.
 */
const ANDROID_LOCATION_STUBS = `package android.location

import android.os.Bundle
import android.os.Looper

open class Location(provider: String) {
  var latitude: Double = 0.0
  var longitude: Double = 0.0
  var accuracy: Float = 0f
  var elapsedRealtimeNanos: Long = 0L
  fun hasAccuracy(): Boolean = false
}

interface LocationListener {
  fun onLocationChanged(location: Location)
  fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
  fun onProviderDisabled(provider: String)
  fun onProviderEnabled(provider: String)
}

class LocationManager {
  fun isProviderEnabled(provider: String): Boolean = false
  fun getLastKnownLocation(provider: String): Location? = null
  fun requestLocationUpdates(
    provider: String,
    minTimeMs: Long,
    minDistanceM: Float,
    listener: LocationListener,
    looper: Looper?,
  ) {}
  fun removeUpdates(listener: LocationListener) {}
  companion object {
    const val GPS_PROVIDER: String = "gps"
    const val NETWORK_PROVIDER: String = "network"
  }
}
`

const ANDROID_LOCATION_SUPPORT_STUBS = `package android.os

class Bundle
class Looper private constructor() {
  companion object {
    private val main = Looper()
    fun getMainLooper(): Looper = main
  }
}

// For the timeout, whose scheduler is PyreonRateLimit.kt's: inline, as in ANDROID_OS_RATELIMIT_HANDLER_STUBS.
class Handler(looper: Looper) {
  fun post(r: Runnable): Boolean {
    r.run()
    return true
  }
}

object SystemClock {
  fun elapsedRealtimeNanos(): Long = System.nanoTime()
}
`

const ANDROID_LOCATION_CONTEXT_STUBS = `package android.content

open class Context {
  open val applicationContext: Context get() = this
  open fun getSystemService(name: String): Any? = null
  open fun checkSelfPermission(permission: String): Int = -1
  companion object {
    const val LOCATION_SERVICE: String = "location"
  }
}
`

const ANDROID_LOCATION_MANIFEST_STUBS = `package android

object Manifest {
  object permission {
    const val ACCESS_FINE_LOCATION: String = "android.permission.ACCESS_FINE_LOCATION"
    const val ACCESS_COARSE_LOCATION: String = "android.permission.ACCESS_COARSE_LOCATION"
  }
}
`

const ANDROID_LOCATION_PM_STUBS = `package android.content.pm

object PackageManager {
  const val PERMISSION_GRANTED: Int = 0
}
`

const tempDir = mkdtempSync(join(tmpdir(), 'pyreon-kotlin-runtime-verify-'))
// Failure paths below call `process.exit(1)`, which ends the process without
// running the `finally` at the bottom. An exit handler runs either way.
process.on('exit', () => rmSync(tempDir, { recursive: true, force: true }))

try {
  const composeRuntimePath = join(tempDir, 'ComposeRuntime.kt')
  const composeSnapshotPath = join(tempDir, 'ComposeSnapshot.kt')
  const kotlinxSerializationPath = join(tempDir, 'KotlinxSerialization.kt')
  const kotlinxSerializationJsonPath = join(tempDir, 'KotlinxSerializationJson.kt')
  // Per-service Android/coroutines stubs (Clipboard-only)
  const androidContentPath = join(tempDir, 'AndroidContent.kt')
  const androidxCoreContentPath = join(tempDir, 'AndroidxCoreContent.kt')
  const kotlinxCoroutinesPath = join(tempDir, 'KotlinxCoroutines.kt')

  writeFileSync(composeRuntimePath, COMPOSE_RUNTIME_STUBS, 'utf8')
  writeFileSync(composeSnapshotPath, COMPOSE_SNAPSHOT_STUBS, 'utf8')
  const androidContentDatabasePath = join(tempDir, 'AndroidContentDatabase.kt')
  const composePlatformPath = join(tempDir, 'ComposeUiPlatform.kt')
  writeFileSync(kotlinxSerializationPath, KOTLINX_SERIALIZATION_STUBS, 'utf8')
  writeFileSync(kotlinxSerializationJsonPath, KOTLINX_SERIALIZATION_JSON_STUBS, 'utf8')
  if (
    SERVICE === 'PyreonDatabase' ||
    SERVICE === 'PyreonDatabaseAndroid' ||
    SERVICE === 'PyreonStorageAndroid' ||
    SERVICE === 'PyreonStorage' ||
    SERVICE === 'PyreonSecureStorageAndroid'
  ) {
    writeFileSync(androidContentDatabasePath, ANDROID_CONTENT_DATABASE_STUBS, 'utf8')
  }
  // PyreonCrashReporterAndroid: its own Context + PackageManager stubs, and
  // the Compose LocalContext platform stub.
  const androidCrashPmPath = join(tempDir, 'AndroidContentPm.kt')
  if (SERVICE === 'PyreonCrashReporterAndroid') {
    writeFileSync(androidContentDatabasePath, ANDROID_CRASH_CONTEXT_STUBS, 'utf8')
    writeFileSync(androidCrashPmPath, ANDROID_CRASH_PM_STUBS, 'utf8')
    writeFileSync(composePlatformPath, ANDROIDX_COMPOSE_PLATFORM_STUBS, 'utf8')
  }
  const androidKeystorePath = join(tempDir, 'AndroidKeystore.kt')
  if (SERVICE === 'PyreonSecureStorageAndroid') {
    writeFileSync(androidKeystorePath, ANDROID_KEYSTORE_STUBS, 'utf8')
  }
  if (
    SERVICE === 'PyreonStorage' ||
    SERVICE === 'PyreonStorageAndroid' ||
    // Co-located storage verifies ALL of Backends/Storage/StorageAndroid/
    // SecureStorage/SecureStorageAndroid as ONE group under this service (only
    // it supplies BOTH android.content + keystore); the Compose half
    // (PyreonStorage.kt) then also needs the LocalContext platform stub.
    SERVICE === 'PyreonSecureStorageAndroid'
  ) {
    writeFileSync(composePlatformPath, ANDROIDX_COMPOSE_PLATFORM_STUBS, 'utf8')
  }
  // @pyreon/flow's edge geometry (Path builder + hex color) — the pure half of
  // its edge canvas, split out so it is verified here instead of by nothing.
  const composeGraphicsPath = join(tempDir, 'AndroidxComposeGraphics.kt')
  if (SERVICE === 'PyreonFlowEdgeGeometry') {
    writeFileSync(composeGraphicsPath, ANDROIDX_COMPOSE_GRAPHICS_STUBS, 'utf8')
  }
  if (SERVICE === 'PyreonClipboard') {
    writeFileSync(androidContentPath, ANDROID_CONTENT_STUBS, 'utf8')
    writeFileSync(androidxCoreContentPath, ANDROIDX_CORE_CONTENT_STUBS, 'utf8')
    writeFileSync(kotlinxCoroutinesPath, KOTLINX_COROUTINES_STUBS, 'utf8')
  }
  // The i18n dir verifies whole-dir, under the service named after its FIRST file, and directory order is the
  // filesystem's (APFS listed PyreonLocales.kt first), so both names select the stub.
  const localeListPath = join(tempDir, 'AndroidOsLocaleList.kt')
  const wantsLocaleList = SERVICE === 'PyreonI18n' || SERVICE === 'PyreonLocales'
  if (wantsLocaleList) {
    writeFileSync(localeListPath, ANDROID_OS_LOCALELIST_STUBS, 'utf8')
  }
  const localeListStubs = wantsLocaleList ? [localeListPath] : []
  // PyreonToast's auto-dismiss uses CoroutineScope.launch { delay(...) }.
  if (SERVICE === 'PyreonToast') {
    writeFileSync(kotlinxCoroutinesPath, KOTLINX_COROUTINES_STUBS, 'utf8')
  }
  const hapticFeedbackPath = join(tempDir, 'AndroidxComposeHaptic.kt')
  if (SERVICE === 'PyreonHaptics') {
    writeFileSync(hapticFeedbackPath, ANDROIDX_COMPOSE_HAPTIC_STUBS, 'utf8')
  }
  const shareIntentPath = join(tempDir, 'AndroidContentShare.kt')
  if (SERVICE === 'PyreonShare') {
    writeFileSync(shareIntentPath, ANDROID_SHARE_STUBS, 'utf8')
  }
  const pickerResultPath = join(tempDir, 'AndroidxActivityResult.kt')
  const pickerContractPath = join(tempDir, 'AndroidxActivityContract.kt')
  if (SERVICE === 'PyreonImagePicker') {
    writeFileSync(pickerResultPath, ANDROIDX_ACTIVITY_RESULT_STUBS, 'utf8')
    writeFileSync(pickerContractPath, ANDROIDX_ACTIVITY_CONTRACT_STUBS, 'utf8')
    writeFileSync(kotlinxCoroutinesPath, KOTLINX_COROUTINES_STUBS, 'utf8')
  }
  // PyreonFilePicker (M3.8) references ActivityResultLauncher<Array<String>> (the
  // generic launcher stub) + CompletableDeferred. Its runtime source doesn't
  // reference ActivityResultContracts (the OpenDocument contract lives in the
  // EMIT, not the runtime), but the result stub's PickVisualMediaRequest factory
  // default references ActivityResultContracts internally, so the contract stub
  // is included to keep the result stub self-consistent.
  if (SERVICE === 'PyreonFilePicker') {
    writeFileSync(pickerResultPath, ANDROIDX_ACTIVITY_RESULT_STUBS, 'utf8')
    writeFileSync(pickerContractPath, ANDROIDX_ACTIVITY_CONTRACT_STUBS, 'utf8')
    writeFileSync(kotlinxCoroutinesPath, KOTLINX_COROUTINES_STUBS, 'utf8')
  }
  const linkingContentPath = join(tempDir, 'AndroidContentLinking.kt')
  const linkingNetPath = join(tempDir, 'AndroidNet.kt')
  const linkingLogPath = join(tempDir, 'AndroidLogLinking.kt')
  if (SERVICE === 'PyreonLinking') {
    writeFileSync(linkingContentPath, ANDROID_LINKING_CONTENT_STUBS, 'utf8')
    writeFileSync(linkingNetPath, ANDROID_NET_STUBS, 'utf8')
    writeFileSync(linkingLogPath, ANDROID_LOG_STUBS, 'utf8')
  }
  const notifAppPath = join(tempDir, 'AndroidApp.kt')
  const notifContentPath = join(tempDir, 'AndroidContentNotif.kt')
  const notifOsPath = join(tempDir, 'AndroidOs.kt')
  const notifRPath = join(tempDir, 'AndroidR.kt')
  const notifCorePath = join(tempDir, 'AndroidxCoreApp.kt')
  if (SERVICE === 'PyreonNotifications') {
    writeFileSync(notifAppPath, ANDROID_APP_NOTIF_STUBS, 'utf8')
    writeFileSync(notifContentPath, ANDROID_CONTENT_NOTIF_STUBS, 'utf8')
    writeFileSync(notifOsPath, ANDROID_OS_STUBS, 'utf8')
    writeFileSync(notifRPath, ANDROID_R_STUBS, 'utf8')
    writeFileSync(notifCorePath, ANDROIDX_CORE_APP_STUBS, 'utf8')
  }
  const okhttpPath = join(tempDir, 'OkHttp3.kt')
  if (SERVICE === 'PyreonWebSocketOkHttp') {
    writeFileSync(okhttpPath, OKHTTP3_STUBS, 'utf8')
    // The transport hops every listener callback to the main looper.
    writeFileSync(join(tempDir, 'AndroidOsHandler.kt'), ANDROID_OS_HANDLER_STUBS, 'utf8')
  }
  if (SERVICE === 'PyreonStreamAndroid') {
    // The executor the emit hands the stream container: the main looper.
    writeFileSync(join(tempDir, 'AndroidOsHandler.kt'), ANDROID_OS_STREAM_HANDLER_STUBS, 'utf8')
  }
  if (SERVICE === 'PyreonRateLimit') {
    // The scheduler hops the user's body to the main looper before running it.
    writeFileSync(join(tempDir, 'AndroidOsHandler.kt'), ANDROID_OS_RATELIMIT_HANDLER_STUBS, 'utf8')
  }
  // <WebView> document start: the seam compiles against android.webkit ALONE;
  // the use-gated implementation adds the androidx.webkit mirror.
  const webViewDocStartStubs: string[] = []
  if (SERVICE === 'PyreonWebViewDocumentStart' || SERVICE === 'PyreonWebViewDocumentStartWebkit') {
    writeFileSync(join(tempDir, 'AndroidWebkitWebView.kt'), ANDROID_WEBKIT_WEBVIEW_STUBS, 'utf8')
    webViewDocStartStubs.push(join(tempDir, 'AndroidWebkitWebView.kt'))
  }
  if (SERVICE === 'PyreonWebViewDocumentStartWebkit') {
    writeFileSync(join(tempDir, 'AndroidxWebkit.kt'), ANDROIDX_WEBKIT_STUBS, 'utf8')
    webViewDocStartStubs.push(join(tempDir, 'AndroidxWebkit.kt'))
  }
  // PyreonDateField compiles beside the pure value module it is built on.
  const dateFieldStubs =
    SERVICE === 'PyreonDateField'
      ? [
          ...DATEFIELD_STUB_FILES.map(([name]) => join(tempDir, name)),
          resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonDateValue.kt'),
        ]
      : []
  if (SERVICE === 'PyreonDateField') {
    for (const [name, text] of DATEFIELD_STUB_FILES) writeFileSync(join(tempDir, name), text, 'utf8')
  }
  const selectStubs =
    SERVICE === 'PyreonSelect'
      ? [join(tempDir, 'SelectComposeUi.kt'), join(tempDir, 'SelectComposeLayout.kt'), join(tempDir, 'SelectMaterial3.kt')]
      : []
  if (SERVICE === 'PyreonSelect') {
    writeFileSync(selectStubs[0]!, SELECT_COMPOSE_UI_STUBS, 'utf8')
    writeFileSync(selectStubs[1]!, SELECT_COMPOSE_LAYOUT_STUBS, 'utf8')
    writeFileSync(selectStubs[2]!, SELECT_MATERIAL3_STUBS, 'utf8')
  }
  const icuStubs =
    SERVICE === 'PyreonIntl'
      ? [join(tempDir, 'IcuUtil.kt'), join(tempDir, 'IcuText.kt'), join(tempDir, 'IcuMath.kt')]
      : []
  if (SERVICE === 'PyreonIntl') {
    writeFileSync(icuStubs[0]!, ICU_STUBS, 'utf8')
    writeFileSync(icuStubs[1]!, ICU_TEXT_STUBS, 'utf8')
    writeFileSync(icuStubs[2]!, ICU_MATH_STUBS, 'utf8')
  }
  const okhttpHttpPath = join(tempDir, 'OkHttp3Http.kt')
  if (SERVICE === 'PyreonUploadAndroid') {
    writeFileSync(join(tempDir, 'UploadAndroidContent.kt'), UPLOAD_ANDROID_CONTENT_STUBS, 'utf8')
    writeFileSync(join(tempDir, 'UploadAndroidDatabase.kt'), UPLOAD_ANDROID_DATABASE_STUBS, 'utf8')
    writeFileSync(join(tempDir, 'UploadAndroidNet.kt'), UPLOAD_ANDROID_NET_STUBS, 'utf8')
    writeFileSync(join(tempDir, 'UploadAndroidProvider.kt'), UPLOAD_ANDROID_PROVIDER_STUBS, 'utf8')
  }
  if (SERVICE === 'PyreonHttpOkHttp') {
    writeFileSync(okhttpHttpPath, okhttpHttpStubs('5'), 'utf8')
    // The one okio member a streamed body writes through. Its own file: okio is a separate package.
    writeFileSync(join(tempDir, 'OkioSink.kt'), OKIO_SINK_STUBS, 'utf8')
  }

  const jarPath = join(tempDir, 'pyreon-runtime.jar')

  console.log(`[verify-kotlin] kotlinc: ${kotlinc}`)
  console.log(`[verify-kotlin] mode: ${typecheckOnly ? 'typecheck-only' : 'full (build + smoke)'}`)
  console.log(`[verify-kotlin] source: ${SOURCE_FILE}`)
  if (!typecheckOnly) console.log(`[verify-kotlin] test:   ${TEST_FILE}`)
  console.log(`[verify-kotlin] stubs:  ${tempDir}/ (3 files)`)

  // kotlinc args:
  //   - full mode: `-include-runtime` + JAR output + smoke test source.
  //     The Kotlin stdlib gets bundled into the JAR so `java -jar`
  //     can run the smoke `main()`. Slower (~15-30s locally) but
  //     exercises the runtime contract.
  //   - typecheck-only mode: NO `-include-runtime`, output goes to a
  //     `.class` dir (not a JAR), smoke test source SKIPPED. Pure
  //     type-check pass. ~3-5x faster.
  // PyreonClipboard-only stub sources (Android Context + ContextCompat
  // + kotlinx.coroutines). Other services don't need these; passing
  // them unconditionally would just bloat the compile.
  const clipboardStubs =
    SERVICE === 'PyreonClipboard'
      ? [androidContentPath, androidxCoreContentPath, kotlinxCoroutinesPath]
      : []
  // PyreonToast-only stub source: kotlinx.coroutines (auto-dismiss coroutine).
  const toastStubs = SERVICE === 'PyreonToast' ? [kotlinxCoroutinesPath] : []
  // PyreonHaptics-only stub source (the Compose hapticfeedback package).
  const hapticStubs = SERVICE === 'PyreonHaptics' ? [hapticFeedbackPath] : []
  const graphicsStubs = SERVICE === 'PyreonFlowEdgeGeometry' ? [composeGraphicsPath] : []
  const shareStubs = SERVICE === 'PyreonShare' ? [shareIntentPath] : []
  // PyreonImagePicker: the androidx.activity ActivityResult surface + the
  // coroutines stub (CompletableDeferred is its callback→suspend bridge).
  const pickerStubs =
    SERVICE === 'PyreonImagePicker'
      ? [pickerResultPath, pickerContractPath, kotlinxCoroutinesPath]
      : SERVICE === 'PyreonFilePicker'
        ? [pickerResultPath, pickerContractPath, kotlinxCoroutinesPath]
        : []
  // PyreonDatabase (Context stub for nothing yet) + PyreonDatabaseAndroid
  // (the Context factory), which additionally needs its sibling CORE source —
  // it references PyreonDatabase/FileDatabaseBackend, which live there. Same
  // shape as okhttpExtras.
  const databaseStubs =
    SERVICE === 'PyreonDatabase' ||
    SERVICE === 'PyreonDatabaseAndroid' ||
    SERVICE === 'PyreonStorageAndroid' ||
    SERVICE === 'PyreonStorage'
      ? [androidContentDatabasePath]
      : []
  // PyreonSecureStorageAndroid: the Context/SharedPreferences stub + the
  // android.security.keystore stub + the sibling CORE source (it references
  // PyreonSecureStorage/PyreonSecureBackend). javax.crypto / java.security /
  // java.util.Base64 are real JDK surface — no stubs needed.
  const secureAndroidExtras =
    SERVICE === 'PyreonSecureStorageAndroid'
      ? [
          composePlatformPath,
          androidContentDatabasePath,
          androidKeystorePath,
          resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonSecureStorage.kt'),
        ]
      : []
  const databaseCoreExtras =
    SERVICE === 'PyreonDatabaseAndroid'
      ? [resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonDatabase.kt')]
      : []
  // PyreonCrashReporter persists through the backend interface in
  // PyreonStorageBackends.kt and encodes via PyreonJson — both siblings come
  // along (the backend file is Compose-free by design; PyreonJson is the
  // hand-written codec the persistence assertions rely on being REAL).
  const crashReporterExtras =
    SERVICE === 'PyreonCrashReporter'
      ? [
          resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonStorageBackends.kt'),
          resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonJson.kt'),
        ]
      : []
  // PyreonStorageBackend + FileStorageBackend live in PyreonStorageBackends.kt so
  // they compile (and their persistence test RUNS) without Compose. Both the
  // Compose half and the Android factory reference them, so that sibling comes
  // along; the Android factory additionally needs the registry in
  // PyreonStorage.kt, its Compose stubs, and a Context.
  const storageFilePath = resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonStorageBackends.kt')
  const storageAndroidPath = resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonStorageAndroid.kt')
  const storageComposePath = resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonStorage.kt')
  const storageExtras =
    SERVICE === 'PyreonStorage'
      ? [composePlatformPath, storageFilePath, storageAndroidPath]
      : SERVICE === 'PyreonStorageAndroid'
        ? [composePlatformPath, storageFilePath, storageComposePath]
        : []
  // PyreonGeolocationAndroid: android.location + Looper/Bundle + a
  // location-shaped Context + Manifest/PackageManager stubs, the Compose
  // platform LocalContext, and the CORE sibling (the composable returns
  // PyreonGeolocation and calls installDefaultGeolocationSource).
  const locationPath = join(tempDir, 'AndroidLocation.kt')
  const locationSupportPath = join(tempDir, 'AndroidLocationSupport.kt')
  const locationContextPath = join(tempDir, 'AndroidLocationContext.kt')
  const locationManifestPath = join(tempDir, 'AndroidLocationManifest.kt')
  const locationPmPath = join(tempDir, 'AndroidLocationPm.kt')
  if (SERVICE === 'PyreonGeolocationAndroid') {
    writeFileSync(locationPath, ANDROID_LOCATION_STUBS, 'utf8')
    writeFileSync(locationSupportPath, ANDROID_LOCATION_SUPPORT_STUBS, 'utf8')
    writeFileSync(locationContextPath, ANDROID_LOCATION_CONTEXT_STUBS, 'utf8')
    writeFileSync(locationManifestPath, ANDROID_LOCATION_MANIFEST_STUBS, 'utf8')
    writeFileSync(locationPmPath, ANDROID_LOCATION_PM_STUBS, 'utf8')
    writeFileSync(composePlatformPath, ANDROIDX_COMPOSE_PLATFORM_STUBS, 'utf8')
  }
  const netPath = join(tempDir, 'AndroidNet.kt')
  const netContextPath = join(tempDir, 'AndroidNetContext.kt')
  if (SERVICE === 'PyreonNetworkStatusAndroid') {
    // Connectivity's OWN android.os mirror (postDelayed/removeCallbacks for
    // the reconciliation loop) — no longer the websocket's `post`-only one.
    writeFileSync(join(tempDir, 'AndroidOsHandler.kt'), ANDROID_OS_CONNECTIVITY_HANDLER_STUBS, 'utf8')
    writeFileSync(netPath, ANDROID_CONNECTIVITY_STUBS, 'utf8')
    writeFileSync(netContextPath, ANDROID_NET_CONTEXT_STUBS, 'utf8')
    writeFileSync(composePlatformPath, ANDROIDX_COMPOSE_PLATFORM_STUBS, 'utf8')
  }
  const networkAndroidExtras =
    SERVICE === 'PyreonNetworkStatusAndroid'
      ? [
          join(tempDir, 'AndroidOsHandler.kt'),
          netPath,
          netContextPath,
          composePlatformPath,
          resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonNetworkStatus.kt'),
        ]
      : []

  // PyreonPushNotificationsAndroid: its own android.content (BroadcastReceiver),
  // androidx.core (ContextCompat.registerReceiver) + android.os (Bundle) mirrors, the Compose platform LocalContext, and the CORE sibling
  // (the composable returns PyreonPushNotifications and drives its
  // notificationReceived transition).
  const pushContentPath = join(tempDir, 'AndroidPushContent.kt')
  const pushOsPath = join(tempDir, 'AndroidPushOs.kt')
  const pushCorePath = join(tempDir, 'AndroidxPushCore.kt')
  const pushLogPath = join(tempDir, 'AndroidPushLog.kt')
  if (SERVICE === 'PyreonPushNotificationsAndroid') {
    writeFileSync(pushContentPath, ANDROID_PUSH_CONTENT_STUBS, 'utf8')
    writeFileSync(pushOsPath, ANDROID_PUSH_OS_STUBS, 'utf8')
    writeFileSync(pushCorePath, ANDROIDX_PUSH_CORE_STUBS, 'utf8')
    writeFileSync(pushLogPath, ANDROID_LOG_STUBS, 'utf8')
    writeFileSync(composePlatformPath, ANDROIDX_COMPOSE_PLATFORM_STUBS, 'utf8')
  }
  const pushAndroidExtras =
    SERVICE === 'PyreonPushNotificationsAndroid'
      ? [
          pushContentPath,
          pushOsPath,
          pushCorePath,
          pushLogPath,
          composePlatformPath,
          resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonPushNotifications.kt'),
        ]
      : []

  // PyreonVideoPlayerAndroid: the androidx.media3 mirrors (common/exoplayer/ui)
  // + the compose-ui Modifier companion + the AndroidView interop composable +
  // a bare Context + the Compose platform LocalContext.
  const media3CommonPath = join(tempDir, 'Media3Common.kt')
  const media3ExoPath = join(tempDir, 'Media3Exo.kt')
  const media3UiPath = join(tempDir, 'Media3Ui.kt')
  const composeUiVideoPath = join(tempDir, 'ComposeUiVideo.kt')
  const composeInteropPath = join(tempDir, 'ComposeInterop.kt')
  const videoContextPath = join(tempDir, 'VideoContext.kt')
  if (SERVICE === 'PyreonVideoPlayerAndroid') {
    writeFileSync(media3CommonPath, ANDROIDX_MEDIA3_COMMON_STUBS, 'utf8')
    writeFileSync(media3ExoPath, ANDROIDX_MEDIA3_EXOPLAYER_STUBS, 'utf8')
    writeFileSync(media3UiPath, ANDROIDX_MEDIA3_UI_STUBS, 'utf8')
    writeFileSync(composeUiVideoPath, ANDROIDX_COMPOSE_UI_VIDEO_STUBS, 'utf8')
    writeFileSync(composeInteropPath, ANDROIDX_COMPOSE_VIEWINTEROP_STUBS, 'utf8')
    writeFileSync(videoContextPath, ANDROID_VIDEO_CONTEXT_STUBS, 'utf8')
    writeFileSync(composePlatformPath, ANDROIDX_COMPOSE_PLATFORM_STUBS, 'utf8')
  }
  // PyreonAudioPlayerAndroid: the compose-ui Modifier + the unit Dp + the
  // foundation layout host. Far smaller than the video group's because the
  // audio host draws nothing — it exists so a caller's modifier (test tag,
  // a11y props) has a real node to attach to, the same reason the Swift twin
  // uses a zero-size Color.clear rather than EmptyView.
  const composeUiAudioPath = join(tempDir, 'ComposeUiAudio.kt')
  const composeUnitAudioPath = join(tempDir, 'ComposeUnitAudio.kt')
  const composeLayoutAudioPath = join(tempDir, 'ComposeLayoutAudio.kt')
  if (SERVICE === 'PyreonAudioPlayerAndroid') {
    writeFileSync(composeUiAudioPath, ANDROIDX_COMPOSE_UI_AUDIO_STUBS, 'utf8')
    writeFileSync(composeUnitAudioPath, ANDROIDX_COMPOSE_UNIT_AUDIO_STUBS, 'utf8')
    writeFileSync(composeLayoutAudioPath, ANDROIDX_COMPOSE_FOUNDATION_LAYOUT_AUDIO_STUBS, 'utf8')
  }
  const audioAndroidExtras =
    SERVICE === 'PyreonAudioPlayerAndroid'
      ? [composeUiAudioPath, composeUnitAudioPath, composeLayoutAudioPath]
      : []

  // PyreonAudioEngineMedia3: the SAME androidx.media3 mirrors the video engine
  // uses, plus a bare Context. Shared with that group rather than duplicated
  // because both files consume the identical surface — the per-service
  // discipline is about not letting one service's needs WIDEN another's, and
  // these two have the same needs.
  if (SERVICE === 'PyreonAudioEngineMedia3') {
    writeFileSync(media3CommonPath, ANDROIDX_MEDIA3_COMMON_STUBS, 'utf8')
    writeFileSync(media3ExoPath, ANDROIDX_MEDIA3_EXOPLAYER_STUBS, 'utf8')
    writeFileSync(videoContextPath, ANDROID_VIDEO_CONTEXT_STUBS, 'utf8')
  }
  const audioEngineExtras =
    SERVICE === 'PyreonAudioEngineMedia3'
      ? [media3CommonPath, media3ExoPath, videoContextPath]
      : []

  const videoAndroidExtras =
    SERVICE === 'PyreonVideoPlayerAndroid'
      ? [
          media3CommonPath,
          media3ExoPath,
          media3UiPath,
          composeUiVideoPath,
          composeInteropPath,
          videoContextPath,
          composePlatformPath,
        ]
      : []

  // PyreonAppStateAndroid: the androidx.lifecycle mirror + a bare Context +
  // the Compose platform LocalContext + the CORE sibling (the composable
  // returns PyreonAppState and drives update()).
  const lifecyclePath = join(tempDir, 'AndroidxLifecycle.kt')
  const appStateContextPath = join(tempDir, 'AppStateContext.kt')
  if (SERVICE === 'PyreonAppStateAndroid') {
    writeFileSync(lifecyclePath, ANDROIDX_LIFECYCLE_STUBS, 'utf8')
    writeFileSync(appStateContextPath, ANDROID_APPSTATE_CONTEXT_STUBS, 'utf8')
    writeFileSync(composePlatformPath, ANDROIDX_COMPOSE_PLATFORM_STUBS, 'utf8')
  }
  const crashReporterAndroidExtras =
    SERVICE === 'PyreonCrashReporterAndroid'
      ? [
          androidContentDatabasePath,
          androidCrashPmPath,
          composePlatformPath,
          resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonCrashReporter.kt'),
          resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonStorageBackends.kt'),
          resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonJson.kt'),
        ]
      : []

  const appStateAndroidExtras =
    SERVICE === 'PyreonAppStateAndroid'
      ? [
          lifecyclePath,
          appStateContextPath,
          composePlatformPath,
          resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonAppState.kt'),
        ]
      : []

  // PyreonReducedMotionAndroid: Context + ContentResolver / ContentObserver / Settings.Global mirrors, the connectivity
  // Handler/Looper mirror, the linking Uri mirror, the Compose platform LocalContext, and the CORE sibling (the
  // composable returns PyreonReducedMotion and drives update()).
  const reducedMotionContentPath = join(tempDir, 'ReducedMotionContent.kt')
  const reducedMotionDatabasePath = join(tempDir, 'ReducedMotionDatabase.kt')
  const reducedMotionProviderPath = join(tempDir, 'ReducedMotionProvider.kt')
  const reducedMotionHandlerPath = join(tempDir, 'ReducedMotionHandler.kt')
  const reducedMotionUriPath = join(tempDir, 'ReducedMotionUri.kt')
  if (SERVICE === 'PyreonReducedMotionAndroid') {
    writeFileSync(reducedMotionContentPath, ANDROID_REDUCED_MOTION_CONTENT_STUBS, 'utf8')
    writeFileSync(reducedMotionDatabasePath, ANDROID_REDUCED_MOTION_DATABASE_STUBS, 'utf8')
    writeFileSync(reducedMotionProviderPath, ANDROID_REDUCED_MOTION_PROVIDER_STUBS, 'utf8')
    writeFileSync(reducedMotionHandlerPath, ANDROID_OS_CONNECTIVITY_HANDLER_STUBS, 'utf8')
    writeFileSync(reducedMotionUriPath, ANDROID_NET_STUBS, 'utf8')
    writeFileSync(composePlatformPath, ANDROIDX_COMPOSE_PLATFORM_STUBS, 'utf8')
  }
  const reducedMotionAndroidExtras =
    SERVICE === 'PyreonReducedMotionAndroid'
      ? [
          reducedMotionContentPath,
          reducedMotionDatabasePath,
          reducedMotionProviderPath,
          reducedMotionHandlerPath,
          reducedMotionUriPath,
          composePlatformPath,
          resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonReducedMotion.kt'),
        ]
      : []

  const geolocationAndroidExtras =
    SERVICE === 'PyreonGeolocationAndroid'
      ? [
          locationPath,
          locationSupportPath,
          locationContextPath,
          locationManifestPath,
          locationPmPath,
          composePlatformPath,
          resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonGeolocation.kt'),
        ]
      : []
  const linkingStubs = SERVICE === 'PyreonLinking' ? [linkingContentPath, linkingNetPath, linkingLogPath] : []
  // The rate-limit scheduler hops the debounced body to the main looper, so its
  // compile needs the Handler mirror written above.
  const rateLimitStubs =
    SERVICE === 'PyreonRateLimit' || SERVICE === 'PyreonStreamAndroid'
      ? [join(tempDir, 'AndroidOsHandler.kt')]
      : []
  const notifStubs = SERVICE === 'PyreonNotifications' ? [notifAppPath, notifContentPath, notifOsPath, notifRPath, notifCorePath] : []
  // The OkHttp transport is an EXTENSION over the core container — its
  // compile needs the sibling PyreonWebSocket.kt source + the okhttp3 stubs.
  const okhttpExtras =
    SERVICE === 'PyreonWebSocketOkHttp'
      ? [
          okhttpPath,
          join(tempDir, 'AndroidOsHandler.kt'),
          resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonWebSocket.kt'),
        ]
      : []
  // Same shape as okhttpExtras: the executor is an EXTENSION over the core
  // PyreonHttp container, so its compile needs that sibling source too.
  const okhttpHttpExtras =
    SERVICE === 'PyreonHttpOkHttp'
      ? [
          okhttpHttpPath,
          join(tempDir, 'OkioSink.kt'),
          resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonHttp.kt'),
        ]
      : SERVICE === 'PyreonUploadAndroid'
        ? [
            join(tempDir, 'UploadAndroidContent.kt'),
            join(tempDir, 'UploadAndroidDatabase.kt'),
            join(tempDir, 'UploadAndroidNet.kt'),
            join(tempDir, 'UploadAndroidProvider.kt'),
            resolve(PACKAGE_ROOT, 'src/main/kotlin/com/pyreon/runtime/PyreonHttp.kt'),
          ]
        : []

  const kotlincArgs = typecheckOnly
    ? [
        '-d', tempDir,
        composeRuntimePath,
        composeSnapshotPath,
        kotlinxSerializationPath,
        kotlinxSerializationJsonPath,
        ...clipboardStubs,
        ...toastStubs,
        ...hapticStubs,
        ...graphicsStubs,
        ...shareStubs,
        ...pickerStubs,
        ...databaseStubs,
        ...databaseCoreExtras,
    ...crashReporterExtras,
        ...storageExtras,
        ...secureAndroidExtras,
        ...linkingStubs,
        ...rateLimitStubs,
        ...webViewDocStartStubs,
        ...notifStubs,
        ...okhttpExtras,
        ...okhttpHttpExtras,
        ...dateFieldStubs,
        ...selectStubs,
        ...icuStubs,
        ...geolocationAndroidExtras,
        ...networkAndroidExtras,
        ...pushAndroidExtras,
        ...videoAndroidExtras,
        ...audioAndroidExtras,
        ...audioEngineExtras,
        ...appStateAndroidExtras,
        ...reducedMotionAndroidExtras,
        ...crashReporterAndroidExtras,
        ...localeListStubs,
        ...SOURCE_FILES,
      ]
    : [
        '-include-runtime',
        '-d', jarPath,
        composeRuntimePath,
        composeSnapshotPath,
        kotlinxSerializationPath,
        kotlinxSerializationJsonPath,
        ...clipboardStubs,
        ...toastStubs,
        ...hapticStubs,
        ...graphicsStubs,
        ...shareStubs,
        ...pickerStubs,
        ...databaseStubs,
        ...databaseCoreExtras,
    ...crashReporterExtras,
        ...storageExtras,
        ...secureAndroidExtras,
        ...linkingStubs,
        ...rateLimitStubs,
        ...webViewDocStartStubs,
        ...notifStubs,
        ...okhttpExtras,
        ...okhttpHttpExtras,
        ...dateFieldStubs,
        ...selectStubs,
        ...icuStubs,
        ...geolocationAndroidExtras,
        ...networkAndroidExtras,
        ...pushAndroidExtras,
        ...videoAndroidExtras,
        ...audioAndroidExtras,
        ...audioEngineExtras,
        ...appStateAndroidExtras,
        ...reducedMotionAndroidExtras,
        ...crashReporterAndroidExtras,
        ...localeListStubs,
        ...SOURCE_FILES,
        TEST_FILE,
      ]

  // `--files` GROUP mode: the caller listed the COMPLETE runtime set, so drop
  // every monolith companion sibling the per-service `*Extras` arrays pulled in
  // from `PACKAGE_ROOT/src/main` (those files may have moved out to a co-located
  // package, so their monolith path dangles). Stubs (in tempDir) + the compose/
  // serialization stub paths + SOURCE_FILES (co-located) + TEST_FILE (co-located)
  // are all kept — only the hardcoded monolith runtime siblings are removed.
  const monolithRuntimePrefix = resolve(PACKAGE_ROOT, 'src', 'main')
  const explicitFiles = new Set(SOURCE_FILES)
  const finalKotlincArgs = FILES_OVERRIDE
    ? kotlincArgs.filter((a) => !a.startsWith(monolithRuntimePrefix) || explicitFiles.has(a))
    : kotlincArgs

  const result = spawnSync(kotlinc, finalKotlincArgs, { encoding: 'utf8' })

  const stderr = result.stderr ?? ''
  const errorLines = stderr
    .split('\n')
    .filter((line) => /^.*\.kt:\d+:\d+:\s*error:/.test(line))

  if (errorLines.length > 0) {
    console.error('[verify-kotlin] FAILED — kotlinc reported errors:')
    for (const line of errorLines) console.error(`  ${line}`)
    process.exit(1)
  }

  if (result.status !== 0) {
    console.error('[verify-kotlin] FAILED — kotlinc exited non-zero')
    console.error(stderr)
    process.exit(1)
  }

  // PyreonHttpOkHttp compiles in apps on OkHttp 4.12 AND 5.x (see the stubs):
  // compile it against both shapes, and fail on any warning in the source on
  // either, so neither "does not compile on 4" nor "warns on 5" can come back.
  if (SERVICE === 'PyreonHttpOkHttp') {
    const outcomes: Array<[string, string]> = [['5', stderr]]
    writeFileSync(okhttpHttpPath, okhttpHttpStubs('4'), 'utf8')
    const r4 = spawnSync(kotlinc, finalKotlincArgs, { encoding: 'utf8' })
    if (r4.status !== 0) {
      console.error('[verify-kotlin] FAILED — PyreonHttpOkHttp.kt does not compile against the OkHttp 4.x shape:')
      console.error(r4.stderr ?? '')
      process.exit(1)
    }
    outcomes.push(['4', r4.stderr ?? ''])
    for (const [major, out] of outcomes) {
      const warnings = out.split('\n').filter((l) => /PyreonHttpOkHttp\.kt:\d+:\d+:\s*warning:/.test(l))
      if (warnings.length > 0) {
        console.error(`[verify-kotlin] FAILED — PyreonHttpOkHttp.kt warns against the OkHttp ${major}.x shape (it compiles in every app):`)
        for (const line of warnings) console.error(`  ${line}`)
        process.exit(1)
      }
    }
    console.log('[verify-kotlin] ✓ PyreonHttpOkHttp.kt compiles warning-free against OkHttp 4.x and 5.x shapes')
  }

  console.log(
    typecheckOnly
      ? `[verify-kotlin] ✓ ${SERVICE}.kt typechecks against stubs`
      : `[verify-kotlin] ✓ ${SERVICE}.kt + test smoke typecheck against stubs`,
  )

  // Typecheck-only mode stops here — no JAR was built, no smoke to run.
  if (typecheckOnly) process.exit(0)

  // Full mode: run the smoke main() — proves the InMemoryBackend
  // round-trips and the PyreonStorageRegistry default is wired
  // correctly. Catches bugs that pass type-check but break runtime
  // contract (e.g. the registry shipping null, or InMemoryBackend's
  // map being immutable).
  // macOS ships a /usr/bin/java stub that exits with an install prompt
  // when no JRE is present — `command -v java` returns the path but
  // execution fails. Verify with a real `java -version` probe.
  // Never a bare `java` (see `resolveJava`): kotlinc can run on a JDK that PATH does not name.
  const javaPath = resolveJava()

  if (javaPath === null) {
    // Loud and distinct from ✓: a typecheck-only pass is NOT a behaviour pass. The
    // @pyreon/flow port shipped a selectAll/deleteSelected divergence past this
    // line because the smoke never ran locally (java off PATH) and the log read ✓.
    //
    // The marker is a STABLE TOKEN, not just prose, because callers need to
    // know: `check-native-cosource` spawns this script, discards its stdout on
    // success, and used to report "(compiled + ran test)" from the mere
    // EXISTENCE of a test file — so this warning was invisible and the gate
    // claimed a behaviour pass that never happened.
    console.log(`${SMOKE_SKIPPED_MARKER} — no working JDK (tried PYREON_JAVA, JAVACMD, JAVA_HOME, PATH, Homebrew openjdk / java_home and the JVM kotlinc runs on) — typecheck only. Install one (\`brew install openjdk\`) or set JAVA_HOME to RUN the behaviour test.`)
    // Same contract the swiftc/kotlinc absence already has: a CI runner that
    // cannot run the behaviour test is a broken runner, not a passing gate.
    if (process.env.PYREON_REQUIRE_NATIVE_VALIDATE === '1') {
      console.error(
        '[verify-kotlin] FAILED — PYREON_REQUIRE_NATIVE_VALIDATE=1 and the smoke could not run (no JDK).',
      )
      process.exit(1)
    }
  } else {
    const smokeResult = spawnSync(
      javaPath,
      ['-jar', jarPath, `com.pyreon.runtime.${SERVICE}TestKt`],
      { encoding: 'utf8' },
    )
    if (smokeResult.status !== 0) {
      console.error('[verify-kotlin] FAILED — smoke main() exited non-zero')
      console.error(smokeResult.stderr ?? '')
      console.error(smokeResult.stdout ?? '')
      process.exit(1)
    }
    console.log(`[verify-kotlin] ✓ smoke: ${(smokeResult.stdout ?? '').trim()}`)
  }
} finally {
  try {
    rmSync(tempDir, { recursive: true, force: true })
  } catch {
    // best-effort cleanup
  }
}
