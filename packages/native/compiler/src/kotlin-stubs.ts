// Minimal Compose API stubs for the Kotlin validation harness.
//
// `kotlinc` has no `-parse-only` flag — it performs semantic analysis
// (type resolution, override checks, etc.) by default. To validate
// emitted Compose code without depending on the real Jetpack Compose
// libraries (which would require Gradle + Android SDK + a non-trivial
// JVM bootstrap), we compile against this tiny stub file that mocks
// the Compose API surface the seven starter fixtures touch.
//
// The stubs are NOT a runtime replacement — they exist solely so
// kotlinc accepts the emitted source as well-typed. Real apps compile
// against the actual Compose dependencies.
//
// Symbols covered (from the fixtures' grep + TodoMVC emit): `@Composable`,
// `Text`, `Button`, `LazyColumn`, `Column`, `Row`, `Box`,
// `mutableStateOf`, `derivedStateOf`, `remember`, `rememberSaveable`,
// `items`, `Saver`, `TextField`, `Checkbox`, `KeyboardOptions`,
// `KeyboardActions`, `ImeAction`, `@Serializable`, `Json` (kotlinx-
// serialization), `forEach` (List).
//
// The `by`-delegate protocol on `MutableState` and `State` is included
// so `var x by remember { mutableStateOf(...) }` works at the
// typechecker level.
//
// K4 extension: added stubs needed to validate the TodoMVC emit
// end-to-end (was previously just the 7 starter fixtures' surface).
// New stubs cover the Compose-Material widget set TodoMVC uses
// (`TextField`, `Checkbox`), the saveable-state machinery
// (`rememberSaveable`, `Saver`), the keyboard-options DSL
// (`KeyboardOptions`/`KeyboardActions`/`ImeAction`), and the
// kotlinx-serialization surface (`@Serializable`, `Json` singleton).
//
// ## Stub-shape design notes
//
// Why `getValue` / `setValue` are TOP-LEVEL EXTENSION functions, not
// members: real Jetpack Compose ships them as `inline` extensions on
// `State<T>` / `MutableState<T>` (consumers `import androidx.compose.runtime.{getValue, setValue}`).
// The same shape is load-bearing here for type-inference reasons:
// when `remember<T>(...)` is generic and the call site is
// `var x by remember { mutableStateOf(0) }`, kotlinc's delegate
// resolution for `by` needs the delegate operators reachable WITHOUT
// first resolving T. Member-function operators on `MutableState<T>`
// cause a circular inference (T's resolution depends on the delegate
// site, which depends on T). Extension-function operators on
// `State<T>` sidestep that — they bind via the receiver SUBTYPE walk,
// which kotlinc can perform before T is concrete. Mirrors the
// structural shape of `androidx.compose.runtime`.
//
// Why `MutableState` extends `State`: also mirrors Compose. `getValue`
// is defined on `State<T>` so it covers BOTH read-only `val by`
// derivations AND mutable `var by` delegations (because
// `MutableState<T>` inherits from `State<T>`). `setValue` only makes
// sense on `MutableState<T>` and is defined only there.

export const KOTLIN_COMPOSE_STUBS =
  `// Auto-generated Compose stubs for Pyreon native-compiler validation.
// DO NOT EDIT — sourced from @pyreon/native-compiler/src/kotlin-stubs.ts.

// kotlinx-coroutines delay, emitted by the useInterval / useTimeout
// lowering. Declared here rather than under its real package because this
// stub file is a single default-package unit; the real build resolves it via
// a conditional import (see native/cli's conditionalKotlinImports).
//
// The suspend modifier is retained because the real delay suspends and the
// emitted call sites sit inside a LaunchedEffect body — a non-suspend stub
// would let a non-suspend call site through.
suspend fun delay(timeMillis: Long) {}

@Target(
  AnnotationTarget.FUNCTION,
  AnnotationTarget.TYPE,
  AnnotationTarget.TYPE_PARAMETER,
  AnnotationTarget.PROPERTY_GETTER,
)
@Retention(AnnotationRetention.SOURCE)
annotation class Composable

abstract class State<out T> {
  abstract val value: T
}

class MutableState<T>(initial: T) : State<T>() {
  override var value: T = initial
}

inline operator fun <T> State<T>.getValue(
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

fun <T> mutableStateOf(initial: T): MutableState<T> = MutableState(initial)

fun <T> derivedStateOf(block: () -> T): State<T> = MutableState(block())

@Composable
fun <T> remember(calculation: () -> T): T = calculation()

// The keyed overloads (androidx.compose.runtime): a computed over props is remembered per key set.
@Composable
fun <T> remember(key1: Any?, calculation: () -> T): T = calculation()

@Composable
fun <T> remember(key1: Any?, key2: Any?, calculation: () -> T): T = calculation()

@Composable
fun <T> remember(key1: Any?, key2: Any?, key3: Any?, calculation: () -> T): T = calculation()

@Composable
fun <T> remember(vararg keys: Any?, calculation: () -> T): T = calculation()

// LaunchedEffect — used by PyreonSuspenseWrapper (PR-3.2). Stub
// just invokes the block synchronously; runtime semantics are
// irrelevant for stub-compilation.
@Composable
@Suppress("UNUSED_PARAMETER")
fun LaunchedEffect(key1: Any?, block: suspend () -> Unit) {}
// The two-key overload (Compose has it): a useQuery harness keyed on its cache key AND enabled.
fun LaunchedEffect(key1: Any?, key2: Any?, block: suspend () -> Unit) {}

class DisposableEffectResult
class DisposableEffectScope {
  fun onDispose(effect: () -> Unit): DisposableEffectResult = DisposableEffectResult()
}
@Composable
@Suppress("UNUSED_PARAMETER")
fun DisposableEffect(key1: Any?, effect: DisposableEffectScope.() -> DisposableEffectResult) {}
@Composable
@Suppress("UNUSED_PARAMETER")
fun DisposableEffect(key1: Any?, key2: Any?, effect: DisposableEffectScope.() -> DisposableEffectResult) {}
@Composable
@Suppress("UNUSED_PARAMETER")
fun DisposableEffect(key1: Any?, key2: Any?, key3: Any?, effect: DisposableEffectScope.() -> DisposableEffectResult) {}
@Composable
@Suppress("UNUSED_PARAMETER")
fun DisposableEffect(vararg keys: Any?, effect: DisposableEffectScope.() -> DisposableEffectResult) {}

// isSystemInDarkTheme — Compose's dark-mode read (androidx.compose.foundation),
// emitted by useColorScheme(). The real device build imports it via the CLI's
// conditionalKotlinImports; this stub mirrors that surface so the validate-kotlin
// gate resolves it (previously missing → any useColorScheme emit failed kotlinc).
@Composable
fun isSystemInDarkTheme(): Boolean = false
// LocalConfiguration — Compose's screen configuration (androidx.compose.ui.platform),
// emitted by useSizeClass() as LocalConfiguration.current.screenWidthDp. The real
// device build imports it via the CLI's conditionalKotlinImports; this stub mirrors
// the surface so the validate-kotlin gate resolves it (previously missing → any
// useSizeClass emit failed kotlinc).
// android.content.res.Configuration: a copy constructor, a MUTABLE uiMode
// and the night-mode bits — <ColorModeProvider mode> provides a copy with the
// night bit set (the device build imports it via conditionalKotlinImports).
class Configuration() {
  constructor(other: Configuration) : this()
  val screenWidthDp: Int = 0
  var uiMode: Int = 0
  companion object {
    const val UI_MODE_NIGHT_MASK: Int = 0x30
    const val UI_MODE_NIGHT_NO: Int = 0x10
    const val UI_MODE_NIGHT_YES: Int = 0x20
  }
}
// A PROVIDABLE composition local, as in real Compose, so "LocalConfiguration
// provides ..." resolves exactly where the real SDK accepts it.
val LocalConfiguration: ProvidableCompositionLocal<Configuration> = compositionLocalOf { Configuration() }
// Context + LocalContext (android.content / androidx.compose.ui.platform).
// EVERY Context-injecting service emits "val xCtx = LocalContext.current" --
// clipboard, share, linking, notifications, the two pickers, and any
// user-defined useNativeModule -- yet neither symbol was stubbed, so the
// validate-kotlin gate could not compile ANY of those emits (the same
// coverage hole LocalConfiguration and isSystemInDarkTheme each had). The
// real device build resolves them via the CLI's conditionalKotlinImports.
//
// Context is ABSTRACT in the real android.content, so the stub is too -- a
// convenient open class would let an emit construct a bare Context() that
// the real SDK rejects (a superset stub is itself a masking source). The
// composition local hands out an internal concrete instance instead.
abstract class Context
// androidx.compose.runtime.RememberObserver - Compose calls these on a remembered
// object as it enters/leaves composition; the hook state classes use it to
// release their engine.
interface RememberObserver {
  fun onRemembered()
  fun onForgotten()
  fun onAbandoned()
}
private object StubContext : Context()
object LocalContext {
  val current: Context
    @Composable get() = StubContext
}

// Text — style/color args added for Heading emit (P2.2). Defaults keep
// the bare Text(text = "...") call sites (from Text emit) valid.
enum class TextOverflow { Clip, Ellipsis, Visible }
@Composable
@Suppress("UNUSED_PARAMETER")
fun Text(text: String, style: TextStyle = TextStyle(), color: Color? = null, fontSize: TextUnit = TextUnit(0f), fontWeight: FontWeight? = null, fontStyle: FontStyle? = null, textAlign: TextAlign? = null, fontFamily: FontFamily? = null, letterSpacing: TextUnit = TextUnit(0f), maxLines: Int = Int.MAX_VALUE, overflow: TextOverflow = TextOverflow.Clip, modifier: Modifier = Modifier) {}

// Compose runtime \`key\` (androidx.compose.runtime): identity for an eager <For> row.
@Composable
fun key(vararg keys: Any?, block: @Composable () -> Unit) {}

@Composable
fun Button(
  onClick: () -> Unit,
  modifier: Modifier = Modifier,
  enabled: Boolean = true,
  interactionSource: MutableInteractionSource = MutableInteractionSource(),
  colors: ButtonColorsStub = ButtonColorsStub(),
  content: @Composable () -> Unit,
) {
  content()
}

class LazyListScope {
  fun <T> items(items: List<T>, key: (T) -> Any, itemContent: @Composable (T) -> Unit) {
    items.forEach { itemContent(it) }
  }
}

@Composable
fun LazyColumn(content: LazyListScope.() -> Unit) {
  LazyListScope().content()
}

// ColumnScope / RowScope — \`Modifier.weight\` is an extension on THESE scopes in
// real Compose, not a member of Modifier, so it only compiles as a DIRECT child
// of a Column / Row content lambda. The stub declares it the same way: a
// Modifier-member weight accepted a weighted call ANYWHERE and masked the exact
// "weight outside its scope" error the device build reports.
// \`@LayoutScopeMarker\` is a DslMarker in real Compose: inside a nested scope
// lambda (a Box inside a Column) the OUTER ColumnScope stops being an implicit
// receiver, so \`weight\` does not resolve there either. Without the marker the
// stub would accept a grandchild's weight that the device build rejects.
@DslMarker
annotation class LayoutScopeMarker

@LayoutScopeMarker
interface BoxScope
private object StubBoxScope : BoxScope

@LayoutScopeMarker
interface ColumnScope {
  @Suppress("UNUSED_PARAMETER")
  fun Modifier.weight(weight: Float, fill: Boolean = true): Modifier = this
}
@LayoutScopeMarker
interface RowScope {
  @Suppress("UNUSED_PARAMETER")
  fun Modifier.weight(weight: Float, fill: Boolean = true): Modifier = this
}
private object StubColumnScope : ColumnScope
private object StubRowScope : RowScope

@Composable
fun Column(
  modifier: Modifier = Modifier,
  verticalArrangement: Arrangement.Vertical = Arrangement.Top,
  horizontalAlignment: Alignment.Horizontal = Alignment.Start,
  content: @Composable ColumnScope.() -> Unit = {},
) {
  StubColumnScope.content()
}

// --- K4: layout containers used by TodoMVC after the K3 SwiftUI→Compose mapping ---
//
// Phase-B canonical primitives extend these stubs with the named-arg
// surface the Phase-B emit produces: modifier, verticalArrangement,
// horizontalArrangement, horizontalAlignment, verticalAlignment, contentAlignment.
//
// Re-declared here (not via @JvmOverloads or extension functions) because
// kotlinc-stub validation needs the exact signature kotlinc would see in
// real Compose. The existing single-param Composable stays at the top of
// the resolution chain for legacy single-arg call sites; the multi-arg
// overload covers Phase-B emit.

@Composable
fun Row(
  modifier: Modifier = Modifier,
  horizontalArrangement: Arrangement.Horizontal = Arrangement.Start,
  verticalAlignment: Alignment.Vertical = Alignment.Top,
  content: @Composable RowScope.() -> Unit = {},
) {
  StubRowScope.content()
}

@Composable
fun Box(
  modifier: Modifier = Modifier,
  contentAlignment: Alignment = Alignment.TopStart,
  content: @Composable BoxScope.() -> Unit = {},
) {
  StubBoxScope.content()
}

// BoxWithConstraints — the container-sized host the chart-host emit uses
// (@pyreon/charts native-plugin hosts.ts): maxWidth is the Dp the draw list is laid out for.
class BoxWithConstraintsScope {
  val maxWidth: Dp = Dp(0f)
  val maxHeight: Dp = Dp(0f)
}

@Composable
@Suppress("UNUSED_PARAMETER")
fun BoxWithConstraints(
  modifier: Modifier = Modifier,
  content: @Composable BoxWithConstraintsScope.() -> Unit,
) {
  BoxWithConstraintsScope().content()
}

// LocalDensity — the chart-host tap emit divides a px tap position by the
// display density (the draw list is laid out in dp).
class Density(val density: Float = 1f)
object LocalDensity { val current: Density = Density() }

// --- K4: Saveable state machinery (rememberSaveable + Saver) ---
//
// Real Compose ships rememberSaveable as a Composable that persists
// state through configuration changes (rotation, etc.) via the
// SavedStateRegistry. The stub here mimics the API surface — saver
// argument optional, init lambda required — without any real
// persistence behavior. Type-checker only.

class Saver<Original, Saveable : Any>(
  val save: (Original) -> Saveable?,
  val restore: (Saveable) -> Original?,
)

// rememberSaveable's type-parameter T is the SAVED (inner) type. The
// init lambda returns MutableState<T>, and rememberSaveable returns
// MutableState<T> — so the same getValue/setValue extensions on State<T>
// drive the "by" delegation as for the plain remember(mutableStateOf)
// pattern. Mirrors the real androidx.compose.runtime.saveable signature.

@Composable
fun <T : Any> rememberSaveable(
  saver: Saver<T, out Any>? = null,
  init: () -> MutableState<T>,
): MutableState<T> = init()

// --- K4: TextField + keyboard DSL (Compose Material variant) ---
//
// Compose Material's TextField has many overloads. The stub captures
// the four args TodoMVC's emit uses (value, onValueChange, placeholder
// slot, keyboardOptions, keyboardActions). All non-required args have
// defaults so missing-arg call sites are still well-typed.

// Both params default, mirroring the real signature — a stub that REQUIRED
// either would reject the emit's one-argument calls, which is the
// narrower-than-the-runtime failure that manufactures a phantom bug.
class KeyboardOptions(
  val keyboardType: KeyboardType = KeyboardType.Text,
  val imeAction: ImeAction = ImeAction.Default,
)
// The real KeyboardType members, not a convenient superset: a stub wider than
// the runtime is itself a masking source.
object KeyboardType {
  val Text = KeyboardType
  val Ascii = KeyboardType
  val Number = KeyboardType
  val Phone = KeyboardType
  val Uri = KeyboardType
  val Email = KeyboardType
  val Password = KeyboardType
  val NumberPassword = KeyboardType
  val Decimal = KeyboardType
}

class KeyboardActions(val onDone: (() -> Unit)? = null)

class ImeAction private constructor(val id: Int) {
  companion object {
    val Default = ImeAction(0)
    val Done = ImeAction(1)
    val Go = ImeAction(2)
    val Search = ImeAction(3)
    val Send = ImeAction(4)
    val Next = ImeAction(5)
    val Previous = ImeAction(6)
  }
}

@Composable
fun TextField(
  value: String,
  onValueChange: (String) -> Unit,
  modifier: Modifier = Modifier,
  enabled: Boolean = true,
  placeholder: (@Composable () -> Unit)? = null,
  visualTransformation: VisualTransformation = VisualTransformation.None,
  keyboardOptions: KeyboardOptions = KeyboardOptions(),
  keyboardActions: KeyboardActions = KeyboardActions(),
  // The real Material defaults: singleLine=false is WHY the emit states it.
  singleLine: Boolean = false,
  maxLines: Int = if (singleLine) 1 else Int.MAX_VALUE,
  minLines: Int = 1,
) {
  // Type-check-only stub. Real Compose Material renders an outlined
  // text input bound to the value/onValueChange pair. Canonical-
  // primitive emit threads modifier/enabled/visualTransformation
  // through from <Field disabled? kind="password"?>.
}

// --- K4: Checkbox (Compose Material) ---

@Composable
fun Checkbox(
  checked: Boolean,
  onCheckedChange: ((Boolean) -> Unit)? = null,
) {
  // Type-check-only stub.
}

// --- Phase E2: Switch (Compose Material binary toggle) ---
//
// Canonical Toggle emits to Switch(checked, onCheckedChange) on
// Compose. Switch is the Material-spec name for the binary toggle
// widget (NOT Toggle — Compose has no Toggle composable; that name
// is SwiftUI-only). Same surface as Checkbox plus the enabled arg
// for the canonical disabled prop. Type-check-only stub.

@Composable
fun Switch(
  checked: Boolean,
  onCheckedChange: ((Boolean) -> Unit)? = null,
  enabled: Boolean = true,
  modifier: Modifier = Modifier,
) {
  // Type-check-only stub. The modifier param mirrors the real Material
  // Switch — its absence made the stub a SUBSET that manufactured a
  // failure on the (valid) data-testid -> Modifier.testTag emit.
}

// --- K4: kotlinx-serialization stubs (@Serializable + Json singleton) ---
//
// Real kotlinx-serialization uses a compiler plugin to generate
// per-class serializers at build time. The stub here just declares
// the annotation + a Json singleton whose generic encode/decode
// functions are reachable to kotlinc. No real (de)serialization;
// stub callers receive a default-constructed value on decode.

// The real annotation's \`with\` parameter: a \`Date\` property names its ISO-string serializer
// (\`@Serializable(with = PyreonDateSerializer::class)\`, date-json.ts).
@Target(AnnotationTarget.CLASS, AnnotationTarget.PROPERTY, AnnotationTarget.TYPE)
@Retention(AnnotationRetention.RUNTIME)
annotation class Serializable(val with: kotlin.reflect.KClass<out KSerializer<*>> = KSerializer::class)

// An enum entry whose name is not its union value carries its wire name (emitKotlinEnum), and so does a
// @Serializable property whose Kotlin name was rewritten (the empty key, an unquotable one; emitKotlinStruct). The
// real annotation's targets exactly: a stub that accepts more would pass code the real one rejects.
@Target(AnnotationTarget.PROPERTY, AnnotationTarget.CLASS)
@Retention(AnnotationRetention.BINARY)
annotation class SerialName(val value: String)

// kotlinx's opt-in marker for its experimental API, which \`@JsonNames\` is.
@RequiresOptIn(level = RequiresOptIn.Level.WARNING)
@Retention(AnnotationRetention.BINARY)
annotation class ExperimentalSerializationApi

// An enum entry whose 0.55 entry name differs from its wire name still reads the old name (emitKotlinEnum). Same
// target as the real \`kotlinx.serialization.json.JsonNames\`.
@ExperimentalSerializationApi
@Target(AnnotationTarget.PROPERTY)
annotation class JsonNames(vararg val names: String)

// kotlinx's serializer interface, as far as an annotation names it.
interface KSerializer<T>

// runtime-kotlin's PyreonDateJson.kt: a \`Date\` property crosses JSON as the web's ISO string.
object PyreonDateSerializer : KSerializer<Double>
object PyreonDateListSerializer : KSerializer<List<Double>>

object Json {
  inline fun <reified T> encodeToString(value: T): String = value.toString()
  // Stub returns a default-constructed value via unchecked cast; the
  // real implementation roundtrips through the @Serializable plugin.
  // For TYPE-CHECK validation only — never invoke at runtime.
  @Suppress("UNCHECKED_CAST")
  inline fun <reified T> decodeFromString(value: String): T = (null as Any?) as T
}

// --- Phase B: stubs for the canonical-primitive emit surface ---
//
// The Phase B emit produces Compose code that references Modifier,
// Arrangement, Alignment, Color, RoundedCornerShape,
// PasswordVisualTransformation, and the Dp unit. Real apps import
// these from androidx.compose.{ui,foundation,material3}.x — the
// stubs below mock just enough of the public surface for kotlinc to
// accept the emit as well-typed.
//
// Mirrors the K4 pattern (kotlinx-serialization stubs in default
// package; emit uses bare names; real apps add their own imports).

// Dp value class + .dp extensions on numeric types. Compose uses
// these as the canonical layout-distance unit. @JvmInline required
// by Kotlin to compile value classes targeting the JVM.
@JvmInline
value class Dp(val value: Float)
val Int.dp: Dp get() = Dp(this.toFloat())
val Float.dp: Dp get() = Dp(this)
val Double.dp: Dp get() = Dp(this.toFloat())

// TextUnit + .sp — the font-size unit, emitted by Text typography
// (fontSize = 24.sp). Mirrors androidx.compose.ui.unit.TextUnit.
@JvmInline
value class TextUnit(val value: Float)
val Int.sp: TextUnit get() = TextUnit(this.toFloat())
val Double.sp: TextUnit get() = TextUnit(this.toFloat())

// FontWeight / FontStyle / TextAlign — Text typography args
// (androidx.compose.ui.text.font / androidx.compose.ui.text.style).
// Stubbed as the members the typography emit produces.
class FontWeight {
  companion object {
    val Normal = FontWeight()
    val Medium = FontWeight()
    val SemiBold = FontWeight()
    val Bold = FontWeight()
  }
}
class FontStyle {
  companion object {
    val Normal = FontStyle()
    val Italic = FontStyle()
  }
}
class TextAlign {
  companion object {
    val Start = TextAlign()
    val Center = TextAlign()
    val End = TextAlign()
  }
}

// Role — androidx.compose.ui.semantics.Role. Real Compose models it as a
// JvmInline value class with companion vals; the stub uses a class + companion
// of the SAME members so role = Role.Button type-checks. Mirrors the real
// Compose 1.7 surface (Button/Checkbox/Switch/RadioButton/Tab/Image/DropdownList)
// — NOT a superset (the stub-masking trap).
class Role {
  companion object {
    val Button = Role()
    val Checkbox = Role()
    val Switch = Role()
    val RadioButton = Role()
    val Tab = Role()
    val Image = Role()
    val DropdownList = Role()
  }
}

// SemanticsPropertyReceiver — the lambda receiver for Modifier.semantics {}.
// Real Compose exposes contentDescription as a var extension property on this
// receiver (androidx.compose.ui.semantics); the stub models it as a member
// var so semantics { contentDescription = ... } type-checks with the same
// call shape. Mirrors the real surface, not a superset. role (var extension
// property) + heading() (extension fn) back the accessibilityRole vocabulary.
class SemanticsPropertyReceiver {
  var contentDescription: String = ""
  var stateDescription: String = ""
  var role: Role = Role.Button
  fun heading() {}
}

// PointerInputScope — receiver of Modifier.pointerInput's block. The
// detector's lambda arity/types mirror the REAL
// detectHorizontalDragGestures (onDragStart takes an Offset; the drag
// callback takes (PointerInputChange, Float)) so an emit passing the
// wrong shape fails the kotlinc gate instead of being masked.
class Offset(val x: Float = 0f, val y: Float = 0f)
class PointerId(val value: Long)
class PointerInputChange {
  val id: PointerId = PointerId(0)
  val position: Offset = Offset()
  fun consume() {}
}
// androidx.compose.ui.input.pointer.positionChange — the per-event delta.
fun PointerInputChange.positionChange(): Offset = Offset()
// AwaitPointerEventScope — the receiver inside awaitEachGesture. Only the
// members the chart-host drag emit uses: awaitFirstDown (real default
// requireUnconsumed = true) and drag(pointerId) { change -> } (real return
// type Boolean, true when the pointer lifted rather than being cancelled).
class AwaitPointerEventScope {
  @Suppress("UNUSED_PARAMETER", "RedundantSuspendModifier")
  suspend fun awaitFirstDown(requireUnconsumed: Boolean = true): PointerInputChange = PointerInputChange()
  @Suppress("UNUSED_PARAMETER", "RedundantSuspendModifier")
  suspend fun drag(pointerId: PointerId, onDrag: (PointerInputChange) -> Unit): Boolean = true
}
class PointerInputScope {
  // The real PointerInputScope is a Density: dp -> px inside the block (the
  // swipe threshold is 40.dp.toPx()).
  fun Dp.toPx(): Float = value
  // awaitEachGesture — one block per gesture, receiver AwaitPointerEventScope.
  @Suppress("UNUSED_PARAMETER", "RedundantSuspendModifier")
  suspend fun awaitEachGesture(block: suspend AwaitPointerEventScope.() -> Unit) {}
  // The chart-host tap emit (@pyreon/charts native-plugin hosts.ts): a tap position in px.
  @Suppress("UNUSED_PARAMETER", "RedundantSuspendModifier")
  suspend fun detectTapGestures(onTap: ((Offset) -> Unit)? = null) {}
  suspend fun detectTransformGestures(onGesture: (Offset, Offset, Float, Float) -> Unit) {}
  // <PlotChart navigator> (@pyreon/charts native-plugin hosts.ts): the strip's drag overlay. The real
  // signature — onDrag takes (PointerInputChange, Offset) — so a wrong shape fails here.
  @Suppress("UNUSED_PARAMETER", "RedundantSuspendModifier")
  suspend fun detectDragGestures(
    onDragStart: (Offset) -> Unit = {},
    onDragEnd: () -> Unit = {},
    onDragCancel: () -> Unit = {},
    onDrag: (PointerInputChange, Offset) -> Unit,
  ) {}
  @Suppress("UNUSED_PARAMETER", "RedundantSuspendModifier")
  suspend fun detectHorizontalDragGestures(
    onDragStart: (Offset) -> Unit = {},
    onDragEnd: () -> Unit = {},
    onDragCancel: () -> Unit = {},
    onHorizontalDrag: (PointerInputChange, Float) -> Unit,
  ) {}
  // <Press onSwipeUp/onSwipeDown>: the vertical twin, same real signature.
  @Suppress("UNUSED_PARAMETER", "RedundantSuspendModifier")
  suspend fun detectVerticalDragGestures(
    onDragStart: (Offset) -> Unit = {},
    onDragEnd: () -> Unit = {},
    onDragCancel: () -> Unit = {},
    onVerticalDrag: (PointerInputChange, Float) -> Unit,
  ) {}
}

// Modifier — Compose's chainable layout/decorator API. Real Modifier
// is a marker interface with extension functions; the stub uses a
// concrete object so chains compose cleanly (e.g.
// Modifier.padding(8.dp).background(...)).
//
// The @Suppress("UNUSED_PARAMETER") sprinkled below keeps kotlinc
// from warning about unused stub params — they're load-bearing for
// the public type-check surface, not for the (no-op) runtime.

// Keyboard-shortcut surface for useHotkey. Narrow on purpose: only the members
// the emit produces. A Key constant the emit can ask for but Compose does not
// define must FAIL here rather than resolve against an invented stub.
class FocusRequester {
  fun requestFocus() {}
}

enum class KeyEventType { KeyDown, KeyUp, Unknown }

class Key private constructor(val id: Int) {
  companion object {
    val A = Key(1); val B = Key(2); val C = Key(3); val D = Key(4); val E = Key(5)
    val F = Key(6); val G = Key(7); val H = Key(8); val I = Key(9); val J = Key(10)
    val K = Key(11); val L = Key(12); val M = Key(13); val N = Key(14); val O = Key(15)
    val P = Key(16); val Q = Key(17); val R = Key(18); val S = Key(19); val T = Key(20)
    val U = Key(21); val V = Key(22); val W = Key(23); val X = Key(24); val Y = Key(25)
    val Z = Key(26)
    val Zero = Key(30); val One = Key(31); val Two = Key(32); val Three = Key(33)
    val Four = Key(34); val Five = Key(35); val Six = Key(36); val Seven = Key(37)
    val Eight = Key(38); val Nine = Key(39)
    val Escape = Key(40); val Enter = Key(41); val Delete = Key(42); val Tab = Key(43)
    val Spacebar = Key(44)
    val DirectionUp = Key(45); val DirectionDown = Key(46)
    val DirectionLeft = Key(47); val DirectionRight = Key(48)
    // Every constant here was verified to resolve against the REAL
    // androidx.compose 1.7.5 artifact; Key.Space and a bogus name were checked
    // in the same loop and both failed, so the stub is narrow enough to reject
    // a wrong mapping rather than absorb it.
    val MoveHome = Key(49); val MoveEnd = Key(50)
    val PageUp = Key(51); val PageDown = Key(52)
  }
}

class KeyEvent(
  val key: Key,
  val type: KeyEventType,
  val isCtrlPressed: Boolean = false,
  val isShiftPressed: Boolean = false,
  val isAltPressed: Boolean = false,
  val isMetaPressed: Boolean = false,
)

object Modifier {
  @Suppress("UNUSED_PARAMETER")
  fun align(alignment: Alignment): Modifier = this
  @Suppress("UNUSED_PARAMETER")
  fun padding(all: Dp): Modifier = this
  @Suppress("UNUSED_PARAMETER")
  fun padding(horizontal: Dp = 0.dp, vertical: Dp = 0.dp): Modifier = this
  @Suppress("UNUSED_PARAMETER")
  fun padding(start: Dp = 0.dp, top: Dp = 0.dp, end: Dp = 0.dp, bottom: Dp = 0.dp): Modifier = this
  @Suppress("UNUSED_PARAMETER")
  fun background(color: Color): Modifier = this
  @Suppress("UNUSED_PARAMETER")
  fun clip(shape: Shape): Modifier = this
  // border — inline-style borderWidth/borderColor lowering. Real:
  // androidx.compose.foundation.border(BorderStroke, Shape).
  @Suppress("UNUSED_PARAMETER")
  fun border(border: BorderStroke, shape: Shape): Modifier = this
  // The REAL androidx.compose.foundation.clickable signature. The stub used to
  // take only \`onClick\`, which REJECTED the correct \`<Press disabled>\` emit
  // (\`clickable(enabled = …, onClick = …)\`) — a stub narrower than the real
  // surface manufactures a failure, so that shape was never compile-verified.
  @Suppress("UNUSED_PARAMETER")
  fun clickable(enabled: Boolean = true, onClickLabel: String? = null, role: Role? = null, onClick: () -> Unit): Modifier = this
  // The interaction-source overload — what a pressable with a pressed style
  // lowers to (PyreonPressState hands it the source). Real Compose (1.7+):
  // clickable(interactionSource: MutableInteractionSource?, indication:
  // Indication?, enabled = true, onClickLabel, role, onClick). The two
  // trailing optional params this emit never passes are left out.
  @Suppress("UNUSED_PARAMETER")
  fun clickable(interactionSource: MutableInteractionSource?, indication: Indication?, enabled: Boolean = true, onClick: () -> Unit): Modifier = this
  @Suppress("UNUSED_PARAMETER")
  fun combinedClickable(interactionSource: MutableInteractionSource?, indication: Indication?, enabled: Boolean = true, onLongClick: (() -> Unit)? = null, onClick: () -> Unit): Modifier = this
  // useHotkey — Compose delivers key events only to a FOCUSED node, so the
  // lowering needs all three of these together. Real Compose spells them
  // Modifier.focusRequester(FocusRequester) / .focusable() /
  // .onPreviewKeyEvent((KeyEvent) -> Boolean).
  @Suppress("UNUSED_PARAMETER")
  fun focusRequester(focusRequester: FocusRequester): Modifier = this
  fun focusable(): Modifier = this
  @Suppress("UNUSED_PARAMETER")
  fun onPreviewKeyEvent(onPreviewKeyEvent: (KeyEvent) -> Boolean): Modifier = this
  // E3.1 — testTag for data-testid passthrough. Real Compose ships
  // it from androidx.compose.ui.platform; same call shape.
  @Suppress("UNUSED_PARAMETER")
  fun testTag(tag: String): Modifier = this
  // P5 a11y — semantics { contentDescription = ... } for the
  // accessibilityLabel vocabulary. Real Compose ships semantics from
  // androidx.compose.ui.semantics with a leading mergeDescendants: Boolean =
  // false param + a SemanticsPropertyReceiver.() -> Unit block; the emit uses
  // the trailing-lambda form so the default applies. Mirrors the real
  // signature EXACTLY (not a superset) so the validate gate can't mask a
  // real-gradle failure (the stub-masking trap).
  @Suppress("UNUSED_PARAMETER")
  fun semantics(
    mergeDescendants: Boolean = false,
    properties: SemanticsPropertyReceiver.() -> Unit,
  ): Modifier = this
  // P5 a11y — clearAndSetSemantics { } for the accessibilityHidden vocabulary.
  // Real Compose ships it from androidx.compose.ui.semantics with a single
  // SemanticsPropertyReceiver.() -> Unit block (no mergeDescendants param).
  // Mirrors the real signature EXACTLY (not a superset).
  @Suppress("UNUSED_PARAMETER")
  fun clearAndSetSemantics(properties: SemanticsPropertyReceiver.() -> Unit): Modifier = this
  // PR-3.4 — alpha for KeepAlive visibility-preservation. Real
  // Compose ships it from androidx.compose.ui.draw; same call shape.
  @Suppress("UNUSED_PARAMETER")
  fun alpha(alpha: Float): Modifier = this
  // --- Phase P2.2: <Scroll> + <Spacer> modifiers. Real Compose ships
  // verticalScroll/horizontalScroll from androidx.compose.foundation and
  // weight as a Row/Column-scope extension; the stub exposes them as
  // Modifier members (scope not enforced — type-check surface only).
  @Suppress("UNUSED_PARAMETER")
  fun verticalScroll(state: ScrollState): Modifier = this
  @Suppress("UNUSED_PARAMETER")
  fun horizontalScroll(state: ScrollState): Modifier = this
  // --- M2.8: <TransitionGroup> animated keyed list. Real Compose ships
  // animateContentSize() as a Modifier extension from
  // androidx.compose.animation (the CLI emits the matching conditional
  // import; this stub mirrors the real surface so the kotlinc validate gate
  // resolves it without the import, like verticalScroll above).
  fun animateContentSize(): Modifier = this
  // combinedClickable — what <Press onLongPress> lowers to. Device-proven
  // (M2.3) yet un-type-checked: same class as AnimatedVisibility, found the
  // same way, by validating a whole app rather than a single-hook fixture.
  fun combinedClickable(onClick: () -> Unit, onLongClick: (() -> Unit)? = null): Modifier = this
  // pointerInput — what <Press onSwipeLeft/onSwipeRight> lowers to. The
  // block is a suspend lambda with a PointerInputScope receiver so the
  // emitted detectHorizontalDragGestures call resolves inside it, exactly
  // like the real androidx.compose.ui.input.pointer surface.
  @Suppress("UNUSED_PARAMETER")
  fun pointerInput(key: Any?, block: suspend PointerInputScope.() -> Unit): Modifier = this
  fun pointerInput(key1: Any?, key2: Any?, block: suspend PointerInputScope.() -> Unit): Modifier = this
  fun pointerInput(vararg keys: Any?, block: suspend PointerInputScope.() -> Unit): Modifier = this
  // coolgrid Col fractional span maps to fillMaxWidth(size/12f). Real Compose
  // ships it from androidx.compose.foundation.layout.
  @Suppress("UNUSED_PARAMETER")
  fun fillMaxWidth(fraction: Float = 1f): Modifier = this
  fun fillMaxSize(fraction: Float = 1f): Modifier = this
  fun offset(x: Dp = 0.dp, y: Dp = 0.dp): Modifier = this
  // The transform props: androidx.compose.ui.draw.scale(Float) / rotate(Float).
  @Suppress("UNUSED_PARAMETER")
  fun scale(scale: Float): Modifier = this
  @Suppress("UNUSED_PARAMETER")
  fun rotate(degrees: Float): Modifier = this
  // --- Phase P2.2 content: <Icon>/<Image> sizing. Real Compose ships
  // size/width/height from androidx.compose.foundation.layout.
  @Suppress("UNUSED_PARAMETER")
  fun size(size: Dp): Modifier = this
  @Suppress("UNUSED_PARAMETER")
  fun width(width: Dp): Modifier = this
  @Suppress("UNUSED_PARAMETER")
  fun widthIn(min: Dp = 0.dp, max: Dp = 0.dp): Modifier = this
  @Suppress("UNUSED_PARAMETER")
  fun heightIn(min: Dp = 0.dp, max: Dp = 0.dp): Modifier = this
  @Suppress("UNUSED_PARAMETER")
  fun aspectRatio(ratio: Float): Modifier = this
  @Suppress("UNUSED_PARAMETER")
  fun height(height: Dp): Modifier = this
}

// ScrollState + rememberScrollState — <Scroll> emit's scroll position
// holder. Real Compose: androidx.compose.foundation.ScrollState /
// rememberScrollState(). Type-check-only stub.
class ScrollState
@Composable
fun rememberScrollState(): ScrollState = ScrollState()

// Spacer — <Spacer> emit's flexible-gap composable. Real Compose ships
// it from androidx.compose.foundation.layout.
@Composable
@Suppress("UNUSED_PARAMETER")
fun Spacer(modifier: Modifier = Modifier) {}

// --- Phase P2.2 content: <Heading> / <Icon> / <Image> ---

// TextStyle + MaterialTheme.typography — <Heading> emit's per-level
// typography role. Real Compose: androidx.compose.ui.text.TextStyle +
// androidx.compose.material.MaterialTheme.typography (Material 2 scale —
// the emit's base is androidx.compose.material.*, NOT material3). This
// stub lists EXACTLY the Material 2 Typography members so it can't mask a
// regression to a Material 3 name (headlineLarge, ...) that doesn't exist
// on M2 — that exact stub-masking bug shipped once, caught only by a real
// gradle assembleDebug of a Heading app.
// (No backticks in this comment — it lives inside a template literal.)
class TextStyle
@Composable
@Suppress("UNUSED_PARAMETER")
fun OutlinedButton(onClick: () -> Unit, enabled: Boolean = true, modifier: Modifier = Modifier, colors: ButtonColorsStub = ButtonColorsStub(), content: @Composable () -> Unit) {}
@Composable
@Suppress("UNUSED_PARAMETER")
fun TextButton(onClick: () -> Unit, enabled: Boolean = true, modifier: Modifier = Modifier, colors: ButtonColorsStub = ButtonColorsStub(), content: @Composable () -> Unit) {}
class ButtonColorsStub
object ButtonDefaults {
  fun buttonColors(backgroundColor: Color = Color(0), contentColor: Color = Color(0)): ButtonColorsStub = ButtonColorsStub()
}

object MaterialTheme {
  object colors {
    val primary: Color = Color(0)
    val secondary: Color = Color(0)
    val background: Color = Color(0)
    val surface: Color = Color(0)
    val error: Color = Color(0)
  }
  object typography {
    val h1: TextStyle = TextStyle()
    val h2: TextStyle = TextStyle()
    val h3: TextStyle = TextStyle()
    val h4: TextStyle = TextStyle()
    val h5: TextStyle = TextStyle()
    val h6: TextStyle = TextStyle()
    val subtitle1: TextStyle = TextStyle()
    val subtitle2: TextStyle = TextStyle()
    val body1: TextStyle = TextStyle()
    val body2: TextStyle = TextStyle()
    val button: TextStyle = TextStyle()
    val caption: TextStyle = TextStyle()
    val overline: TextStyle = TextStyle()
  }
}

// ImageVector + Icons.Filled — the <Icon> emit references material
// glyphs at COMPILE TIME (Icons.Filled.<Glyph>; PR-1.3 replaced the
// phantom pyreonIcon runtime lookup that existed only as a stub). The
// stub object lists the glyphs the FIXTURES use plus the Warning
// placeholder — extend it when a fixture adopts a new canonical name
// (kotlinc names the missing val precisely when you forget).
class ImageVector
object Icons {
  object Filled {
    val Star: ImageVector = ImageVector()
    val Warning: ImageVector = ImageVector()
    val Check: ImageVector = ImageVector()
    val Add: ImageVector = ImageVector()
    val Home: ImageVector = ImageVector()
    val Email: ImageVector = ImageVector()
    val Person: ImageVector = ImageVector()
    val Search: ImageVector = ImageVector()
    val Settings: ImageVector = ImageVector()
    val List: ImageVector = ImageVector()
    val Info: ImageVector = ImageVector()
  }
}

// <Tabs> / <Split> — mirror runtime-kotlin's PyreonNavigation.kt signatures exactly.
data class PyreonTabItem<T>(
  val value: T,
  val label: String,
  val icon: ImageVector? = null,
  val testTag: String? = null,
)

@Composable
@Suppress("UNUSED_PARAMETER")
fun <T> PyreonTabs(
  selected: T,
  onSelect: (T) -> Unit,
  items: List<PyreonTabItem<T>>,
  modifier: Modifier = Modifier,
  onReselect: ((T) -> Unit)? = null,
  content: @Composable (T) -> Unit,
) {
  content(selected)
}

@Composable
@Suppress("UNUSED_PARAMETER")
fun PyreonSplit(
  showDetail: Boolean,
  onBack: () -> Unit,
  modifier: Modifier = Modifier,
  sidebar: @Composable () -> Unit,
  detail: @Composable () -> Unit,
) {
  sidebar()
  detail()
}

@Composable
@Suppress("UNUSED_PARAMETER")
fun Icon(
  imageVector: ImageVector,
  contentDescription: String?,
  tint: Color? = null,
  modifier: Modifier = Modifier,
) {}

// AsyncImage — <Image> emit's remote-image composable (Coil). Real:
// coil3.compose.AsyncImage(model, contentDescription, modifier, …).
@Composable
@Suppress("UNUSED_PARAMETER")
// contentScale is what <Image fit> lowers to. It was absent, so every fit value
// failed this gate while the real device build was fine (the CLI adds the
// androidx.compose.ui.layout.ContentScale import conditionally) — a stub
// narrower than the runtime, leaving a shipped prop with no compile coverage
// rather than falsely reddening a correct one.
fun AsyncImage(
  model: Any?,
  contentDescription: String?,
  modifier: Modifier = Modifier,
  contentScale: ContentScaleStub = ContentScale.Fit,
) {}

// Dialog — <Modal> emit's overlay composable (conditionally composed
// behind an if (open) guard). Real Compose: androidx.compose.ui.window.Dialog.
@Composable
@Suppress("UNUSED_PARAMETER")
fun Dialog(onDismissRequest: () -> Unit, content: @Composable () -> Unit) {
  content()
}

// Arrangement — gap / placement on the main axis. The Phase B emit
// uses Arrangement.spacedBy for canonical gap={N} prop, plus
// Top/Start/End/Bottom as the canonical-axis defaults.
object Arrangement {
  interface Horizontal
  interface Vertical
  // HorizontalOrVertical is a sealed type in real Compose; stub
  // returns a value satisfying both interfaces. Made public (not
  // private) so spacedBy()'s return type doesn't leak a
  // private-in-class type.
  object Spaced : Horizontal, Vertical
  @Suppress("UNUSED_PARAMETER")
  fun spacedBy(space: Dp): Spaced = Spaced
  val Top: Vertical = Spaced
  val Bottom: Vertical = Spaced
  val Start: Horizontal = Spaced
  val End: Horizontal = Spaced
}

// Alignment — cross-axis alignment. The Phase B emit uses
// Alignment.{Start,CenterHorizontally,End} for Column horizontalAlignment
// and {Top,CenterVertically,Bottom} for Row verticalAlignment, plus the
// 2D corner instances (TopStart, etc.) for Box contentAlignment.
object Alignment {
  interface Horizontal
  interface Vertical
  private object H : Horizontal
  private object V : Vertical
  val Start: Horizontal = H
  val CenterHorizontally: Horizontal = H
  val End: Horizontal = H
  val Top: Vertical = V
  val CenterVertically: Vertical = V
  val Bottom: Vertical = V
  // 2D alignment instances — Box's contentAlignment.
  val TopStart: Alignment = this
  val TopEnd: Alignment = this
  val BottomStart: Alignment = this
  val Center: Alignment = this
  val BottomEnd: Alignment = this
}

// Color — Compose color value. Real Compose Color accepts a packed
// Long (0xFFRRGGBB shape); the stub matches that constructor signature.
class Color(val value: Long) {
  companion object {
    val Gray: Color = Color(0xFF808080)
  }
}

// Shape — marker interface for clip(). Real Compose has multiple
// shape types (RoundedCornerShape, CircleShape, CutCornerShape, etc.);
// the stub just exposes the interface + the one shape Phase B emits.
interface Shape
@Suppress("UNUSED_PARAMETER")
class RoundedCornerShape(corner: Dp) : Shape

// BorderStroke — width + color for Modifier.border. Real:
// androidx.compose.foundation.BorderStroke.
@Suppress("UNUSED_PARAMETER")
class BorderStroke(width: Dp, color: Color)

// VisualTransformation — the base type for a text visual mask. Mirrors the
// real Compose surface EXACTLY (an interface with a None companion) so the
// stub can't mask a wrong reference: the dynamic-kind Field emit produces
// visualTransformation = if (reveal) VisualTransformation.None else
// PasswordVisualTransformation(). PasswordVisualTransformation implements it;
// None is the no-mask default.
interface VisualTransformation {
  companion object {
    val None: VisualTransformation = object : VisualTransformation {}
  }
}
// PasswordVisualTransformation — Compose Material's visual-mask
// for password-field text. Phase B Field emit uses it for kind="password".
class PasswordVisualTransformation : VisualTransformation

// --- Phase C5.3: nav-compose stubs for NavHost emit ---
//
// Real Compose ships androidx.navigation.compose with NavHost,
// composable(), NavController, rememberNavController(), NavBackStackEntry,
// Bundle args. These stubs are the minimum surface PMTC emits when a
// route table is detected on createRouter({ routes: [...] }):
//
//   val navController = rememberNavController()
//   NavHost(navController, startDestination = "/") {
//     composable("/") { HomePage() }
//     composable("/users/{id}") { entry ->
//       val params = entry.arguments?.let { args ->
//         args.keySet().associateWith { key -> args.getString(key) ?: "" }
//       } ?: emptyMap()
//       UserPage(params = params)
//     }
//   }
//
// The stubs let kotlinc resolve the symbols + types; real apps depend
// on androidx.navigation:navigation-compose for runtime behaviour.

class Bundle {
  fun keySet(): Set<String> = emptySet()
  fun getString(key: String): String? = null
}

class NavBackStackEntry {
  val arguments: Bundle? = Bundle()
}

class NavController
class NavGraphBuilder {
  @Suppress("UNUSED_PARAMETER")
  fun composable(route: String, content: @Composable (NavBackStackEntry) -> Unit) { }
}

@Composable
@Suppress("UNUSED_PARAMETER")
fun NavHost(navController: NavController, startDestination: String, builder: NavGraphBuilder.() -> Unit) {
  // Stub: real NavHost wires the back stack + per-route content
  // composables. Phase C5.3 emit only needs the symbol resolvable.
}

@Composable
fun rememberNavController(): NavController = NavController()

// PMTC's C5.3 emit always passes the 1-arg trailing closure form
// (entry-> for :param routes, _-> for literal routes). Single overload —
// no extension needed; matches real androidx.navigation:navigation-compose.

// PyreonLink — declarative navigation, mirrors the real PyreonLink
// composable in @pyreon/native-router-kotlin (B5.5). The compiler
// emits \`<Link to="/x">child</Link>\` as:
//   PyreonLink("/x") { navigate ->
//     Box(modifier = Modifier.clickable { navigate() }) { ... }
//   }
// The stub mirrors that exact signature so kotlinc accepts the emit
// without requiring the consuming app to set up router-kotlin during
// the validate gate. Real apps depend on the actual PyreonLink from
// @pyreon/native-router-kotlin.
@Composable
@Suppress("UNUSED_PARAMETER")
fun PyreonLink(to: String, content: @Composable (navigate: () -> Unit) -> Unit) {
  // Stub body — real impl reads LocalPyreonRouter and pushes \`to\`
  // on navigate(). For typecheck-only purposes we just invoke the
  // content with a no-op navigate.
  content { }
}

// androidx.compose.foundation.interaction.MutableInteractionSource /
// androidx.compose.foundation.Indication — only what the pressed-style lowering
// names (it never constructs either: the source arrives as a lambda param).
class MutableInteractionSource
interface Indication

// PyreonPressState — mirror of @pyreon/native-runtime-kotlin's PyreonPressState.kt.
@Composable
fun PyreonPressState(content: @Composable (pressed: Boolean, source: MutableInteractionSource) -> Unit) {
  content(false, MutableInteractionSource())
}

// PyreonCanvas + shapes — mirror of @pyreon/native-runtime-kotlin's PyreonCanvas.kt.
sealed class PyreonShapeSpec {
  data class Rect(val x: Double, val y: Double, val width: Double, val height: Double, val radius: Double) : PyreonShapeSpec()
  data class Circle(val cx: Double, val cy: Double, val r: Double) : PyreonShapeSpec()
  data class Line(val x1: Double, val y1: Double, val x2: Double, val y2: Double) : PyreonShapeSpec()
  data class Svg(val d: String) : PyreonShapeSpec()
}
@Composable
@Suppress("UNUSED_PARAMETER")
fun PyreonCanvas(width: Double, height: Double, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
  content()
}
@Composable
@Suppress("UNUSED_PARAMETER")
fun PyreonShape(shape: PyreonShapeSpec, fill: Color? = null, stroke: Color? = null, strokeWidth: Double = 0.0) {}
@Composable
@Suppress("UNUSED_PARAMETER")
fun PyreonCanvasText(x: Double, y: Double, size: Double, color: Color, content: @Composable () -> Unit) {
  content()
}

// PyreonGesture + its payloads — mirror of @pyreon/native-runtime-kotlin's
// PyreonGesture.kt / PyreonGestureCore.kt (the <Gesture> primitive).
data class PyreonPanEvent(val dx: Double, val dy: Double, val x: Double, val y: Double, val phase: String)
data class PyreonPinchEvent(val scale: Double, val centerX: Double, val centerY: Double, val phase: String)
data class PyreonRotateEvent(val degrees: Double, val phase: String)
@Composable
@Suppress("UNUSED_PARAMETER")
fun PyreonGesture(
  onPan: ((PyreonPanEvent) -> Unit)? = null,
  onPinch: ((PyreonPinchEvent) -> Unit)? = null,
  onRotate: ((PyreonRotateEvent) -> Unit)? = null,
  modifier: Modifier = Modifier,
  content: @Composable () -> Unit,
) {
  content()
}

// PyreonWebView — mirror of @pyreon/native-runtime-kotlin's PyreonWebView.kt
// (the Android WebView host for the <WebView> primitive). Stub so the
// kotlinc validate gate resolves the \`PyreonWebView(html = …)\` /
// \`PyreonWebView(src = …)\` / \`PyreonWebView(data = …)\` the WebView emit
// produces.
@Composable
@Suppress("UNUSED_PARAMETER")
fun PyreonWebView(html: String? = null, src: String? = null, data: String? = null, onMessage: ((String) -> Unit)? = null, modifier: Modifier = Modifier, domStorage: Boolean = true, onDownload: ((PyreonWebViewDownload) -> Unit)? = null, saveDownloads: Boolean = true, onLoad: (() -> Unit)? = null, onError: ((PyreonWebViewError) -> Unit)? = null, reloadKey: String? = null, backNavigation: Boolean = false, onDownloadError: ((PyreonWebViewDownloadError) -> Unit)? = null) {}

data class PyreonWebViewDownload(val url: String, val filename: String, val mimeType: String)
data class PyreonWebViewError(val kind: String, val code: Int, val description: String, val url: String)
typealias WebViewError = PyreonWebViewError
data class PyreonWebViewDownloadError(val url: String, val filename: String, val message: String, val reason: String)
typealias WebViewDownloadError = PyreonWebViewDownloadError

// PyreonJson — mirror of @pyreon/native-runtime-kotlin's PyreonJson.kt.
// Stub so the kotlinc validate gate resolves \`PyreonJson.encode(signal)\`
// the <WebView data={…}> live-data-bridge emit produces. (The real impl
// uses kotlinx-serialization; the stub just needs to typecheck.)
object PyreonJson {
    @Suppress("UNUSED_PARAMETER")
    inline fun <reified T> encode(value: T): String = ""
    // JSON.stringify(x) lowers here (web-identical bytes).
    @Suppress("UNUSED_PARAMETER")
    inline fun <reified T> stringify(value: T): String = ""
    // JSON.parse(s) lowers here (throws PyreonJsonParseError on bad input).
    @Suppress("UNUSED_PARAMETER", "UNCHECKED_CAST")
    inline fun <reified T> parse(text: String): T = (null as Any?) as T
    // Every emitted fetch / query / stream body decode lowers here.
    @Suppress("UNUSED_PARAMETER", "UNCHECKED_CAST")
    inline fun <reified T> decode(text: String): T = (null as Any?) as T
}

// PyreonSchema — copied VERBATIM from runtime-kotlin's PyreonSchema.kt
// (schema-stub-parity.test.ts asserts it byte-for-byte). Every emitted schema
// throws / returns these; they live in the runtime so two schema-bearing
// files in one source set cannot both declare them.
sealed class PyreonSchemaError(message: String) : Exception(message) {
    /** The key is absent (or holds \`undefined\`) where the field requires a value. \`nullable\`: the field is \`.nullable()\`, which accepts a \`null\` and still requires the key. */
    data class Missing(val field: String, val expected: String, val nullable: Boolean = false) :
        PyreonSchemaError(
            if (nullable) "Field '$field' is missing (expected $expected or null): .nullable() accepts null but still requires the key; use .nullish() to also accept it absent"
            else "Field '$field' is missing (expected $expected)",
        )
    /** The key holds a value of the wrong type (a \`null\` included, for a field that accepts none). */
    data class WrongType(val field: String, val expected: String) :
        PyreonSchemaError("Field '$field' has the wrong type (expected $expected)")
    data class ConstraintViolation(val field: String, val rule: String) :
        PyreonSchemaError("Field '$field' violated constraint '$rule'")

    companion object {
        /** The failure of reading \`field\` from \`input\`: [Missing] when there is no value at all, else [WrongType]. */
        fun failedRead(input: Map<String, Any?>, field: String, expected: String): PyreonSchemaError =
            if (!input.containsKey(field) || input[field] === PyreonUndefined) Missing(field, expected) else WrongType(field, expected)
    }
}

data class PyreonParseResult<T>(val success: Boolean, val data: T?)

// The libraries' own result shapes — copied VERBATIM from PyreonSchema.kt (schema-stub-parity.test.ts).
/** One \`@pyreon/validate\` issue: the message and the key path (\`["address", "city"]\`). */
data class PyreonValidateIssue(val message: String, val path: List<String>)

/** \`@pyreon/validate\`'s \`{ ok, value } | { ok: false, issues }\`. */
class PyreonValidateResult<T : Any>(val ok: Boolean, private val parsed: T?, val issues: List<PyreonValidateIssue>) {
    val value: T get() = parsed ?: throw IllegalStateException("[Pyreon] read .value of a failed parse — check .ok first")
}

/** One \`@pyreon/validation\` adapter issue: the message and a dot-separated path (\`"address.city"\`). */
data class PyreonValidationIssue(val path: String, val message: String)

/** A \`@pyreon/validation\` adapter's \`parse\` result: \`{ ok, value } | { ok: false, issues }\`. */
class PyreonValidationResult<T : Any>(val ok: Boolean, private val parsed: T?, val issues: List<PyreonValidationIssue>) {
    val value: T get() = parsed ?: throw IllegalStateException("[Pyreon] read .value of a failed parse — check .ok first")
}

fun pyreonIssueField(e: Throwable): String = when (e) {
    is PyreonSchemaError.Missing -> e.field
    is PyreonSchemaError.WrongType -> e.field
    is PyreonSchemaError.ConstraintViolation -> e.field
    else -> ""
}

/** Run a native schema \`parse\` and report it as \`@pyreon/validate\` does: never throwing. */
inline fun <T : Any> pyreonValidateResult(parse: () -> T): PyreonValidateResult<T> =
    try {
        PyreonValidateResult(true, parse(), emptyList())
    } catch (e: PyreonSchemaError) {
        val field = pyreonIssueField(e)
        PyreonValidateResult(false, null, listOf(PyreonValidateIssue(e.message ?: "Schema validation failed", if (field.isEmpty()) emptyList() else field.split(".").toList())))
    }

/** Run a native schema \`parse\` and report it as a \`@pyreon/validation\` adapter's \`parse\` does: never throwing. */
inline fun <T : Any> pyreonValidationResult(parse: () -> T): PyreonValidationResult<T> =
    try {
        PyreonValidationResult(true, parse(), emptyList())
    } catch (e: PyreonSchemaError) {
        PyreonValidationResult(false, null, listOf(PyreonValidationIssue(pyreonIssueField(e), e.message ?: "Schema validation failed")))
    }

// Typed values as schema input.
//
// An emitted schema's \`parse\` reads a \`Map<String, Any?>\` — the shape an
// object LITERAL lowers to. \`Pet.safeParse(pet())\`, where \`pet\` holds a
// @Serializable data class, has to reach the same shape, so the value goes
// through its own serializer to JSON and back out as plain values. The JSON
// round trip applies the class's REAL serialization (names, nested classes,
// nulls) rather than a second hand-rolled reading that could disagree; the
// reader below is dependency-free so it is tested without kotlinx.

// Signatures mirror PyreonSchema.kt (schema-stub-parity.test.ts checks them).
@Suppress("UNUSED_PARAMETER")
inline fun <reified T> pyreonSchemaInput(value: T): Map<String, Any?> = emptyMap()
fun pyreonSchemaInput(value: Map<String, Any?>): Map<String, Any?> = value
@Suppress("UNUSED_PARAMETER")
inline fun <reified T> pyreonSchemaValue(value: T): Any? = null
// Copied VERBATIM from PyreonSchema.kt (schema-stub-parity.test.ts): a typed argument's per-property null rules.
class PyreonSchemaNils(val absent: Set<String> = emptySet(), val nulls: Set<String> = emptySet(), val nested: Map<String, PyreonSchemaNils> = emptyMap(), val each: PyreonSchemaNils? = null, val nilValues: String? = null) {
    /** [value] (a converted typed value) with each null property resolved. */
    fun apply(value: Any?): Any? {
        if (value is List<*>) return value.map { apply(it) }
        if (value !is Map<*, *>) return value
        val out = LinkedHashMap<String, Any?>()
        for ((k, v) in value) {
            if (k !is String) continue
            if (v === PyreonTypedNil && k in absent) continue
            val nil = v == null || v === PyreonTypedNil
            val own = if (nil && nilValues != null) pyreonSchemaNilValue(nilValues) else if (each != null) each.apply(v) else v
            out[k] = if (own === PyreonTypedNil && k in nulls) null else nested[k]?.apply(own) ?: own
        }
        return out
    }
}
@Suppress("UNUSED_PARAMETER")
inline fun <reified T> pyreonSchemaInput(value: T, nils: PyreonSchemaNils): Map<String, Any?> = emptyMap()
@Suppress("UNUSED_PARAMETER")
inline fun <reified T> pyreonSchemaValue(value: T, nils: PyreonSchemaNils): Any? = null
// The safe-parse emit reads a nested object value through it (PyreonSchema.kt). Mirrors the real signature.
@Suppress("UNUSED_PARAMETER")
fun pyreonSchemaObjectOf(value: Any?): Map<String, Any?> = emptyMap()
fun pyreonSchemaNilValue(rule: String): Any? = if (rule == "null") null else PyreonUndefined
fun pyreonSchemaWithUndefined(value: Map<String, Any?>, keys: Set<String>): Map<String, Any?> {
    return value.mapValues { (k, v) -> if (v == null && k in keys) PyreonUndefined else v }
}
fun pyreonSchemaObject(input: Map<String, Any?>?): Map<String, Any?> {
    return input ?: throw PyreonSchemaError.WrongType("", "object")
}
fun pyreonSchemaSettled(value: Any?): Any? {
    if (value is List<*>) return value.map { pyreonSchemaSettled(it) }
    if (value !is Map<*, *>) return value
    val out = LinkedHashMap<Any?, Any?>()
    for ((k, v) in value) if (v !== PyreonTypedNil) out[k] = pyreonSchemaSettled(v)
    return out
}
fun pyreonSchemaSpread(vararg parts: Any?): Map<String, Any?> {
    val out = LinkedHashMap<String, Any?>()
    for (part in parts) if (part is Map<*, *>) for ((k, v) in part) if (k is String) out[k] = v
    return out
}
fun pyreonSchemaUntyped(value: Any?): Any? = value ?: PyreonUndefined
object PyreonTypedNil
object PyreonUndefined
fun pyreonSchemaAbsent(input: Map<String, Any?>, key: String): Boolean = !input.containsKey(key) || input[key] === PyreonUndefined
fun pyreonSchemaHasValue(input: Map<String, Any?>, key: String, acceptsNull: Boolean): Boolean {
    if (!input.containsKey(key)) return false
    val raw = input[key]
    return raw !== PyreonUndefined && !(acceptsNull && raw == null)
}
fun pyreonSchemaIsNull(value: Any?): Boolean = value == null

// useNavigate / useParams / useLoaderData — router hooks that PMTC
// emits when source code uses \`const navigate = useNavigate()\` /
// \`const params = useParams()\` / \`const data = useLoaderData<T>()\`.
//
// Real impls live in @pyreon/native-router-kotlin/Hooks.kt — they
// read LocalPyreonRouter.current (the CompositionLocal) and surface
// the active router's push/params/loaderData. For typecheck-only
// purposes the stubs return defensive defaults (matching the real
// impls' missing-provider fallback shape).
//
// Closes limitation #2 from the Gap 5 tasks-showcase scaffold:
// kotlinc previously rejected the showcase's \`useNavigate()\` call
// with \`unresolved reference\`. With these stubs, any PMTC-emitted
// source using router hooks typecheck-validates without requiring
// the full PyreonRouter Compose dep.
@Composable
fun useNavigate(): (String) -> Unit = { _ -> }

@Composable
fun useParams(): Map<String, String> = emptyMap()

// useRouter() — mirrors router-kotlin's PyreonRouterHandle (push / replace / back / forward).
class PyreonRouterHandle(private val router: PyreonRouter?) {
  fun push(path: String) {}
  fun replace(path: String) {}
  fun back() {}
  fun forward() {}
}

@Composable
fun useRouter(): PyreonRouterHandle = PyreonRouterHandle(null)

// useUrlState lowers to a PyreonUrlState over the active router, so the
// emit needs a router accessor here too. Same defensive-default shape as
// the two above.
class PyreonCompositionLocal<T>(private val value: T) {
  // NULLABLE, like the real CompositionLocal: router-kotlin's own hooks read
  // LocalPyreonRouter.current and then safe-call it. The first version of this
  // stub typed it non-null, which let an emit assuming a non-null router
  // compile here and fail a real gradle build with an actual-type-is-nullable
  // mismatch. A stub is only worth having if it is at least as strict as the
  // runtime.
  val current: T? get() = value
}

// NO useRouter() here, deliberately: router-kotlin does not ship one, and a
// stub that declared it hid a real emit bug until a device build failed. The
// router is reached through the CompositionLocal, exactly as the runtime does.
val LocalPyreonRouter = PyreonCompositionLocal(PyreonRouter())

@Composable
inline fun <reified T : Any> useLoaderData(): T? = null

// Bundled-image surface (asset-pipeline arc): the Image composable +
// painterResource + ContentScale from androidx, and pyreonDrawable
// from @pyreon/native-runtime-kotlin's PyreonAssets.kt (name-keyed
// drawable lookup — keeps the emit free of host-namespace R refs).
class Painter
fun painterResource(id: Int): Painter = Painter()
class ContentScaleStub
object ContentScale {
  val Crop: ContentScaleStub = ContentScaleStub()
  val Fit: ContentScaleStub = ContentScaleStub()
  val FillBounds: ContentScaleStub = ContentScaleStub()
  val None: ContentScaleStub = ContentScaleStub()
}
fun Image(painter: Painter, contentDescription: String, contentScale: ContentScaleStub = ContentScale.Crop, modifier: Modifier = Modifier) {}
@Composable
fun pyreonDrawable(name: String): Int = 0

// Font surface (PR-1.4): FontFamily + Font + the pyreonFont runtime
// helper from PyreonAssets.kt (res/font lookup by name).
class FontFamily(font: Any? = null)
class Font(id: Int)
@Composable
fun pyreonFont(name: String): FontFamily = FontFamily()

// PyreonFetch — mirror of @pyreon/native-runtime-kotlin's PyreonFetch.kt
// (Phase 4.1 state container). Added with the quotes fixture — before
// it, NO useFetch shape was kotlinc-validated (the Swift loop is
// -parse-only, so it never resolves references; kotlinc fully
// typechecks and is the one that catches missing runtime surface).
// The parity-configured JSON reader the fetch emit decodes with. The real one
// in PyreonFetch.kt sets ignoreUnknownKeys = true, matching Swift's
// JSONDecoder — kotlinx's default THROWS on an unknown key.
val PyreonFetchJson: Json = Json

class PyreonFetch<T> {
  val data: MutableState<T?> = mutableStateOf(null)
  val error: MutableState<Throwable?> = mutableStateOf(null)
  val isPending: MutableState<Boolean> = mutableStateOf(false)
  fun begin() {}
  fun resolve(value: T) {}
  fun resolveEmpty() {}
  fun reject(e: Throwable) {}
  fun load(fetcher: () -> T) {}
  suspend fun run(launch: (suspend () -> Unit) -> Unit, fetcher: suspend () -> T) {}
  suspend fun runAllowingEmpty(launch: (suspend () -> Unit) -> Unit, fetcher: suspend () -> T?) {}
  fun refetch() {}
}

// PyreonHttp — what a \`useFetch(url, { method, headers, body })\` decl emits.
// Mirrors the REAL PyreonHttp.kt surface exactly (a superset stub masks):
// \`isOk\` is lower-k here where Swift's is \`isOK\`, \`body\` is a non-null
// String on the response and a NULLABLE String on the request, and the errors
// are nested classes on a sealed class (so \`PyreonHttpError.BadStatus(n)\`
// resolves as a constructor call, not an enum case).
enum class PyreonHttpMethod(val verb: String) {
  GET("GET"), POST("POST"), PUT("PUT"), PATCH("PATCH"), DELETE("DELETE"),
}
data class PyreonHttpRequest(
  val method: PyreonHttpMethod = PyreonHttpMethod.GET,
  val url: String,
  val headers: Map<String, String> = emptyMap(),
  val body: String? = null,
  val upload: PyreonHttpUpload? = null,
  val timeoutMs: Long? = null,
)
sealed class PyreonHttpUpload {
  class File(val file: PyreonUploadFile) : PyreonHttpUpload()
  class Multipart(val body: PyreonMultipartBody) : PyreonHttpUpload()
}
class PyreonUploadFile(val name: String, val type: String, val length: Long?, private val opener: () -> java.io.InputStream)
class PyreonMultipartBody(vararg pairs: Any?)
object PyreonUploadFiles {
  fun from(uri: String, name: String? = null, type: String? = null): PyreonUploadFile = throw UnsupportedOperationException("stub")
}
// PyreonUploadAndroid.kt — the content:// resolver the emit calls with the hoisted LocalContext.
fun PyreonUploadFiles.from(context: Context, uri: String, name: String? = null, type: String? = null): PyreonUploadFile = throw UnsupportedOperationException("stub")
data class PyreonHttpResponse(
  val status: Int,
  val headers: Map<String, String> = emptyMap(),
  val body: String = "",
) {
  val isOk: Boolean get() = status in 200..299
  val isNoContent: Boolean get() = false
}
sealed class PyreonHttpError(message: String) : Exception(message) {
  class InvalidUrl(val url: String) : PyreonHttpError("invalid url: " + url)
  class BadStatus(val status: Int) : PyreonHttpError("HTTP " + status)
  class NoExecutor : PyreonHttpError("no executor")
}
interface PyreonHttpExecutor {
  fun send(request: PyreonHttpRequest): PyreonHttpResponse
}
object PyreonHttpOkHttp : PyreonHttpExecutor {
  override fun send(request: PyreonHttpRequest): PyreonHttpResponse = PyreonHttpResponse(200)
}
object PyreonHttp {
  fun install(executor: PyreonHttpExecutor) {}
  fun send(
    request: PyreonHttpRequest,
    fallback: PyreonHttpExecutor? = null,
    middleware: List<PyreonHttpMiddleware> = emptyList(),
  ): PyreonHttpResponse = PyreonHttpResponse(200)
  fun call(
    request: PyreonHttpRequest,
    fallback: PyreonHttpExecutor? = null,
    middleware: List<PyreonHttpMiddleware> = emptyList(),
  ): PyreonHttpResponse = PyreonHttpResponse(200)
}
// The lowered \`createHttp({ use: [...] })\` middleware. Mirrors the REAL
// PyreonHttp.kt surface: \`maxDelay\` is a Double, every policy field is
// defaulted, and the middleware are nested classes of a sealed class.
data class PyreonRetryPolicy(
  val limit: Int = 2,
  val methods: List<String> = emptyList(),
  val statuses: List<Int> = emptyList(),
  val network: Boolean = true,
  val respectRetryAfter: Boolean = true,
  val maxDelay: Double = 30_000.0,
)
sealed class PyreonHttpMiddleware {
  class Bearer(val baseUrl: String, val crossOrigin: Boolean = false, val token: () -> String?) : PyreonHttpMiddleware()
  class Retry(val policy: PyreonRetryPolicy = PyreonRetryPolicy()) : PyreonHttpMiddleware()
  class Logger(val production: Boolean = false) : PyreonHttpMiddleware()
  class Reject(val error: (PyreonHttpResponse) -> Throwable) : PyreonHttpMiddleware()
  object ThrowHttpErrors : PyreonHttpMiddleware()
}
// The error \`@pyreon/feature\`'s lowered CRUD hooks reject with (\`Reject { it.messageError(…) }\`).
class PyreonHttpMessageError(message: String, val status: Int, val errors: String? = null, val name: String = "Error") : Exception(message)
fun PyreonHttpResponse.messageError(method: String, url: String): PyreonHttpMessageError = PyreonHttpMessageError(method + url, status)
fun PyreonHttpResponse.httpError(method: String, url: String): PyreonHttpMessageError = PyreonHttpMessageError(method + url, status)
fun PyreonHttpResponse.fetchError(url: String): PyreonHttpMessageError = PyreonHttpMessageError(url, status)
// PyreonURL — the runtime path-param encoder a templated endpoint URL calls.
// Mirrors the REAL PyreonURL surface: four overloads (String / Int / Long /
// Double), one per type a \`PathParams\` value can take once the compiler has
// inferred it. Listing FEWER would reject a correct emit; listing more would
// let a wrong one through.
object PyreonURL {
  @JvmStatic fun encodePathParam(value: String): String = value
  @JvmStatic fun encodePathParam(value: Int): String = ""
  @JvmStatic fun encodePathParam(value: Long): String = ""
  @JvmStatic fun encodePathParam(value: Double): String = ""
  @JvmStatic fun query(joiner: String, vararg pairs: Any?): String = ""
  @JvmStatic fun formEncode(text: String): String = text
}
// pyreonNumberString — JS \`String(number)\`, which every Double-typed
// template interpoland lowers through. Mirrors the real signature.
fun pyreonNumberString(value: Number): String = ""
// pyreonTruthy — JS truthiness of a fractional number: 0, NaN and null are falsy (PyreonNumber.kt).
// Mirrors the real signature.
fun pyreonTruthy(value: Double?): Boolean = false
// pyreonNumIndexOf / pyreonNumLastIndexOf / pyreonNumIncludes — a numeric list search by value (PyreonNumber.kt).
@Suppress("UNUSED_PARAMETER") fun pyreonNumIndexOf(xs: List<Number>, v: Number, from: Number = 0L): Long = -1L
@Suppress("UNUSED_PARAMETER") fun pyreonNumLastIndexOf(xs: List<Number>, v: Number, from: Number? = null): Long = -1L
@Suppress("UNUSED_PARAMETER") fun pyreonNumIncludes(xs: List<Number>, v: Number, from: Number = 0L): Boolean = false
// pyreonToFixed — JS \`n.toFixed(d)\` (PyreonNumber.kt). Mirrors the real signature.
fun pyreonToFixed(value: Number, digits: Number): String = ""
// pyreonRound — JS \`Math.round\` (PyreonNumber.kt). Mirrors the real signature.
fun pyreonRound(x: Double): Double = 0.0
// pyreonParseInt / pyreonParseFloat / pyreonToNumber — the ECMAScript text→number algorithms
// (PyreonNumber.kt). Mirrors the real signatures.
fun pyreonParseInt(text: String, radix: Int? = null): Long? = null
fun pyreonParseFloat(text: String): Double = 0.0
fun pyreonToNumber(text: String): Double = 0.0
// pyreonOptionalText — an optional value as the web's text (PyreonNumber.kt). Mirrors the real signature.
fun pyreonOptionalText(value: Any?, absent: String): String = ""
fun pyreonIsAbsent(value: Any?): Boolean = value == null
// Integer and bitwise operators with the web's results (PyreonNumber.kt). Mirror the real signatures.
fun pyreonAdd(a: Long, b: Long): Long = a
fun pyreonSub(a: Long, b: Long): Long = a
fun pyreonMul(a: Long, b: Long): Long = a
fun pyreonNeg(a: Long): Long = a
fun pyreonRem(a: Long, b: Long): Long = a
fun pyreonRem(a: Double, b: Double): Double = a
fun pyreonAdd(a: Int, b: Int): Int = a.toInt()
fun pyreonAdd(a: Int, b: Long): Long = a.toLong()
fun pyreonAdd(a: Long, b: Int): Long = a.toLong()
fun pyreonAdd(a: Double, b: Double): Double = a.toDouble()
fun pyreonAdd(a: Double, b: Long): Double = a.toDouble()
fun pyreonAdd(a: Long, b: Double): Double = a.toDouble()
fun pyreonAdd(a: Double, b: Int): Double = a.toDouble()
fun pyreonAdd(a: Int, b: Double): Double = a.toDouble()
fun pyreonSub(a: Int, b: Int): Int = a.toInt()
fun pyreonSub(a: Int, b: Long): Long = a.toLong()
fun pyreonSub(a: Long, b: Int): Long = a.toLong()
fun pyreonSub(a: Double, b: Double): Double = a.toDouble()
fun pyreonSub(a: Double, b: Long): Double = a.toDouble()
fun pyreonSub(a: Long, b: Double): Double = a.toDouble()
fun pyreonSub(a: Double, b: Int): Double = a.toDouble()
fun pyreonSub(a: Int, b: Double): Double = a.toDouble()
fun pyreonMul(a: Int, b: Int): Int = a.toInt()
fun pyreonMul(a: Int, b: Long): Long = a.toLong()
fun pyreonMul(a: Long, b: Int): Long = a.toLong()
fun pyreonMul(a: Double, b: Double): Double = a.toDouble()
fun pyreonMul(a: Double, b: Long): Double = a.toDouble()
fun pyreonMul(a: Long, b: Double): Double = a.toDouble()
fun pyreonMul(a: Double, b: Int): Double = a.toDouble()
fun pyreonMul(a: Int, b: Double): Double = a.toDouble()
fun pyreonNeg(a: Int): Int = a
fun pyreonNeg(a: Double): Double = a
fun pyreonRem(a: Int, b: Int): Int = a
fun pyreonRem(a: Int, b: Long): Long = b
fun pyreonRem(a: Long, b: Int): Long = a
fun pyreonRem(a: Double, b: Long): Double = a
fun pyreonRem(a: Long, b: Double): Double = b
fun pyreonBitAnd(a: Number, b: Number): Long = 0L
fun pyreonBitOr(a: Number, b: Number): Long = 0L
fun pyreonBitXor(a: Number, b: Number): Long = 0L
fun pyreonBitNot(a: Number): Long = 0L
fun pyreonShl(a: Number, b: Number): Long = 0L
fun pyreonShr(a: Number, b: Number): Long = 0L
fun pyreonUshr(a: Number, b: Number): Long = 0L
fun pyreonMax(xs: Iterable<Number>): Double = 0.0
fun pyreonMin(xs: Iterable<Number>): Double = 0.0
// PyreonDate — JS Date as epoch milliseconds (PyreonDate.kt). Mirrors the real surface.
fun pyreonDateFrom(text: String): Double = 0.0
fun pyreonDateFrom(ms: Number): Double = 0.0
fun pyreonDateGet(ms: Number, field: Number, utc: Boolean): Double = 0.0
fun pyreonDateTimezoneOffset(ms: Number): Double = 0.0
fun pyreonDateISO(ms: Number): String = ""
fun pyreonDateMake(utc: Boolean, vararg parts: Number): Double = 0.0
// PyreonTimers — JS setTimeout / setInterval / clear* (PyreonTimers.kt). Mirrors the real surface.
object PyreonTimers {
  interface Scheduler {
    fun post(delayMs: Long, task: Runnable)
    fun cancel(task: Runnable)
  }
  var scheduler: Scheduler = object : Scheduler {
    override fun post(delayMs: Long, task: Runnable) {}
    override fun cancel(task: Runnable) {}
  }
  fun setTimeout(ms: Number, fn: () -> Unit): Long = 0L
  fun setInterval(ms: Number, fn: () -> Unit): Long = 0L
  fun clear(id: Long?) {}
  val pendingCount: Int get() = 0
}
// Intl.DateTimeFormat / Intl.NumberFormat — the real PyreonIntl.kt surface,
// exactly: every parameter defaulted and named, values taken as Number.
class PyreonDateTimeFormat(
  locale: String? = null,
  dateStyle: String? = null,
  timeStyle: String? = null,
  skeleton: String? = null,
  timeZone: String? = null,
) {
  fun format(epochMs: Number): String = ""
}
class PyreonNumberFormat(
  locale: String? = null,
  style: String = "decimal",
  currency: String? = null,
  currencyDisplay: String = "symbol",
  minimumFractionDigits: Int? = null,
  maximumFractionDigits: Int? = null,
  minimumIntegerDigits: Int? = null,
  useGrouping: Boolean = true,
) {
  fun format(value: Number): String = ""
}
// pyreonRecordKeys / pyreonRecordValues — \`Object.keys\` / \`Object.values\` of a string-keyed Record, in a JS
// object's own-property order (runtime-kotlin's PyreonJson.kt).
fun <V> pyreonRecordKeys(record: Map<String, V>): List<String> = record.keys.toList()
fun <V> pyreonRecordValues(record: Map<String, V>): List<V> = record.values.toList()
// pyreonSlice — JS \`slice\` for a bound whose sign is not known at compile time
// (runtime-kotlin's PyreonSlice.kt).
fun <T> pyreonSlice(a: List<T>, start: Long, end: Long? = null): List<T> = a
fun pyreonSlice(s: String, start: Long, end: Long? = null): String = s
fun <T> pyreonAt(xs: List<T>, i: Double): T? = null
fun pyreonSubstring(s: String, start: Long, end: Long? = null): String = s
fun pyreonSplit(s: String, separator: String, limit: Long? = null): List<String> = listOf(s)
fun pyreonCodePoints(s: String): List<String> = listOf(s)

// kotlinx.coroutines surface the emitted fetch harness drives —
// withContext(Dispatchers.IO) { ... } around the blocking URL read.
object Dispatchers {
  val IO: Any = Any()
}
suspend fun <T> withContext(context: Any, block: () -> T): T = block()

// Promises and the scope of the app's async functions (runtime-kotlin's PyreonPromise.kt), with its exact signatures.
object pyreonAsyncScope {
  fun launch(work: suspend () -> Unit) {}
}
class PyreonPromise<T> internal constructor() {
  constructor(start: (resolve: (T) -> Unit, reject: (Throwable) -> Unit) -> Unit) : this()
  suspend fun await(): T = throw IllegalStateException()
  fun <R> then(done: suspend (T) -> R): PyreonPromise<R> = PyreonPromise()
  fun <R> then(done: suspend (T) -> R, failed: suspend (Throwable) -> R): PyreonPromise<R> = PyreonPromise()
  fun catch(failed: suspend (Throwable) -> T): PyreonPromise<T> = this
  fun caught(failed: suspend (Throwable) -> Unit): PyreonPromise<T?> = PyreonPromise()
  fun finally(done: suspend () -> Unit): PyreonPromise<T> = this
  val done: PyreonPromise<Unit> get() = PyreonPromise()
  companion object {
    fun <T> resolve(value: T): PyreonPromise<T> = PyreonPromise()
    fun <T> reject(error: Throwable): PyreonPromise<T> = PyreonPromise()
    fun starting(start: (resolve: () -> Unit, reject: (Throwable) -> Unit) -> Unit): PyreonPromise<Unit> = PyreonPromise()
    fun <T> all(promises: List<PyreonPromise<T>>): PyreonPromise<List<T>> = PyreonPromise()
    fun <T> race(promises: List<PyreonPromise<T>>): PyreonPromise<T> = PyreonPromise()
  }
}
fun <T> pyreonPromise(work: suspend () -> T): PyreonPromise<T> = PyreonPromise()
@JvmName("pyreonAwaitPromise")
suspend fun <T> pyreonAwait(promise: PyreonPromise<T>): T = promise.await()
@JvmName("pyreonAwaitOptional")
suspend fun <T> pyreonAwait(promise: PyreonPromise<T>?): T? = promise?.await()
suspend fun <T> pyreonAwait(value: T): T = value

// A composable-top \`val scope = rememberCoroutineScope()\`, then \`scope.launch { <suspend body> }\`. Real:
// rememberCoroutineScope() is @Composable returning a kotlinx CoroutineScope, and launch is a kotlinx.coroutines
// extension. Modeled here with launch as a method — the emit \`scope.launch { … }\` type-checks against either shape,
// and the suspend-lambda parameter is the load-bearing constraint (a suspend call inside it resolves).
class CoroutineScope {
  fun launch(block: suspend () -> Unit) {}
}
@Composable
fun rememberCoroutineScope(): CoroutineScope = CoroutineScope()

// PyreonClipboard — useClipboard() lowers to
// PyreonClipboard(LocalContext.current, rememberCoroutineScope()).
// Mirrors the real two-arg constructor and read-only 'copied'; a
// settable stub would let an emit that assigns to it typecheck here
// and fail against the real runtime.
// AnimatedVisibility — what <Transition show> lowers to
// (emit-kotlin.ts:4385). Device-proven on both platforms, yet a <Transition>
// app could not be Kotlin-type-checked because the type was absent: found by
// running the counter app's FULL emit through validateKotlin rather than a
// single-hook fixture.
//
// Note for the stub-coverage ratchet: it scans Pyreon* names, so a missing
// COMPOSE/SwiftUI API like this one is outside what it can see. Whole-app
// validation is what catches that class.
// enter/exit default to the real library's defaults; the configured
// <Transition duration/easing> emit passes explicit fade specs. The spec
// types mirror androidx.compose.animation.core's shapes minimally.
class Easing
val LinearEasing: Easing = Easing()
val FastOutSlowInEasing: Easing = Easing()
val FastOutLinearInEasing: Easing = Easing()
val LinearOutSlowInEasing: Easing = Easing()
// The real tween/spring both return a FiniteAnimationSpec, which is what every
// enter/exit transition takes — so a spring spec has to be accepted wherever a
// tween is (<Transition easing="spring">).
open class FiniteAnimationSpec
class TweenSpec : FiniteAnimationSpec()
class SpringSpec : FiniteAnimationSpec()
fun tween(durationMillis: Int, easing: Easing): TweenSpec = TweenSpec()
@Suppress("UNUSED_PARAMETER")
fun spring(dampingRatio: Float = 1f, stiffness: Float = 1500f): SpringSpec = SpringSpec()
class EnterTransition
class ExitTransition
fun fadeIn(animationSpec: FiniteAnimationSpec): EnterTransition = EnterTransition()
fun fadeOut(animationSpec: FiniteAnimationSpec): ExitTransition = ExitTransition()
// A <Transition name> maps to a real enter/exit pair rather than always
// fading, so the stub mirrors the Compose functions that emit can now
// produce. ` +
  ` composes transitions in Compose, hence the operator stubs.
fun scaleIn(animationSpec: FiniteAnimationSpec): EnterTransition = EnterTransition()
fun scaleOut(animationSpec: FiniteAnimationSpec): ExitTransition = ExitTransition()
fun slideInVertically(animationSpec: FiniteAnimationSpec, initialOffsetY: (Int) -> Int = { it }): EnterTransition = EnterTransition()
fun slideOutVertically(animationSpec: FiniteAnimationSpec, targetOffsetY: (Int) -> Int = { it }): ExitTransition = ExitTransition()
fun slideInHorizontally(animationSpec: FiniteAnimationSpec, initialOffsetX: (Int) -> Int = { it }): EnterTransition = EnterTransition()
fun slideOutHorizontally(animationSpec: FiniteAnimationSpec, targetOffsetX: (Int) -> Int = { it }): ExitTransition = ExitTransition()
operator fun EnterTransition.plus(other: EnterTransition): EnterTransition = this
operator fun ExitTransition.plus(other: ExitTransition): ExitTransition = this
@Composable
fun AnimatedVisibility(
  visible: Boolean,
  // \`modifier\` mirrors the real composable and was absent, so
  // <Transition> could not carry a test tag or an a11y prop past this gate
  // even though Compose has always accepted one.
  modifier: Modifier = Modifier,
  enter: EnterTransition? = null,
  exit: ExitTransition? = null,
  content: @Composable () -> Unit,
) {}

// PyreonHaptics — useHaptics() lowers to
// PyreonHaptics(LocalHapticFeedback.current). The CompositionLocal and its
// type both have to exist or the hoisted line cannot resolve.
class HapticFeedback
object LocalHapticFeedback {
  val current: HapticFeedback @Composable get() = HapticFeedback()
}
class PyreonHaptics(haptic: HapticFeedback) {
  fun impact(style: String = "medium") {}
  fun notification(type: String) {}
  fun selection() {}
}
// PyreonLinking / PyreonNotifications / PyreonShare — all Context-constructed,
// mirroring the real single-argument constructors.
class PyreonOpenUrlOptions(val schemes: List<String>? = null)
class PyreonLinking(context: Context) {
  fun openUrl(url: String, options: PyreonOpenUrlOptions = PyreonOpenUrlOptions()): Boolean = true
}
class PyreonNotifications(context: Context) {
  fun requestPermission() {}
  fun notify(title: String, body: String) {}
}
class PyreonShare(context: Context) {
  fun text(text: String) {}
  fun url(url: String) {}
  fun textUrl(text: String, url: String) {}
  fun canShare(): Boolean = true
}
class PyreonClipboard(context: Context, scope: CoroutineScope) {
  val copied: Boolean get() = false
  val text: String get() = ""
  fun copy(text: String) {}
  fun reset() {}
}

// authenticate is a suspend fun — awaited inside pyreonAsyncScope.launch { }.
interface PyreonBiometricGate {
  fun isAvailable(): Boolean
  suspend fun prompt(reason: String): Boolean
}
class PyreonBiometrics(gate: PyreonBiometricGate? = null) {
  suspend fun authenticate(reason: String): Boolean = false
  fun isAvailable(): Boolean = false
}
fun PyreonBiometrics(context: Context): PyreonBiometrics = PyreonBiometrics()

// M3.4 / M3.8: the picker containers + the androidx.activity ActivityResult
// surface the emit wires into them. STUB FIDELITY (a superset stub MASKS the bug
// it exists to catch): \`pick()\` returns String? (nil = cancelled) so an emit
// that drops the optionality fails here; \`ActivityResultLauncher<I>\` is
// generic in its input; \`ImageOnly\` is nested DIRECTLY in PickVisualMedia (not
// its companion), matching real androidx.
//
// M3.8 made this GENERIC (it was monomorphic when PickVisualMedia was the sole
// caller): the real \`rememberLauncherForActivityResult\` is \`<I, O>\` over an
// \`ActivityResultContract<I, O>\`, and now TWO contracts flow through it —
// PickVisualMedia (input PickVisualMediaRequest) and OpenDocument (input
// Array<String>). Modelling the true generic signature is MORE faithful than a
// second monomorphic overload, and lets the file-picker emit's
// \`OpenDocument()\` typecheck without loosening the image-picker's check.
class PyreonImagePicker {
  var launcher: ActivityResultLauncher<PickVisualMediaRequest>? = null
  fun onResult(uri: String?) {}
  suspend fun pick(): String? = null
  fun isAvailable(): Boolean = true
}

class PyreonFilePicker {
  var launcher: ActivityResultLauncher<Array<String>>? = null
  fun onResult(uri: String?) {}
  suspend fun pick(accept: List<String> = emptyList()): String? = null
  fun isAvailable(): Boolean = true
}

class ActivityResultLauncher<I> {
  fun launch(input: I) {}
}

class PickVisualMediaRequest

// The real base contract both pickers' launchers are typed over. Empty (no
// abstract members) so the stub subclasses need no overrides.
abstract class ActivityResultContract<I, O>

class ActivityResultContracts {
  // PickVisualMedia : ActivityResultContract<PickVisualMediaRequest, Uri?>
  class PickVisualMedia : ActivityResultContract<PickVisualMediaRequest, Uri?>() {
    sealed interface VisualMediaType
    object ImageOnly : VisualMediaType
    object VideoOnly : VisualMediaType
    object ImageAndVideo : VisualMediaType
  }
  // OpenDocument : ActivityResultContract<Array<String>, Uri?> — the SAF
  // document picker. Input is the Array<String> of acceptable MIME types.
  class OpenDocument : ActivityResultContract<Array<String>, Uri?>()
}

// android.net.Uri — what the pickers actually hand the callback. Modeled
// (rather than shortcutting the callback param to String?) so the emit's
// \`uri?.toString()\` is checked against the REAL result type: a String? stub
// would happily accept an emit that assumed the callback already yields a
// String, which is exactly the divergence stub fidelity exists to prevent.
class Uri {
  override fun toString(): String = "content://stub"
}

// Real: @Composable fun <I, O> rememberLauncherForActivityResult(
//   contract: ActivityResultContract<I, O>, onResult: (O) -> Unit
// ): ManagedActivityResultLauncher<I, O>. The true generic signature, so BOTH
// PickVisualMedia (I = PickVisualMediaRequest) and OpenDocument (I =
// Array<String>) resolve, each returning a launcher over its own input type.
@Composable
@Suppress("UNUSED_PARAMETER")
fun <I, O> rememberLauncherForActivityResult(
  contract: ActivityResultContract<I, O>,
  onResult: (O) -> Unit,
): ActivityResultLauncher<I> = ActivityResultLauncher()

// PyreonRouter + RouterProvider — the router INSTANCE surface PMTC
// emits when source code uses \`createRouter({ routes })\` +
// \`<RouterProvider router={router}>\`:
//
//   val router = remember { PyreonRouter() }
//   RouterProvider(router) { ...when-dispatch on router.currentPath... }
//
// Real impls live in @pyreon/native-router-kotlin (PyreonRouter.kt +
// RouterProvider.kt) — the stub mirrors the exact members the emit
// touches: \`currentPath\` (read by the when-dispatch),
// \`companion.matchPath\` (param-bearing branches; returns
// Map<String, String>? so the dispatcher's \`?: emptyMap()\` + typed-
// param construction typecheck), and the (router, content) Composable
// provider shape. Added when the REWRITTEN showcase-tasks fixture
// joined this loop — the prior coverage (router-hooks.tsx) only
// exercised the HOOK surface, so the instance-level symbols were
// never stubbed.
data class PyreonRouterTab(val name: String, val root: String)

// Tab-bar router (#4060): the constructor's tabs parameter and the tab
// surface the emit reads, mirroring router-kotlin's PyreonRouter.
class PyreonRouter(
  tabs: List<PyreonRouterTab> = emptyList(),
  beforeEach: List<(String) -> Boolean> = emptyList(),
  afterEach: List<(String) -> Unit> = emptyList(),
) {
  val tabs: List<PyreonRouterTab> = tabs
  val activeTab: MutableState<String?> = mutableStateOf(tabs.firstOrNull()?.name)
  fun selectTab(name: String) {}
  fun tabTop(name: String): String = "/"
  fun tabPath(name: String): List<String> = emptyList()
  val path: MutableState<List<String>> = mutableStateOf(emptyList())
  // The root page behind the global guards: what the dispatch reads.
  fun rootRefused(tab: String? = null): Boolean = false
  var currentPath: String = "/"
  fun push(path: String) { currentPath = path }
  fun replace(path: String) { currentPath = path }
  fun back() {}
  // Global guards, mirroring the real PyreonRouter (see the Swift stub).
  val beforeEachGuards: MutableList<(String) -> Boolean> = beforeEach.toMutableList()
  val afterEachHooks: MutableList<(String) -> Unit> = afterEach.toMutableList()
  // Search parameters, mirroring the real PyreonRouter. useUrlState lowers to
  // a class over these two; a stub missing them would reject a correct emit.
  val query: MutableState<Map<String, String>> = mutableStateOf(emptyMap())
  fun setQueryParam(key: String, value: String?) {}
  companion object {
    fun canonicalPath(url: String): String = "/" + url.substringBefore("#").substringBefore("?").split("/").filter { it.isNotEmpty() }.joinToString("/")
    fun matchPath(path: String, pattern: String): Map<String, String>? {
      if (path == pattern) return emptyMap()
      return null
    }
  }
}

@Composable
fun RouterProvider(router: PyreonRouter, content: @Composable () -> Unit) {
  content()
}

@Composable
@Suppress("UNUSED_PARAMETER")
fun PyreonTabStack(router: PyreonRouter, tab: String, content: @Composable () -> Unit) {
  content()
}

// BEGIN runtime mirror: native/router-kotlin/src/main/kotlin/com/pyreon/router/PyreonUrlState.kt
class PyreonUrlState(
    private val router: PyreonRouter?,
    private val key: String,
    private val defaultValue: String,
) {
    operator fun invoke(): String = router?.query?.value?.get(key) ?: defaultValue
    fun set(value: String) { router?.setQueryParam(key, value) }
    fun clear() { router?.setQueryParam(key, null) }
}

/**
 * JS \`ToNumber(String)\` — the Kotlin twin of router-swift's \`pyreonUrlNumber\`.
 * Same grammar, same order of checks, so both targets decode a pasted URL
 * identically; see the Swift source for the divergence table that motivates
 * it. Unparseable → the declared default, which is what the web does for NaN.
 */
private fun pyreonUrlNumber(raw: String, fallback: Double): Double {
    val t = raw.trim()
    if (t.isEmpty()) return fallback
    if (t == "Infinity" || t == "+Infinity") return Double.POSITIVE_INFINITY
    if (t == "-Infinity") return Double.NEGATIVE_INFINITY
    if (t.length > 2 && t[0] == '0') {
        val radix = when (t[1]) {
            'x', 'X' -> 16
            'o', 'O' -> 8
            'b', 'B' -> 2
            else -> 0
        }
        if (radix != 0) {
            val v = t.substring(2).toLongOrNull(radix) ?: return fallback
            return v.toDouble()
        }
    }
    // Only the decimal grammar's own characters. Rejects "inf"/"NaN"/"1_0" and
    // Kotlin's own "1.5f"/"1.5d" suffix forms, all of which JS reads as NaN.
    for (ch in t) {
        if (!(ch in '0'..'9' || ch == '+' || ch == '-' || ch == '.' || ch == 'e' || ch == 'E')) return fallback
    }
    val v = t.toDoubleOrNull() ?: return fallback
    return if (v.isNaN()) fallback else v
}

/**
 * JS \`String(v)\` for a number: a whole Double prints WITHOUT a trailing \`.0\`
 * (Kotlin's own \`toString()\` gives "1.0"). Fractional values and exponent forms
 * (below 1e-6, from 1e21) still use the target's own spelling. Shared by the scalar Double binding
 * and the number-list bindings so one value serializes one way everywhere.
 */
private fun pyreonUrlFormatDouble(value: Double): String =
    // A whole number prints as plain digits below 1e21 (JS switches to exponent form there); BigDecimal is exact for them.
    if (value == Math.floor(value) && Math.abs(value) < 1e21) java.math.BigDecimal(value).toPlainString() else value.toString()

// ── list codec ──────────────────────────────────────────────────────────────
//
// The web's comma format (\`inferSerializer\`, url-state/src/serializers.ts): the
// elements join with \`,\`, and an element that itself holds \`,\` or \`%\` is
// escaped (\`%\` -> \`%25\` FIRST so the escape stays reversible, then \`,\` -> \`%2C\`).
// Decoding touches only those two sequences, so a pre-existing \`?tags=50%\` still
// reads \`50%\`; \`%2c\` is accepted case-insensitively, \`%25\` only as written.

private fun pyreonUrlEscapeElement(s: String): String =
    if (s.contains('%') || s.contains(',')) s.replace("%", "%25").replace(",", "%2C") else s

private fun pyreonUrlUnescapeElement(s: String): String =
    if (s.contains('%')) s.replace("%2C", ",", ignoreCase = true).replace("%25", "%") else s

/** \`""\` is the EMPTY list (not one empty element); otherwise every comma splits, empties included. */
private fun pyreonUrlSplitList(raw: String): List<String> =
    if (raw.isEmpty()) emptyList() else raw.split(",").map { pyreonUrlUnescapeElement(it) }

private fun pyreonUrlJoinList(parts: List<String>): String =
    parts.joinToString(",") { pyreonUrlEscapeElement(it) }

/**
 * One bad element makes the WHOLE list fall back to the default (the web's
 * \`INVALID\` rule): a URL is untrusted, so a wrong-typed element must not reach
 * app state. NaN is the "invalid" sentinel, which \`pyreonUrlNumber\` already
 * returns for every spelling JS reads as NaN, and for blank text.
 */
private fun pyreonUrlListNumbers(raw: String): List<Double>? {
    val out = ArrayList<Double>()
    for (part in pyreonUrlSplitList(raw)) {
        val n = pyreonUrlNumber(part, Double.NaN)
        if (n.isNaN()) return null
        out.add(n)
    }
    return out
}

/** Long-valued search parameter. See \`pyreonUrlNumber\` for the decode. */
class PyreonUrlStateInt(
    private val router: PyreonRouter?,
    private val key: String,
    private val defaultValue: Long,
) {
    operator fun invoke(): Long {
        val raw = router?.query?.value?.get(key) ?: return defaultValue
        val n = pyreonUrlNumber(raw, defaultValue.toDouble())
        // An integer-defaulted binding is a 64-bit integer on both targets, so
        // a fractional value has no representation — fall back to the
        // default, the same answer the web gives for a value it cannot read.
        // Bounded to the JS safe-integer range, identically to the Swift twin.
        if (n != Math.floor(n) || n < -9007199254740991.0 || n > 9007199254740991.0) return defaultValue
        return n.toLong()
    }
    fun set(value: Long) { router?.setQueryParam(key, value.toString()) }
    fun clear() { router?.setQueryParam(key, null) }
}

/**
 * Double-valued search parameter. \`set\` mirrors JS \`String(v)\`, which prints a
 * whole Double WITHOUT a trailing \`.0\` — Kotlin's own \`toString()\` gives
 * "1.0", so the round-trip would not match the web's \`?zoom=1\`.
 */
class PyreonUrlStateDouble(
    private val router: PyreonRouter?,
    private val key: String,
    private val defaultValue: Double,
) {
    operator fun invoke(): Double {
        val raw = router?.query?.value?.get(key) ?: return defaultValue
        return pyreonUrlNumber(raw, defaultValue)
    }
    fun set(value: Double) { router?.setQueryParam(key, pyreonUrlFormatDouble(value)) }
    fun clear() { router?.setQueryParam(key, null) }
}

/**
 * Bool-valued search parameter. Mirrors the web decode: true/1 → true,
 * false/0 → false, anything else → the DEFAULT (not \`false\`).
 */
class PyreonUrlStateBool(
    private val router: PyreonRouter?,
    private val key: String,
    private val defaultValue: Boolean,
) {
    operator fun invoke(): Boolean {
        val raw = router?.query?.value?.get(key) ?: return defaultValue
        return when (raw) {
            "true", "1" -> true
            "false", "0" -> false
            else -> defaultValue
        }
    }
    fun set(value: Boolean) { router?.setQueryParam(key, if (value) "true" else "false") }
    fun clear() { router?.setQueryParam(key, null) }
}

/**
 * String-list search parameter (\`useUrlState('tags', ['a'])\`, or an empty
 * default, which carries no element type so stays strings, as on the web).
 */
class PyreonUrlStateStrings(
    private val router: PyreonRouter?,
    private val key: String,
    private val defaultValue: List<String>,
) {
    operator fun invoke(): List<String> {
        val raw = router?.query?.value?.get(key) ?: return defaultValue
        return pyreonUrlSplitList(raw)
    }
    fun set(value: List<String>) { router?.setQueryParam(key, pyreonUrlJoinList(value)) }
    fun clear() { router?.setQueryParam(key, null) }
}

/**
 * Long-list search parameter. An element must be a whole number inside the JS
 * safe-integer range, exactly like the scalar Long binding; anything else makes
 * the whole list fall back to the default.
 */
class PyreonUrlStateInts(
    private val router: PyreonRouter?,
    private val key: String,
    private val defaultValue: List<Long>,
) {
    operator fun invoke(): List<Long> {
        val raw = router?.query?.value?.get(key) ?: return defaultValue
        val nums = pyreonUrlListNumbers(raw) ?: return defaultValue
        val out = ArrayList<Long>()
        for (n in nums) {
            if (n != Math.floor(n) || n < -9007199254740991.0 || n > 9007199254740991.0) return defaultValue
            out.add(n.toLong())
        }
        return out
    }
    fun set(value: List<Long>) { router?.setQueryParam(key, pyreonUrlJoinList(value.map { it.toString() })) }
    fun clear() { router?.setQueryParam(key, null) }
}

/** Double-list search parameter. */
class PyreonUrlStateDoubles(
    private val router: PyreonRouter?,
    private val key: String,
    private val defaultValue: List<Double>,
) {
    operator fun invoke(): List<Double> {
        val raw = router?.query?.value?.get(key) ?: return defaultValue
        return pyreonUrlListNumbers(raw) ?: defaultValue
    }
    fun set(value: List<Double>) { router?.setQueryParam(key, pyreonUrlJoinList(value.map { pyreonUrlFormatDouble(it) })) }
    fun clear() { router?.setQueryParam(key, null) }
}

/**
 * Bool-list search parameter. Each element decodes like the scalar Bool
 * (true/1, false/0); any other element makes the whole list the default.
 */
class PyreonUrlStateBools(
    private val router: PyreonRouter?,
    private val key: String,
    private val defaultValue: List<Boolean>,
) {
    operator fun invoke(): List<Boolean> {
        val raw = router?.query?.value?.get(key) ?: return defaultValue
        val out = ArrayList<Boolean>()
        for (part in pyreonUrlSplitList(raw)) {
            when (part) {
                "true", "1" -> out.add(true)
                "false", "0" -> out.add(false)
                else -> return defaultValue
            }
        }
        return out
    }
    fun set(value: List<Boolean>) { router?.setQueryParam(key, pyreonUrlJoinList(value.map { if (it) "true" else "false" })) }
    fun clear() { router?.setQueryParam(key, null) }
}
// END runtime mirror

// PyreonRouteLoader — Phase 3 per-route loader host. Real impl in
// @pyreon/native-router-kotlin/RouteLoader.kt fires the loader once via
// LaunchedEffect → router.setLoaderData; the stub mirrors only the
// SIGNATURE the loader-bearing dispatch emits:
//   PyreonRouteLoader(path = currentPath, load = { … }) { Component() }
@Composable
fun PyreonRouteLoader(path: String, load: () -> Any?, content: @Composable () -> Unit) {
  content()
}

data class PyreonBluetoothDevice(val id: String, val name: String)
interface BluetoothScanner {
  val isAvailable: Boolean
  fun startScan(onDevice: (PyreonBluetoothDevice) -> Unit, onError: (String) -> Unit)
  fun stopScan()
}
class AndroidBluetoothScanner(context: Context) : BluetoothScanner {
  override val isAvailable: Boolean = false
  override fun startScan(onDevice: (PyreonBluetoothDevice) -> Unit, onError: (String) -> Unit) {}
  override fun stopScan() {}
}
class PyreonBluetooth(scanner: BluetoothScanner) : RememberObserver {
  override fun onRemembered() {}
  override fun onForgotten() {}
  override fun onAbandoned() {}
  val scanning: MutableState<Boolean> = mutableStateOf(false)
  val devices: MutableState<List<PyreonBluetoothDevice>> = mutableStateOf(listOf())
  val error: MutableState<String> = mutableStateOf("")
  val available: Boolean = false
  fun scan() {}
  fun stopScan() {}
}
// PyreonWakeLock + the app-supplied screen keeper the emit names.
interface ScreenKeeper {
  val isSupported: Boolean
  fun setKeepScreenOn(on: Boolean)
}
class AndroidScreenKeeper(context: Context) : ScreenKeeper {
  override val isSupported: Boolean = false
  override fun setKeepScreenOn(on: Boolean) {}
}
// PyreonDeviceInfo + the app-supplied probe the emit names.
data class PyreonDeviceScreen(val width: Double, val height: Double, val scale: Double)
interface DeviceProbe {
  val model: String
  val osVersion: String
  val isTouch: Boolean
  val screen: PyreonDeviceScreen
}
class AndroidDeviceProbe(context: Context) : DeviceProbe {
  override val model: String = ""
  override val osVersion: String = ""
  override val isTouch: Boolean = false
  override val screen: PyreonDeviceScreen = PyreonDeviceScreen(0.0, 0.0, 1.0)
}
class PyreonDeviceInfo(probe: DeviceProbe) {
  val platform: String get() = "android"
  val model: String get() = ""
  val osVersion: String get() = ""
  val isTouch: Boolean get() = false
  val screen: PyreonDeviceScreen get() = PyreonDeviceScreen(0.0, 0.0, 1.0)
}

// PyreonSafeArea / PyreonScreenOrientation + the REAL probes (declared in
// hooks/native/kotlin/.../PyreonSafeAreaAndroid.kt — the stub mirrors their
// constructor type, Context, not a looser Any? that would mask a bad arg).
data class PyreonSafeAreaInsets(val top: Double, val right: Double, val bottom: Double, val left: Double) {
  companion object { val zero = PyreonSafeAreaInsets(0.0, 0.0, 0.0, 0.0) }
}
interface SafeAreaProbe { val insets: PyreonSafeAreaInsets }
class AndroidSafeAreaProbe(context: Context) : SafeAreaProbe {
  override val insets: PyreonSafeAreaInsets get() = PyreonSafeAreaInsets.zero
}
class PyreonSafeArea(private val probe: SafeAreaProbe) {
  val insets: PyreonSafeAreaInsets get() = probe.insets
}
interface OrientationProbe {
  val type: String
  val angle: Long
}
class AndroidOrientationProbe(context: Context) : OrientationProbe {
  override val type: String get() = "portrait"
  override val angle: Long get() = 0L
}
class PyreonScreenOrientation(private val probe: OrientationProbe) {
  val type: String get() = probe.type
  val angle: Long get() = probe.angle
}
// PyreonAudioPlayer + the app-supplied Media3 engine the emit names.
interface AudioEngine {
  fun load(url: String, loop: Boolean, muted: Boolean, volume: Double)
  fun play()
  fun pause()
  fun stop()
}
class Media3AudioEngine(ctx: Any?) : AudioEngine {
  override fun load(url: String, loop: Boolean, muted: Boolean, volume: Double) {}
  override fun play() {}
  override fun pause() {}
  override fun stop() {}
}
enum class PyreonAudioStatus(val value: String) {
  WAITING("waiting"), PLAYING("playing"), PAUSED("paused")
}
class PyreonAudioState(engine: AudioEngine) {
  val status: PyreonAudioStatus = PyreonAudioStatus.WAITING
  companion object { fun clampVolume(v: Double): Double = 0.0 }
  fun start(url: String, autoPlay: Boolean, loop: Boolean, muted: Boolean, volume: Double) {}
  fun play() {}
  fun pause() {}
  fun stop() {}
}
// <Field kind="date" | "time" | "datetime"> — runtime-kotlin PyreonDateValue.kt / PyreonDateField.kt, exactly.
enum class PyreonDateFieldKind { Date, Time, DateTime }
@Composable
fun PyreonDateField(
  value: String,
  onValueChange: (String) -> Unit,
  kind: PyreonDateFieldKind,
  modifier: Modifier = Modifier,
  min: String? = null,
  max: String? = null,
  placeholder: String? = null,
  enabled: Boolean = true,
) {}
// <Select> — runtime-kotlin PyreonSelect.kt, exactly.
@Serializable
data class PyreonSelectOption(var value: String, var label: String, var disabled: Boolean? = null)
typealias SelectOption = PyreonSelectOption
@Composable
fun PyreonSelect(
  value: String,
  options: List<PyreonSelectOption>,
  onChange: (String) -> Unit,
  modifier: Modifier = Modifier,
  placeholder: String? = null,
  enabled: Boolean = true,
) {}
@Composable
fun PyreonAudioPlayer(
  url: String,
  autoPlay: Boolean = false,
  loop: Boolean = false,
  muted: Boolean = false,
  volume: Double = 1.0,
  engine: AudioEngine,
  onStatusChange: ((String) -> Unit)? = null,
  modifier: Modifier = Modifier,
) {}

// PyreonAudioRecorder + the app-supplied engine the emit names.
interface RecordingEngine {
  val isAvailable: Boolean
  fun begin(): Boolean
  fun end(): String?
  fun release()
}
class AndroidRecordingEngine(context: Context) : RecordingEngine {
  override val isAvailable: Boolean = false
  override fun begin(): Boolean = false
  override fun end(): String? = null
  override fun release() {}
}
class PyreonAudioRecorder(engine: RecordingEngine) : RememberObserver {
  override fun onRemembered() {}
  override fun onForgotten() {}
  override fun onAbandoned() {}
  val recording: MutableState<Boolean> = mutableStateOf(false)
  val error: MutableState<String> = mutableStateOf("")
  val supported: Boolean = false
  fun start(): Boolean = false
  fun stop(): String? = null
}

// PyreonCamera + the composition-side launcher helper the emit names.
class PyreonCamera {
  var launch: (() -> Unit)? = null
  var available: Boolean = true
  fun isAvailable(): Boolean = false
  suspend fun capture(): String? = null
  fun onResult(uri: String?) {}
}
@Composable
fun rememberCameraLauncher(onResult: (String?) -> Unit): () -> Unit = {}

// PyreonSpeech + the app-supplied synthesiser the emit names.
interface SpeechSynth {
  val isAvailable: Boolean
  fun speak(text: String)
  fun cancel()
}
class AndroidSpeechSynth(context: Context) : SpeechSynth, AutoCloseable {
  override fun close() {}
  override val isAvailable: Boolean = false
  override fun speak(text: String) {}
  override fun cancel() {}
}
class PyreonSpeech(synth: SpeechSynth) : RememberObserver {
  override fun onRemembered() {}
  override fun onForgotten() {}
  override fun onAbandoned() {}
  val speaking: MutableState<Boolean> = mutableStateOf(false)
  val supported: Boolean = false
  fun speak(text: String): Boolean = false
  fun stop() {}
}

// PyreonDeviceMotion + the app-supplied sensor source the emit names.
data class PyreonVec3(val x: Double, val y: Double, val z: Double) {
  companion object { val zero = PyreonVec3(0.0, 0.0, 0.0) }
}
interface MotionSource {
  val isAvailable: Boolean
  fun begin(onSample: (PyreonVec3, PyreonVec3) -> Unit): Boolean
  fun end()
}
class AndroidMotionSource(context: Context) : MotionSource {
  override val isAvailable: Boolean = false
  override fun begin(onSample: (PyreonVec3, PyreonVec3) -> Unit): Boolean = false
  override fun end() {}
}
class PyreonDeviceMotion(source: MotionSource) : RememberObserver {
  override fun onRemembered() {}
  override fun onForgotten() {}
  override fun onAbandoned() {}
  val active: MutableState<Boolean> = mutableStateOf(false)
  val acceleration: MutableState<PyreonVec3> = mutableStateOf(PyreonVec3.zero)
  val rotation: MutableState<PyreonVec3> = mutableStateOf(PyreonVec3.zero)
  val supported: Boolean = false
  fun start(): Boolean = false
  fun stop() {}
}

class PyreonWakeLock(keeper: ScreenKeeper) : RememberObserver {
  override fun onRemembered() {}
  override fun onForgotten() {}
  override fun onAbandoned() {}
  val active: MutableState<Boolean> = mutableStateOf(false)
  val supported: Boolean = false
  fun request(): Boolean = false
  fun release() {}
}
// Mirrors PyreonPermissions.kt's CompositionLocal. A bare \`usePermissions()\`
// reads the provider through this; a stub without it rejects a correct emit.
class ProvidableCompositionLocal<T>(val default: T) { val current: T get() = default }
fun <T> compositionLocalOf(f: () -> T): ProvidableCompositionLocal<T> = ProvidableCompositionLocal(f())
infix fun <T> ProvidableCompositionLocal<T>.provides(v: T): Pair<ProvidableCompositionLocal<T>, T> = Pair(this, v)
fun CompositionLocalProvider(vararg pairs: Pair<*, *>, content: @Composable () -> Unit) { content() }
// PyreonNetworkStatus — mirror of @pyreon/native-runtime-kotlin's
// PyreonNetworkStatus.kt surface the emit touches: the no-arg constructor
// plus the isOnline MutableState<Boolean> field, read as net.isOnline.value.
// useOnline() returns a web ACCESSOR read as net() — the emit lowers that
// call to this net.isOnline.value reactive-Bool read.
// Self-installing variant the useOnline emit references (mirrors
// PyreonNetworkStatusAndroid.kt's @Composable — no-arg, returns the
// container; the real one wires a ConnectivityManager callback).
@Composable
fun rememberPyreonNetworkStatus(): PyreonNetworkStatus = PyreonNetworkStatus()

class PyreonNetworkStatus(isOnline: Boolean = true) {
  val isOnline: MutableState<Boolean> = mutableStateOf(isOnline)
}

// PyreonAppState — mirror of @pyreon/native-runtime-kotlin's PyreonAppState.kt
// surface the emit touches: the no-arg constructor + the phase
// MutableState<String> field, read as state.phase.value. useAppState() returns
// a web ACCESSOR read as state() — the emit lowers that call to
// state.phase.value.
class PyreonAppState(phase: String = "active") {
  val phase: MutableState<String> = mutableStateOf(phase)
  val wasBackgrounded: MutableState<Boolean> = mutableStateOf(false)
  val visibility: String
    get() = if (phase.value == "background") "hidden" else "visible"
}

// Self-installing variant the useAppState emit references (mirrors
// PyreonAppStateAndroid.kt's @Composable — the real one observes the
// hosting Activity's lifecycle).
@Composable
fun rememberPyreonAppState(): PyreonAppState = PyreonAppState()

// PyreonReducedMotion — mirror of the runtime-kotlin surface the emit touches: the no-arg constructor and the
// enabled MutableState<Boolean>, read as motion.enabled.value. useReducedMotion() returns a web ACCESSOR read as
// motion(); the emit lowers that call to motion.enabled.value.
class PyreonReducedMotion(enabled: Boolean = false) {
  val enabled: MutableState<Boolean> = mutableStateOf(enabled)
  fun update(enabled: Boolean) { this.enabled.value = enabled }
}

// Self-installing variant the useReducedMotion emit references (mirrors PyreonReducedMotionAndroid.kt's @Composable).
@Composable
fun rememberPyreonReducedMotion(): PyreonReducedMotion = PyreonReducedMotion()

// PyreonCrashReporter — mirror of the runtime-kotlin surface the emit touches:
// lastCrash/hadCrash MutableState (read dot-value), recordError/breadcrumb/
// clear methods. The self-installing @Composable factory the emit references.
class PyreonCrashReporter {
  val lastCrash: MutableState<String> = mutableStateOf("")
  val hadCrash: MutableState<Boolean> = mutableStateOf(false)
  fun start() {}
  fun recordError(message: String) {}
  fun breadcrumb(message: String) {}
  fun clear() {}
}
@Composable
fun rememberPyreonCrashReporter(): PyreonCrashReporter = PyreonCrashReporter()

// Phase 5 — native data/services hook containers. Mirror the surface the
// emit touches (no-arg / generic constructor + MutableState reactive fields
// + Bool getters + methods). Real impls in @pyreon/native-runtime-kotlin.
// GeolocationHandlers + BOTH start overloads mirror the real surface exactly.
// The stub previously omitted start() entirely, because Kotlin's only took a
// host closure the emit never called - so geo.start() failed to build on
// Android while compiling on iOS and web. Mirroring only the 0-arg overload
// would be a SUBSET stub, which manufactures failures for the closure form the
// same way an over-strict PyreonPermissions stub rejected correct code.
// NOTE: no backticks in this file's comments - it is a TS template literal.
class GeolocationHandlers(
  val onFix: (Double, Double, Double?) -> Unit,
  val onAuthorization: (Boolean) -> Unit,
  val onError: (Throwable) -> Unit,
)
class PyreonGeolocation {
  val latitude = mutableStateOf<Double?>(null)
  val longitude = mutableStateOf<Double?>(null)
  val accuracy = mutableStateOf<Double?>(null)
  val isAuthorized = mutableStateOf(false)
  val error = mutableStateOf<Throwable?>(null)
  val isTracking: Boolean get() = false
  fun update(latitude: Double, longitude: Double, accuracy: Double? = null) {}
  fun authorize(granted: Boolean) {}
  fun fail(failure: Throwable) {}
  fun start() {}
  fun start(register: (GeolocationHandlers) -> (() -> Unit)) {}
  fun stop() {}
}

// The Compose entry the emit lowers useGeolocation() to — self-installs the
// platform source on the real runtime; the stub just returns the container.
@Composable
fun rememberPyreonGeolocation(): PyreonGeolocation = PyreonGeolocation()

class PyreonWebSocket {
  val lastMessage = mutableStateOf<String?>(null)
  val messages = mutableStateOf<List<String>>(emptyList())
  val isConnected = mutableStateOf(false)
  val error = mutableStateOf<Throwable?>(null)
  val isOpen: Boolean get() = false
  fun send(text: String) {}
  fun close() {}
}

// Mirror of the REAL runtime surface: PyreonWebSocketOkHttp.kt declares
// connect(url) as a top-level EXTENSION (the core container stays
// dependency-free; the extension is the OkHttp default transport). The stub
// mirrors that exact shape — not a member — per the exact-surface rule.
fun PyreonWebSocket.connect(url: String) {}

class PyreonRecord(val id: String, val fields: Map<String, String> = emptyMap())
// Mirrors the REAL surface EXACTLY: the primary constructor REQUIRES a
// backend, and the Context factory is what the emit calls. There is
// deliberately no no-arg form — that was the shape whose in-memory backend
// silently lost every record on relaunch, and a stub carrying it would let the
// emit regress to it and still typecheck. (An 'internal' constructor does NOT
// achieve this: the stub and the emit compile as ONE unit, where 'internal' is
// freely accessible. Mirroring the real REQUIRED parameter is what actually
// rejects the regression — the general rule this file states four times over:
// a stub that is a superset of the real surface is itself a masking source.)
interface PyreonDatabaseBackend
@Suppress("FunctionName")
fun PyreonDatabase(context: Context): PyreonDatabase =
  PyreonDatabase(object : PyreonDatabaseBackend {})
class PyreonDatabase(backend: PyreonDatabaseBackend) {
  fun insert(collection: String, record: PyreonRecord) {}
  fun get(collection: String, id: String): PyreonRecord? = null
  fun all(collection: String): List<PyreonRecord> = emptyList()
  fun delete(collection: String, id: String): Boolean = true
  fun find(collection: String, field: String, value: String): List<PyreonRecord> = emptyList()
  fun count(collection: String): Long = 0L
}

// PyreonSecureStorage — the secret store, mirrored key-first (the runtime's
// write(key, value); value-first was removed as a crossed-positional hazard).
interface PyreonSecureBackend
@Suppress("EnumEntryName")
enum class PyreonSecureAccessibility {
  afterFirstUnlock, afterFirstUnlockThisDeviceOnly, whenUnlocked, whenUnlockedThisDeviceOnly, whenPasscodeSetThisDeviceOnly,
}
@Suppress("FunctionName")
fun PyreonSecureStorage(
  context: Context,
  accessibility: PyreonSecureAccessibility = PyreonSecureAccessibility.afterFirstUnlockThisDeviceOnly,
): PyreonSecureStorage =
  PyreonSecureStorage(object : PyreonSecureBackend {})
class PyreonSecureStorage(backend: PyreonSecureBackend) {
  fun write(key: String, value: String): Boolean = true
  fun read(key: String): String? = null
  fun remove(key: String): Boolean = true
  fun contains(key: String): Boolean = false
}

class PyreonPushNotification(
  val title: String? = null,
  val body: String? = null,
  val data: Map<String, String> = emptyMap(),
)
class PyreonPushNotifications {
  val token = mutableStateOf<String?>(null)
  val lastNotification = mutableStateOf<PyreonPushNotification?>(null)
  val notifications = mutableStateOf<List<PyreonPushNotification>>(emptyList())
  val isAuthorized = mutableStateOf(false)
  val error = mutableStateOf<Throwable?>(null)
  val isRegistered: Boolean get() = false
  fun tokenReceived(token: String) {}
  fun authorize(granted: Boolean) {}
  fun fail(failure: Throwable) {}
  fun stop() {}
}

// Self-installing variant the usePush emit references (mirrors
// PyreonPushNotificationsAndroid.kt's @Composable — no-arg, returns the
// container; the real one registers the PYREON_PUSH_ACTION BroadcastReceiver
// delivery seam for the composable's lifetime).
@Composable
fun rememberPyreonPushNotifications(): PyreonPushNotifications = PyreonPushNotifications()

@Composable
fun PyreonVideoPlayer(
  url: String,
  autoPlay: Boolean = false,
  loop: Boolean = false,
  muted: Boolean = false,
  controls: Boolean = true,
  onStatusChange: ((String) -> Unit)? = null,
  modifier: Modifier = Modifier,
) {}

interface PyreonWorkScheduler {
  fun enqueueOnce(name: String)
  fun enqueuePeriodic(name: String, everyMinutes: Long)
  fun cancel(name: String)
}
class PyreonBackgroundTasks(private val scheduler: PyreonWorkScheduler) {
  val runs = mutableStateOf(0L)
  val lastRun = mutableStateOf("")
  val scheduled = mutableStateOf<Set<String>>(emptySet())
  fun isScheduled(name: String): Boolean = false
  fun schedule(name: String, run: () -> Unit) {}
  fun schedulePeriodic(name: String, everyMinutes: Long, run: () -> Unit) {}
  fun cancel(name: String) {}
  fun runTask(name: String): Boolean = false
  fun dispose() {}
}
@Composable
fun rememberPyreonBackgroundTasks(): PyreonBackgroundTasks = PyreonBackgroundTasks(object : PyreonWorkScheduler {
  override fun enqueueOnce(name: String) {}
  override fun enqueuePeriodic(name: String, everyMinutes: Long) {}
  override fun cancel(name: String) {}
})

class PyreonProduct(val id: String, val displayName: String, val price: String)
class PyreonPurchase internal constructor(val productId: String)
class PyreonRestore internal constructor()
class PyreonProductsLoad internal constructor()
class PyreonPaymentActions(val purchase: (PyreonPurchase) -> Unit, val restore: (PyreonRestore) -> Unit)
class PyreonPayments {
  val products = mutableStateOf<List<PyreonProduct>>(emptyList())
  val ownedProductIds = mutableStateOf<Set<String>>(emptySet())
  val purchasing = mutableStateOf<String?>(null)
  val error = mutableStateOf<Throwable?>(null)
  fun owns(productId: String): Boolean = false
  fun connect(register: () -> PyreonPaymentActions) {}
  fun productsStarted(): PyreonProductsLoad = PyreonProductsLoad()
  fun productsLoaded(load: PyreonProductsLoad, products: List<PyreonProduct>) {}
  fun productsFailed(load: PyreonProductsLoad, failure: Throwable) {}
  fun productsFailed(load: PyreonProductsLoad, message: String) {}
  fun purchaseStarted(productId: String): PyreonPurchase = PyreonPurchase(productId)
  fun purchaseSucceeded(purchase: PyreonPurchase) {}
  fun purchaseFailed(purchase: PyreonPurchase, failure: Throwable) {}
  fun purchaseFailed(purchase: PyreonPurchase, message: String) {}
  fun restoreStarted(): PyreonRestore = PyreonRestore()
  fun restored(restore: PyreonRestore, productIds: List<String>) {}
  fun restoreFailed(restore: PyreonRestore, failure: Throwable) {}
  fun restoreFailed(restore: PyreonRestore, message: String) {}
  fun entitled(productIds: List<String>) {}
  fun purchase(productId: String) {}
  fun restore() {}
  fun connectStore(productIds: List<String>) {}
}

data class PyreonMapMarker(
  val id: String,
  val latitude: Double,
  val longitude: Double,
  val title: String? = null,
)
data class PyreonMapCamera(val latitude: Double, val longitude: Double, val zoom: Double)
class PyreonMapState {
  val camera = mutableStateOf(PyreonMapCamera(0.0, 0.0, 1.0))
  val markers = mutableStateOf<List<PyreonMapMarker>>(emptyList())
  val selectedMarkerId = mutableStateOf<String?>(null)
  val selectedMarker: PyreonMapMarker? get() = null
  fun setCamera(camera: PyreonMapCamera) {}
  fun moveTo(latitude: Double, longitude: Double, zoom: Double? = null) {}
  fun setMarkers(markers: List<PyreonMapMarker>) {}
  fun addMarker(marker: PyreonMapMarker) {}
  fun removeMarker(id: String) {}
  fun selectMarker(id: String?) {}
}

enum class PyreonAuthStatus { SIGNED_OUT, SIGNING_IN, SIGNED_IN, ERROR }
class PyreonAuth<User> {
  val status = mutableStateOf(PyreonAuthStatus.SIGNED_OUT)
  val user = mutableStateOf<User?>(null)
  val error = mutableStateOf<Throwable?>(null)
  val isAuthenticated: Boolean get() = false
  val isSigningIn: Boolean get() = false
  fun beginSignIn() {}
  fun signInSucceeded(user: User) {}
  fun signInFailed(failure: Throwable) {}
  fun signOut() {}
}
`
