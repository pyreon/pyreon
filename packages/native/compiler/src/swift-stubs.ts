// Swift VALIDATION STUBS — the Swift-side sibling of `kotlin-stubs.ts`.
//
// WHY THIS EXISTS. The per-PR Swift gate runs `swiftc -parse` (syntax only),
// which structurally CANNOT catch a type error — a `[Any]` where `[Int]` was
// meant, or the exact class that shipped three CI incidents: a SwiftUI modifier
// whose generic constraint the emit violates (`.animation(_:value:)` requires
// the value be `Equatable`; a PMTC-emitted struct isn't). `validateSwiftTypecheck`
// closes that gap against the REAL SwiftUI SDK — but SwiftUI is an Apple framework,
// ABSENT on the Linux PR runner, so that gate SKIPS per-PR and only runs on macOS.
//
// These stubs let `swiftc -typecheck` run on a plain Linux runner with NO Apple
// SDK: the validate harness strips the emit's `import SwiftUI` / `import PyreonRuntime`
// / `import PyreonRouter` lines and compiles the emit together with this file as a
// single module (exactly how `validateKotlin` concatenates `KOTLIN_COMPOSE_STUBS`).
// `import Foundation` is kept / added — Foundation IS available on the open-source
// Linux toolchain, so `String.trimmingCharacters`, `CharacterSet`, `Codable`, etc.
// resolve for real.
//
// THE GENERIC CONSTRAINTS ARE LOAD-BEARING. `animation<V: Equatable>(_:value:)`
// mirrors SwiftUI's EXACT constraint — a loose `value: Any` would MASK the very
// bug class this gate exists to catch (see `.agents/rules/anti-patterns.md`
// "validation stub must mirror the real library's EXACT public surface, never a
// convenient superset — a superset stub is itself a masking source"). Any new
// modifier added here must carry the same constraint the real SwiftUI declares.
//
// SCOPE. This stub covers the 2 shipped example apps + ALL 37 compiler fixtures
// (canonical primitives, common SwiftUI modifiers, i18n/machine/permissions/link/
// webview, plus the router-hook surface — PyreonRouter / EnvironmentValues.pyreonRouter
// / useNavigate / useParams; the two SMALL
// @Observable fixtures tier2-store / tier2-state-tree, added in M-gate.1e via the
// package-owned marker-protocol augmentations + the
// `import Observation` guarantee `validateSwiftWithStubs` adds when the emit uses
// `@Observable`). M-gate.1f closed the last two — the LARGE @Observable showcase
// apps (showcase-finance / showcase-tasks) — by adding the service tier
// (PyreonAuth / PyreonDatabase / PyreonFetch / RouterProvider / matchPath /
// LazyVStack / Color / Font.custom / .foregroundColor / .task /
// navigationDestination). Finishing them DID surface a real emit bug, as
// suspected: useDatabase's get / delete / find emitted Swift without the
// argument labels the runtime declares.
//
// When adding a symbol: keep ARGUMENT types faithful (a wrong-typed arg must still
// be caught), and mirror any LOAD-BEARING generic constraint exactly (like
// `animation<V: Equatable>`) — a pure pass-through modifier that carries no
// constraint may return `some View` freely.

export const SWIFT_UI_STUBS = `// AUTO-CONCATENATED Swift validation stubs (see swift-stubs.ts). Not shipped.
import Foundation // real on the Linux toolchain — provides URL / Codable / etc. for the stub's own references

// ---- UIKit (the sliver app-provided sources touch) ----
// NOT available on Linux OR on macOS swiftc — UIKit is an iOS-SDK framework, so
// neither host that runs this gate can resolve it. An example app's
// \`useNativeModule\` class (the FFI escape hatch) is compiled alongside the emit
// here, and such classes reach for real platform APIs, so the minimal surface
// they touch is mirrored. Faithful, not convenient: \`current\` is a static on the
// class and \`systemName\` a String property, exactly as UIKit declares them — a
// looser \`Any\`-typed stand-in would mask a wrong member name.
final class UIDevice {
  static let current = UIDevice()
  var systemName: String { "iOS" }
}

// ---- View protocol + result builder ----
// @ViewBuilder on the requirement lets a component body be a bare \`if\` /
// \`if/else\` (transformed via buildOptional/buildEither), not just a single root
// container. Never-bodied primitives get \`body\` from the extension below (the real
// SwiftUI shape: \`typealias Body = Never\`, no explicit body — so the builder never
// tries to transform a \`fatalError()\` into AnyStubView).
public protocol View { associatedtype Body: View; @ViewBuilder var body: Self.Body { get } }
extension View where Body == Never { public var body: Never { fatalError() } }
extension Never: View { public typealias Body = Never }
public struct EmptyView: View { public init() {}; public typealias Body = Never }
// SwiftUI's own conformance: an optional view renders nothing when nil. The
// emit leans on it for an OPTIONAL render prop invoked as \`render?(item)\`.
extension Optional: View where Wrapped: View { public typealias Body = Never }
public struct AnyStubView: View { public init() {}; public typealias Body = Never }
public struct AnyView: View { public init<V: View>(_ view: V) {}; public typealias Body = Never }

@resultBuilder public enum ViewBuilder {
  // buildExpression erases every leaf to AnyStubView while ENFORCING each child
  // is a View (the \`C: View\` constraint is the load-bearing check). All
  // combinators then operate on the erased type — no generic-inference ambiguity
  // for if/else (buildEither) or bare-if (buildOptional).
  public static func buildExpression<C: View>(_ e: C) -> AnyStubView { AnyStubView() }
  public static func buildBlock(_ parts: AnyStubView...) -> AnyStubView { AnyStubView() }
  public static func buildOptional(_ part: AnyStubView?) -> AnyStubView { AnyStubView() }
  public static func buildEither(first: AnyStubView) -> AnyStubView { AnyStubView() }
  public static func buildEither(second: AnyStubView) -> AnyStubView { AnyStubView() }
}

// ---- Environment / enums ----
public enum ColorScheme { case light, dark }
public enum UserInterfaceSizeClass { case compact, regular }
// PyreonBluetooth + the app-supplied CoreBluetooth scanner the emit names.
public struct PyreonBluetoothDevice { public let id: String; public let name: String }
public protocol BluetoothScanner: AnyObject {
  var isAvailable: Bool { get }
  func startScan(onDevice: @escaping (PyreonBluetoothDevice) -> Void, onError: @escaping (String) -> Void)
  func stopScan()
}
public final class CoreBluetoothScanner: BluetoothScanner {
  public init() {}
  public var isAvailable: Bool { false }
  public func startScan(onDevice: @escaping (PyreonBluetoothDevice) -> Void, onError: @escaping (String) -> Void) {}
  public func stopScan() {}
}
public final class PyreonBluetooth {
  public init(scanner: BluetoothScanner) {}
  public var scanning: Bool { false }
  public var devices: [PyreonBluetoothDevice] { [] }
  public var error: String { "" }
  public var available: Bool { false }
  public func scan() {}
  public func stopScan() {}
}

// PyreonWakeLock + the app-supplied UIKit idle-timer controller the emit names.
public protocol IdleTimerController: AnyObject {
  var isSupported: Bool { get }
  func setIdleTimerDisabled(_ disabled: Bool)
}
public final class UIKitIdleTimer: IdleTimerController {
  public init() {}
  public var isSupported: Bool { true }
  public func setIdleTimerDisabled(_ disabled: Bool) {}
}
// PyreonDeviceInfo + the app-supplied UIKit probe the emit names.
public struct PyreonDeviceScreen {
  public let width: Double
  public let height: Double
  public let scale: Double
  public init(width: Double, height: Double, scale: Double) {
    self.width = width; self.height = height; self.scale = scale
  }
}
public protocol DeviceProbe: AnyObject {
  var model: String { get }
  var osVersion: String { get }
  var isTouch: Bool { get }
  var screen: PyreonDeviceScreen { get }
}
public final class UIKitDeviceProbe: DeviceProbe {
  public init() {}
  public var model: String { "" }
  public var osVersion: String { "" }
  public var isTouch: Bool { false }
  public var screen: PyreonDeviceScreen { PyreonDeviceScreen(width: 0, height: 0, scale: 1) }
}
public final class PyreonDeviceInfo {
  public init(probe: DeviceProbe) {}
  public var platform: String { "ios" }
  public var model: String { "" }
  public var osVersion: String { "" }
  public var isTouch: Bool { false }
  public var screen: PyreonDeviceScreen { PyreonDeviceScreen(width: 0, height: 0, scale: 1) }
}

// PyreonSafeArea / PyreonScreenOrientation + the app-supplied probes the
// emit names. Mirrors the runtimes exactly - a superset stub masks breakage,
// a subset rejects correct code.
public struct PyreonSafeAreaInsets {
  public let top: Double
  public let right: Double
  public let bottom: Double
  public let left: Double
  public init(top: Double, right: Double, bottom: Double, left: Double) {
    self.top = top; self.right = right; self.bottom = bottom; self.left = left
  }
  public static let zero = PyreonSafeAreaInsets(top: 0, right: 0, bottom: 0, left: 0)
}
public protocol SafeAreaProbe: AnyObject { var insets: PyreonSafeAreaInsets { get } }
public final class UIKitSafeAreaProbe: SafeAreaProbe {
  public init() {}
  public var insets: PyreonSafeAreaInsets { .zero }
}
public final class PyreonSafeArea {
  public init(probe: SafeAreaProbe) {}
  public var insets: PyreonSafeAreaInsets { .zero }
}
public protocol OrientationProbe: AnyObject {
  var type: String { get }
  var angle: Int { get }
}
public final class UIKitOrientationProbe: OrientationProbe {
  public init() {}
  public var type: String { "portrait" }
  public var angle: Int { 0 }
}
public final class PyreonScreenOrientation {
  public init(probe: OrientationProbe) {}
  public var type: String { "portrait" }
  public var angle: Int { 0 }
}
// PyreonAudioPlayer + the app-supplied AVFoundation engine the emit names.
public protocol AudioEngine: AnyObject {
  func load(url: URL, loop: Bool, muted: Bool, volume: Double)
  func play()
  func pause()
  func stop()
}
public final class AVFoundationAudioEngine: AudioEngine {
  public init() {}
  public func load(url: URL, loop: Bool, muted: Bool, volume: Double) {}
  public func play() {}
  public func pause() {}
  public func stop() {}
}
public enum PyreonAudioStatus: String {
  case waiting
  case playing
  case paused
}
public final class PyreonAudioState {
  public init(engine: AudioEngine) {}
  public private(set) var status: PyreonAudioStatus = .waiting
  public static func clampVolume(_ v: Double) -> Double { 0 }
  public func start(url: URL, autoPlay: Bool, loop: Bool, muted: Bool, volume: Double) {}
  public func play() {}
  public func pause() {}
  public func stop() {}
}
// <Field kind="date" | "time" | "datetime"> — runtime-swift PyreonDateField.swift, exactly.
public enum PyreonDateFieldKind: Sendable { case date, time, datetime }
public struct PyreonDateField: View {
  public init(value: Binding<String>, kind: PyreonDateFieldKind, min: String? = nil, max: String? = nil, placeholder: String? = nil) {}
  public var body: some View { EmptyView() }
}
// <Select> — runtime-swift PyreonSelect.swift, exactly: the option is
// Hashable/Identifiable/Codable with an OPTIONAL disabled (TS \`disabled?\`), and
// SelectOption is the alias @pyreon/primitives exports.
public struct PyreonSelectOption: Hashable, Identifiable, Codable {
  public var value: String
  public var label: String
  public var disabled: Bool?
  public var id: String { value }
  public init(value: String, label: String, disabled: Bool? = nil) { self.value = value; self.label = label; self.disabled = disabled }
}
public typealias SelectOption = PyreonSelectOption
public struct PyreonSelect: View {
  public init(selection: Binding<String>, options: [PyreonSelectOption], placeholder: String? = nil) {}
  public var body: some View { EmptyView() }
}
public struct PyreonAudioPlayer: View {
  public init(
    url: URL?,
    autoPlay: Bool = false,
    loop: Bool = false,
    muted: Bool = false,
    volume: Double = 1,
    engine: AudioEngine,
    onStatusChange: ((String) -> Void)? = nil
  ) {}
  public var body: some View { EmptyView() }
}

// PyreonAudioRecorder + the app-supplied engine the emit names.
public protocol RecordingEngine: AnyObject {
  var isAvailable: Bool { get }
  func begin() -> Bool
  func end() -> String?
  func release()
}
public final class AVFoundationRecordingEngine: RecordingEngine {
  public init() {}
  public var isAvailable: Bool { false }
  public func begin() -> Bool { false }
  public func end() -> String? { nil }
  public func release() {}
}
public final class PyreonAudioRecorder {
  public init(engine: RecordingEngine) {}
  public private(set) var recording: Bool = false
  public private(set) var error: String = ""
  public var supported: Bool { false }
  @discardableResult public func start() -> Bool { false }
  public func stop() -> String? { nil }
}

// PyreonCamera + the app-supplied presenter the emit names.
public protocol CameraPresenter: AnyObject {
  var isAvailable: Bool { get }
  func present(_ completion: @escaping (String?) -> Void)
}
public final class UIKitCameraPresenter: CameraPresenter {
  public init() {}
  public var isAvailable: Bool { false }
  public func present(_ completion: @escaping (String?) -> Void) {}
}
public final class PyreonCamera {
  public init(presenter: CameraPresenter) {}
  public func isAvailable() -> Bool { false }
  public func capture() async -> String? { nil }
}

// PyreonSpeech + the app-supplied synthesiser the emit names.
public protocol SpeechSynth: AnyObject {
  var isAvailable: Bool { get }
  func speak(_ text: String)
  func cancel()
}
public final class AVSpeechSynth: SpeechSynth {
  public init() {}
  public var isAvailable: Bool { false }
  public func speak(_ text: String) {}
  public func cancel() {}
}
public final class PyreonSpeech {
  public init(synth: SpeechSynth) {}
  public private(set) var speaking: Bool = false
  public var supported: Bool { false }
  @discardableResult public func speak(_ text: String) -> Bool { false }
  public func stop() {}
}

// PyreonDeviceMotion + the app-supplied sensor source the emit names.
public struct PyreonVec3 {
  public let x: Double
  public let y: Double
  public let z: Double
  public init(x: Double, y: Double, z: Double) { self.x = x; self.y = y; self.z = z }
  public static let zero = PyreonVec3(x: 0, y: 0, z: 0)
}
public protocol MotionSource: AnyObject {
  var isAvailable: Bool { get }
  func begin(_ onSample: @escaping (PyreonVec3, PyreonVec3) -> Void) -> Bool
  func end()
}
public final class CoreMotionSource: MotionSource {
  public init() {}
  public var isAvailable: Bool { false }
  public func begin(_ onSample: @escaping (PyreonVec3, PyreonVec3) -> Void) -> Bool { false }
  public func end() {}
}
public final class PyreonDeviceMotion {
  public init(source: MotionSource) {}
  public private(set) var active: Bool = false
  public private(set) var acceleration: PyreonVec3 = .zero
  public private(set) var rotation: PyreonVec3 = .zero
  public var supported: Bool { false }
  @discardableResult public func start() -> Bool { false }
  public func stop() {}
}

public final class PyreonWakeLock {
  public init(controller: IdleTimerController) {}
  public var active: Bool { false }
  public var supported: Bool { false }
  @discardableResult public func request() -> Bool { false }
  public func release() {}
}
// EnvironmentKey — the emitted <PermissionsProvider> plumbing declares its
// own key + EnvironmentValues extension inline (a co-located runtime should
// not need SwiftUI's environment machinery), so the stub set has to model the
// protocol the emit conforms to.
public protocol EnvironmentKey {
  associatedtype Value
  static var defaultValue: Value { get }
}
public struct EnvironmentValues {
  public subscript<K: EnvironmentKey>(key: K.Type) -> K.Value {
    get { K.defaultValue }
    set {}
  }
  public var colorScheme: ColorScheme = .light
  public var horizontalSizeClass: UserInterfaceSizeClass? = nil
}
@propertyWrapper public struct Environment<Value> {
  public init(_ keyPath: KeyPath<EnvironmentValues, Value>) {}
  public var wrappedValue: Value { fatalError() }
}

// ---- State / Binding ----
@propertyWrapper public struct State<Value> {
  public init(wrappedValue: Value) {}
  // Real SwiftUI's State also has this label; the sync lowering seeds @State in
  // a generated init() via _x = State(initialValue: v). A stub missing it
  // MANUFACTURES a failure exactly as a superset stub masks one.
  public init(initialValue value: Value) {}
  public var wrappedValue: Value { get { fatalError() } nonmutating set {} }
  public var projectedValue: Binding<Value> { fatalError() }
}
@propertyWrapper public struct Binding<Value> {
  public init(get: @escaping () -> Value, set: @escaping (Value) -> Void) {}
  public var wrappedValue: Value { get { fatalError() } nonmutating set {} }
  public var projectedValue: Binding<Value> { self }
}

// ---- Layout containers ----
public enum HorizontalAlignment { case leading, center, trailing }
public enum VerticalAlignment { case top, center, bottom }
public enum Alignment { case center, leading, trailing, top, bottom, topLeading, topTrailing, bottomLeading, bottomTrailing }
// Axis is an ENUM in real SwiftUI (\`case horizontal, vertical\`), with the
// OptionSet \`Axis.Set\` nested inside. The cases are what \`<Field multiline>\`'s
// \`TextField(_:text:axis:)\` passes; the Set is the coolgrid Col fractional-span emit's.
public enum Axis { case horizontal, vertical; public struct Set { public init() {}; public static let horizontal = Set(); public static let vertical = Set() } }
public struct VStack<Content: View>: View {
  public init(alignment: HorizontalAlignment = .center, spacing: Double? = nil, @ViewBuilder content: () -> Content) {}
  public typealias Body = Never
}
public struct HStack<Content: View>: View {
  public init(alignment: VerticalAlignment = .center, spacing: Double? = nil, @ViewBuilder content: () -> Content) {}
  public typealias Body = Never
}
public struct ZStack<Content: View>: View {
  public init(alignment: Alignment = .center, @ViewBuilder content: () -> Content) {}
  public typealias Body = Never
}
public struct Group<Content: View>: View {
  public init(@ViewBuilder content: () -> Content) {}
  public typealias Body = Never
}

// ---- Controls ----
// Both initialisers, because the emit picks between them deliberately:
// \`init(_:)\` for a pure literal (SwiftUI's LocalizedStringKey overload, which
// keeps .strings-table lookup) and \`init(verbatim:)\` for interpolated content
// (a plain String — no locale number formatting). A stub with only one of them
// would fail the emit that uses the other.
public struct Text: View {
  public init(_ s: String) {}
  public init(verbatim: String) {}
  public typealias Body = Never
}
public struct Button<Label: View>: View {
  public init(action: @escaping () -> Void, @ViewBuilder label: () -> Label) {}
  public typealias Body = Never
}
extension Button where Label == Text {
  public init(_ title: String, action: @escaping () -> Void) {}
}
public struct Toggle<Label: View>: View {
  public init(_ title: String, isOn: Binding<Bool>) where Label == Text {}
  public typealias Body = Never
}
public struct TextField: View {
  public init(_ title: String, text: Binding<String>) {}
  // iOS 16 — the \`<Field multiline>\` lowering. Real SwiftUI spells it
  // \`init<S: StringProtocol>(_ title: S, text: Binding<String>, axis: Axis)\`.
  public init(_ title: String, text: Binding<String>, axis: Axis) {}
  public typealias Body = Never
}
// \`<Field kind="password">\`. Real SwiftUI: \`init<S: StringProtocol>(_ title: S,
// text: Binding<String>)\` (no \`axis:\` form — a secure field is single-line).
public struct SecureField: View {
  public init(_ title: String, text: Binding<String>) {}
  public typealias Body = Never
}
public struct ForEach<Data, ID, Content: View>: View {
  public init(_ data: Data, id: KeyPath<Data.Element, ID>, @ViewBuilder content: @escaping (Data.Element) -> Content) where Data: RandomAccessCollection {}
  public typealias Body = Never
}

// ---- Animation / transition / gestures ----
public struct Animation {
  public static let \`default\` = Animation()
  // The four timing-function factories <Transition duration/easing> lowers
  // to — mirrored from real SwiftUI (each takes a labelled duration:).
  public static func linear(duration: Double) -> Animation { Animation() }
  public static func easeIn(duration: Double) -> Animation { Animation() }
  public static func easeOut(duration: Double) -> Animation { Animation() }
  public static func easeInOut(duration: Double) -> Animation { Animation() }
  // <Transition easing="spring">: SwiftUI's duration/bounce spring (iOS 17+).
  public static func spring(duration: Double = 0.5, bounce: Double = 0.0, blendDuration: Double = 0) -> Animation { Animation() }
}
// Mirrors SwiftUI's AnyTransition surface the emit uses. \`asymmetric\` and the
// per-side \`animation(_:)\` were MISSING, so the asymmetric enter/leave emit
// failed this gate while compiling fine against the real SDK — the
// subset-stub-manufactures-failures half of the stub-fidelity rule.
public struct AnyTransition {
  public static let opacity = AnyTransition()
  public static func asymmetric(insertion: AnyTransition, removal: AnyTransition) -> AnyTransition { AnyTransition() }
  public func animation(_ animation: Animation?) -> AnyTransition { self }
  // A <Transition name> now maps to a real transition instead of always
  // fading, so the stub grows the members that emit can produce. Same lesson
  // as the note above: a stub NARROWER than the real SDK rejects correct code.
  public static let scale = AnyTransition()
  public static func move(edge: Edge) -> AnyTransition { AnyTransition() }
  public func combined(with other: AnyTransition) -> AnyTransition { self }
}
public enum Edge {
  case top, bottom, leading, trailing
  // Edge.Set — the first argument of SwiftUI's edge-scoped padding overload,
  // which is what \`paddingX\`/\`paddingY\`/\`marginX\`/\`marginY\` lower to. It was
  // absent, and so was that overload, so the stub accepted strictly LESS than
  // the runtime: every \`.padding(.horizontal, n)\` the emitter has ever produced
  // would have failed this gate, had any fixture exercised one. A stub narrower
  // than the runtime manufactures a bug in correct codegen, which is the mirror
  // of the superset stub that masks a real one.
  public struct Set: OptionSet {
    public let rawValue: Int8
    public init(rawValue: Int8) { self.rawValue = rawValue }
    public static let top = Edge.Set(rawValue: 1)
    public static let leading = Edge.Set(rawValue: 2)
    public static let bottom = Edge.Set(rawValue: 4)
    public static let trailing = Edge.Set(rawValue: 8)
    public static let horizontal = Edge.Set(rawValue: 10)
    public static let vertical = Edge.Set(rawValue: 5)
    public static let all = Edge.Set(rawValue: 15)
  }
}
public protocol Shape {}
public struct Rectangle: Shape { public init() {} }
public struct RoundedRectangle: Shape {
  public init(cornerRadius: Double) {}
  public func stroke(_ color: Color, lineWidth: Double = 1) -> some View { EmptyView() }
}
public struct SpatialTapValue { public var location: CGPoint = CGPoint() }
public struct SpatialTapGesture: Gesture {
  public init(count: Int = 1) {}
  public func onEnded(_ action: @escaping (SpatialTapValue) -> Void) -> SpatialTapGesture { self }
}
public struct GestureMask: OptionSet {
  public let rawValue: UInt32
  public init(rawValue: UInt32) { self.rawValue = rawValue }
  public static let none = GestureMask([])
  public static let gesture = GestureMask(rawValue: 1)
  public static let subviews = GestureMask(rawValue: 2)
  public static let all = GestureMask(rawValue: 3)
}
public protocol Gesture {}
public struct LongPressGesture: Gesture {
  public init(minimumDuration: Double = 0.5) {}
  public func onEnded(_ action: @escaping (Bool) -> Void) -> LongPressGesture { self }
}
// DragGesture — what <Press onSwipeLeft/onSwipeRight> lowers to. The Value
// mirrors the real gesture's \`translation: CGSize\` (width/height Doubles) so
// an emit reading a member DragGesture.Value doesn't have fails typecheck.
public struct DragGesture: Gesture {
  public struct Value { public var translation: CGSize = CGSize(); public var location: CGPoint = CGPoint(); public var startLocation: CGPoint = CGPoint() }
  public init(minimumDistance: Double = 10) {}
  public func onChanged(_ action: @escaping (Value) -> Void) -> DragGesture { self }
  public func onEnded(_ action: @escaping (Value) -> Void) -> DragGesture { self }
}
public struct CGSize { public var width: Double = 0; public var height: Double = 0 }
public struct CGPoint { public var x: Double = 0; public var y: Double = 0 }
// MagnificationGesture — what <PlotChart dataZoom> lowers its pinch to. The
// value is the cumulative scale (CGFloat) since the gesture began.
public struct MagnificationGesture: Gesture {
  public init() {}
  public func onChanged(_ action: @escaping (CGFloat) -> Void) -> MagnificationGesture { self }
  public func onEnded(_ action: @escaping (CGFloat) -> Void) -> MagnificationGesture { self }
}
// Mirrors the real SwiftUI button styles the variant emit can produce.
// Listing exactly these (not an open struct) keeps a wrong style name a
// compile error here rather than a device surprise.
// SwiftUI's ButtonStyle — the custom-style protocol a pressed style lowers
// through (PyreonPressStyle). Real: protocol ButtonStyle { associatedtype Body:
// View; func makeBody(configuration: Configuration) -> Body; typealias
// Configuration = ButtonStyleConfiguration }.
public struct ButtonStyleConfiguration {
  public struct Label: View { public typealias Body = Never }
  public let label: ButtonStyleConfiguration.Label
  public let isPressed: Bool
}
public protocol ButtonStyle {
  associatedtype Body: View
  typealias Configuration = ButtonStyleConfiguration
  @ViewBuilder func makeBody(configuration: Self.Configuration) -> Self.Body
}
// Mirror of @pyreon/native-runtime-swift's PyreonPressStyle.swift.
public struct PyreonPressStyle<Styled: View>: ButtonStyle {
  private let styled: (ButtonStyleConfiguration.Label, Bool) -> Styled
  public init(@ViewBuilder _ styled: @escaping (ButtonStyleConfiguration.Label, Bool) -> Styled) { self.styled = styled }
  public func makeBody(configuration: Configuration) -> some View { styled(configuration.label, configuration.isPressed) }
}
public struct PrimitiveButtonStyleStub {
  public static let plain = PrimitiveButtonStyleStub()
  public static let bordered = PrimitiveButtonStyleStub()
  public static let borderedProminent = PrimitiveButtonStyleStub()
  public static let borderless = PrimitiveButtonStyleStub()
  public static let automatic = PrimitiveButtonStyleStub()
}
// SwiftUI's built-in text-field styles (\`.textFieldStyle(.roundedBorder)\` — the
// default <Field> chrome). Real: \`func textFieldStyle<S: TextFieldStyle>(_:)\`
// with \`.automatic\` / \`.plain\` / \`.roundedBorder\` static members.
public struct TextFieldStyleStub {
  public static let automatic = TextFieldStyleStub()
  public static let plain = TextFieldStyleStub()
  public static let roundedBorder = TextFieldStyleStub()
}
public enum AccessibilityChildBehavior { case contain, combine, ignore }
// UIKit's keyboard types, as SwiftUI's .keyboardType takes them. Listed to
// mirror the real enum rather than widened — the members the emit can produce
// plus the ones a reader would expect beside them.
public enum UIKeyboardType {
  case \`default\`, asciiCapable, numbersAndPunctuation, URL, numberPad, phonePad
  case namePhonePad, emailAddress, decimalPad, twitter, webSearch, asciiCapableNumberPad
}
// Mirrors real SwiftUI's AccessibilityTraits as an OptionSet, not an enum:
// .isHeader is a static member on the type, and the real signature takes the
// set. Listed rather than widened — a stub that is a SUPERSET of the real
// surface masks, and one that is NARROWER manufactures a phantom bug (this one
// was simply absent, so the Heading emit failed the type gate while building
// fine on a device).
// NOTE no backticks anywhere in this file's comments: it is one big TS template
// literal, so a backtick ends the string and the error points at the next word.
public struct AccessibilityTraits: OptionSet {
  public let rawValue: Int
  public init(rawValue: Int) { self.rawValue = rawValue }
  public static let isHeader = AccessibilityTraits(rawValue: 1 << 0)
  public static let isButton = AccessibilityTraits(rawValue: 1 << 1)
  public static let isImage = AccessibilityTraits(rawValue: 1 << 2)
  public static let isSelected = AccessibilityTraits(rawValue: 1 << 3)
  public static let isLink = AccessibilityTraits(rawValue: 1 << 4)
  public static let isSearchField = AccessibilityTraits(rawValue: 1 << 5)
  public static let isModal = AccessibilityTraits(rawValue: 1 << 6)
  public static let isSummaryElement = AccessibilityTraits(rawValue: 1 << 7)
  public static let updatesFrequently = AccessibilityTraits(rawValue: 1 << 8)
  public static let startsMediaSession = AccessibilityTraits(rawValue: 1 << 9)
  public static let allowsDirectInteraction = AccessibilityTraits(rawValue: 1 << 10)
  public static let causesPageTurn = AccessibilityTraits(rawValue: 1 << 11)
  public static let isToggle = AccessibilityTraits(rawValue: 1 << 12)
}

// ---- View modifiers ----
public enum TextTruncationMode { case head, tail, middle }
// The transform props (translateX/translateY/scale/rotate) lower to these.
// Mirrors SwiftUI: the anchor defaults to the centre, offset takes CGFloat
// (so an Int argument fails here, as it does on device), and rotationEffect
// takes an Angle built with .degrees.
public struct UnitPoint { public static let center = UnitPoint() }
public struct Angle {
  public var degrees: Double = 0
  public static func degrees(_ d: Double) -> Angle { Angle(degrees: d) }
}
extension View {
  public func offset(x: CGFloat = 0, y: CGFloat = 0) -> some View { self }
  public func scaleEffect(_ s: CGFloat, anchor: UnitPoint = .center) -> some View { self }
  public func rotationEffect(_ angle: Angle, anchor: UnitPoint = .center) -> some View { self }
}
extension View {
  // CRUX — the EXACT SwiftUI generic constraint. \`value: Any\` would MASK the
  // \`.animation(_:value:)\`-needs-Equatable class (the M2.8 incident). Do not loosen.
  public func animation<V: Equatable>(_ animation: Animation?, value: V) -> some View { self }
  public func transition(_ t: AnyTransition) -> some View { self }
  public func buttonStyle(_ style: PrimitiveButtonStyleStub) -> some View { self }
  public func textFieldStyle(_ style: TextFieldStyleStub) -> some View { self }
  public func buttonStyle<S: ButtonStyle>(_ style: S) -> some View { self }
  public func tint(_ color: Color?) -> some View { self }
  public func accessibilityIdentifier(_ id: String) -> some View { self }
  // The real SwiftUI signature (WritableKeyPath), so a key path the real SDK
  // rejects fails here too — <ColorModeProvider mode> pins the colorScheme key.
  public func environment<V>(_ keyPath: WritableKeyPath<EnvironmentValues, V>, _ value: V) -> some View { self }
  public func accessibilityLabel(_ label: String) -> some View { self }
  public func accessibilityValue(_ value: String) -> some View { self }
  public func accessibilityElement(children: AccessibilityChildBehavior) -> some View { self }
  public func accessibilityAddTraits(_ traits: AccessibilityTraits) -> some View { self }
  public func keyboardType(_ type: UIKeyboardType) -> some View { self }
  public func accessibilityHidden(_ hidden: Bool) -> some View { self }
  public func simultaneousGesture<G: Gesture>(_ gesture: G) -> some View { self }
  public func highPriorityGesture<G: Gesture>(_ gesture: G) -> some View { self }
  public func highPriorityGesture<G: Gesture>(_ gesture: G, including mask: GestureMask) -> some View { self }
  // .gesture / .contentShape(Rectangle()) — the chart-host tap emit (@pyreon/charts native-plugin hosts.ts).
  public func gesture<G: Gesture>(_ gesture: G) -> some View { self }
  public func contentShape<S: Shape>(_ shape: S) -> some View { self }
  public func onSubmit(_ action: @escaping () -> Void) -> some View { self }
  public func font(_ font: Font?) -> some View { self }
  public func opacity(_ opacity: Double) -> some View { self }
  // A <Text truncate> emits .lineLimit(1).truncationMode(.tail). Both are
  // View extensions in real SwiftUI; the stub simply lacked them, which
  // made a CORRECT emit fail the gate -- a stub NARROWER than the runtime
  // manufactures a bug, exactly as a wider one hides one.
  public func lineLimit(_ number: Int?) -> some View { self }
  // iOS 16 — \`<Field multiline lines>\`: exactly \`limit\` rows tall, scrolling past them.
  public func lineLimit(_ limit: Int, reservesSpace: Bool) -> some View { self }
  public func truncationMode(_ mode: TextTruncationMode) -> some View { self }
  // .background(Color(...)) — emitted for any themed backgroundColor
  // (rocketstyle/attrs/styler all reach it). Mirrors SwiftUI's VIEW overload,
  // \`background<V: View>(_:alignment:)\`, which is what a \`Color\` argument
  // binds to since Color is itself a View. Deliberately WITHOUT the alignment
  // parameter: no emit passes one, and a stub that accepts more than the
  // runtime does is how a broken emit slips through — the same trap the
  // lineLimit note above records, in the opposite direction.
  public func background<V: View>(_ background: V) -> some View { self }
  public func overlay<V: View>(_ overlay: V, alignment: Alignment = .center) -> some View { self }
  public func overlay<V: View>(alignment: Alignment = .center, @ViewBuilder content: () -> V) -> some View { self }
  // useHotkey -> .keyboardShortcut on a hidden Button. Mirrors SwiftUI's real
  // signature including the modifiers-defaults-to-command DEFAULT: the emit always
  // passes modifiers explicitly (even an empty set), so the default is never
  // exercised, but a stub that omits it would accept less than the runtime.
  public func keyboardShortcut(_ key: KeyEquivalent, modifiers: EventModifiers = .command) -> some View { self }
  public func padding() -> some View { self }
  public func padding(_ length: Double) -> some View { self }
  // The edge-scoped overload, mirroring SwiftUI including its DEFAULTED edges.
  // \`padding(8)\` still resolves to the Double overload above — a number is not
  // convertible to Edge.Set — so adding the default costs no ambiguity and
  // keeps the stub from being narrower than the real API.
  public func padding(_ edges: Edge.Set = .all, _ length: Double? = nil) -> some View { self }
  // cornerRadius — what \`radius\` lowers to. Also absent, so \`radius\` was another
  // prop whose emit no fixture had ever put through this gate. Mirrors the real
  // signature including \`antialiased\`, which the emit does not pass.
  public func cornerRadius(_ radius: Double, antialiased: Bool = true) -> some View { self }
  public func sheet<C: View>(isPresented: Binding<Bool>, @ViewBuilder content: () -> C) -> some View { self }
  public func disabled(_ disabled: Bool) -> some View { self }
  // labelsHidden — chained on every <Toggle> emit (its label is always "").
  public func labelsHidden() -> some View { self }
  public func navigationBarBackButtonHidden(_ hidden: Bool = true) -> some View { self }
  // PyreonRuntime: a page of the router, which can tell whether another one covers it.
  public func pyreonPage(_ path: String? = nil, in stack: @escaping () -> [String]) -> some View { self }
  // navigationDestination(for:destination:) — the multi-screen router emit's
  // push target. \`D: Hashable\` mirrors SwiftUI's real constraint (route values
  // must be Hashable to key the navigation path); a loose \`D\` would let an
  // emit push a non-Hashable route value and still typecheck.
  public func navigationDestination<D: Hashable, C: View>(
    for data: D.Type,
    @ViewBuilder destination: @escaping (D) -> C
  ) -> some View { self }
  // Pure pass-through modifiers (no load-bearing constraint — they carry faithful
  // ARGUMENT types so a wrong-typed arg is still caught, but always return some View).
  public func bold() -> some View { self }
  public func tracking(_ tracking: Double) -> some View { self }
  public func frame(width: Double? = nil, height: Double? = nil) -> some View { self }
  public func frame(
    minWidth: Double? = nil,
    idealWidth: Double? = nil,
    maxWidth: Double? = nil,
    minHeight: Double? = nil,
    idealHeight: Double? = nil,
    maxHeight: Double? = nil,
    alignment: Alignment = .center
  ) -> some View { self }
  // iOS 17 grid-column primitive: the coolgrid Col fractional span.
  public func containerRelativeFrame(_ axes: Axis.Set, count: Int, span: Int, spacing: Double, alignment: Alignment = .center) -> some View { self }
  public func resizable() -> some View { self }
  public func imageScale(_ scale: ImageScale) -> some View { self }
  // foregroundColor + .task — the showcase-app tier. \`.task\` is the mount-time
  // async hook a useFetch-bearing component's emit attaches (to a stable ZStack
  // host, per the device-found SwiftUI identity rule); its closure is async, so
  // an emit that forgets \`await\` inside it fails here rather than on-device.
  public func foregroundColor(_ color: Color?) -> some View { self }
  public func task(priority: TaskPriority = .userInitiated, _ action: @escaping () async -> Void) -> some View { self }
  // The id-keyed overload — SwiftUI cancels and RESTARTS the task when the
  // id changes, which is what useDebouncedValue's lowering rides on. Without
  // it the stub matched the un-keyed overload and reported "extra trailing
  // closure", rejecting a correct emit.
  public func task<T: Equatable>(id: T, priority: TaskPriority = .userInitiated, _ action: @escaping () async -> Void) -> some View { self }
  public func allowsHitTesting(_ enabled: Bool) -> some View { self }
  public func scaledToFit() -> some View { self }
  // scaledToFill was MISSING while its sibling scaledToFit was present, so the
  // gate rejected the DEFAULT <Image> emit. ImageProps.fit defaults to "cover",
  // which lowers to .scaledToFill(), meaning every plain <Image src alt /> --
  // the most common usage of a canonical primitive -- failed the required Swift
  // gate on valid SwiftUI. Only fit="contain" (scaledToFit) and fit="none" (no
  // modifier) got through. Same SUBSET-stub defect as the PyreonI18n stub (now in @pyreon/i18n's plugin), found
  // the same way: Kotlin accepted the identical source.
  public func scaledToFill() -> some View { self }
  public func clipped() -> some View { self }
  public func onAppear(_ action: (() -> Void)? = nil) -> some View { self }
  // iOS 17 forms — the zero-argument action, and the (old, new) pair.
  public func onChange<V: Equatable>(of value: V, initial: Bool = false, _ action: @escaping () -> Void) -> some View { self }
  public func onChange<V: Equatable>(of value: V, initial: Bool = false, _ action: @escaping (V, V) -> Void) -> some View { self }
  public func onDisappear(_ action: (() -> Void)? = nil) -> some View { self }
}
public enum ImageScale { case small, medium, large }

// ---- PyreonRuntime ----
// Mirrors PyreonHaptics.swift EXACTLY. The stub carried only impact, so
// correct emits calling notification / selection were rejected by the type
// gate — a stub NARROWER than reality fails working code, the mirror of the
// superset-stub trap and just as costly.
public struct PyreonHaptics {
  public init() {}
  public func impact(_ style: String) {}
  public func notification(_ type: String) {}
  public func selection() {}
}
// PyreonWebSocket + PyreonGeolocation — both were emit-referenced with NO
// Swift stub, so a useWebSocket / useGeolocation app could not be type-checked
// at all. Mirrored from the real runtime surfaces: every reactive field is
// private(set) there, and the URL-taking connect uses the 'to:' label.
// Only the members the EMIT can produce are declared — a stub is a mirror of
// what is used, never a convenience superset.
public struct PyreonMapCamera: Sendable, Equatable {
  public let latitude: Double
  public let longitude: Double
  public let zoom: Double
  public init(latitude: Double, longitude: Double, zoom: Double) {
    self.latitude = latitude; self.longitude = longitude; self.zoom = zoom
  }
}
public struct PyreonMapMarker: Sendable, Equatable {
  public let id: String
  public let latitude: Double
  public let longitude: Double
  public let title: String?
  public init(id: String, latitude: Double, longitude: Double, title: String? = nil) {
    self.id = id; self.latitude = latitude; self.longitude = longitude; self.title = title
  }
}
public final class PyreonMapState {
  public private(set) var camera: PyreonMapCamera
  public private(set) var markers: [PyreonMapMarker]
  public private(set) var selectedMarkerId: String?
  public init(
    camera: PyreonMapCamera = PyreonMapCamera(latitude: 0, longitude: 0, zoom: 1),
    markers: [PyreonMapMarker] = []
  ) {
    self.camera = camera; self.markers = markers
  }
  public var selectedMarker: PyreonMapMarker? { nil }
  public func setCamera(_ camera: PyreonMapCamera) {}
  public func moveTo(latitude: Double, longitude: Double, zoom: Double? = nil) {}
  public func setMarkers(_ markers: [PyreonMapMarker]) {}
  public func addMarker(_ marker: PyreonMapMarker) {}
  public func removeMarker(id: String) {}
  public func selectMarker(_ id: String?) {}
}
// <MapView map={map}> (@pyreon/hooks) — the SwiftUI Map bound to a PyreonMapState.
public struct PyreonMapView: View {
  public init(state: PyreonMapState) {}
  public var body: some View { EmptyView() }
}
public struct PyreonProduct: Sendable, Equatable {
  public let id: String
  public let displayName: String
  public let price: String
  public init(id: String, displayName: String, price: String) {
    self.id = id; self.displayName = displayName; self.price = price
  }
}
public final class PyreonPurchase {
  public let productId: String
  init(productId: String) { self.productId = productId }
}
public final class PyreonRestore { init() {} }
public final class PyreonProductsLoad { init() {} }
public struct PyreonPaymentActions {
  public let purchase: (PyreonPurchase) -> Void
  public let restore: (PyreonRestore) -> Void
  public init(purchase: @escaping (PyreonPurchase) -> Void, restore: @escaping (PyreonRestore) -> Void) {
    self.purchase = purchase; self.restore = restore
  }
}
public final class PyreonPayments {
  public private(set) var products: [PyreonProduct] = []
  public private(set) var ownedProductIds: Set<String> = []
  public private(set) var purchasing: String?
  public private(set) var error: Error?
  public init() {}
  public func owns(_ productId: String) -> Bool { false }
  public func connect(register: () -> PyreonPaymentActions) {}
  public func productsStarted() -> PyreonProductsLoad { PyreonProductsLoad() }
  public func productsLoaded(_ load: PyreonProductsLoad, _ products: [PyreonProduct]) {}
  public func productsFailed(_ load: PyreonProductsLoad, _ failure: Error) {}
  public func productsFailed(_ load: PyreonProductsLoad, _ message: String) {}
  @discardableResult public func purchaseStarted(_ productId: String) -> PyreonPurchase { PyreonPurchase(productId: productId) }
  public func purchaseSucceeded(_ purchase: PyreonPurchase) {}
  public func purchaseFailed(_ purchase: PyreonPurchase, _ failure: Error) {}
  public func purchaseFailed(_ purchase: PyreonPurchase, _ message: String) {}
  public func restoreStarted() -> PyreonRestore { PyreonRestore() }
  public func restored(_ restore: PyreonRestore, _ productIds: [String]) {}
  public func restoreFailed(_ restore: PyreonRestore, _ failure: Error) {}
  public func restoreFailed(_ restore: PyreonRestore, _ message: String) {}
  public func entitled(_ productIds: [String]) {}
  public func purchase(_ productId: String) {}
  public func restore() {}
  public func connectStore(_ productIds: [String]) {}
}
public protocol PyreonTaskRunner {
  func runSoon(_ work: @escaping () -> Void) -> () -> Void
  func every(_ seconds: Double, _ work: @escaping () -> Void) -> () -> Void
}
public struct PyreonMainQueueTaskRunner: PyreonTaskRunner {
  public init() {}
  public func runSoon(_ work: @escaping () -> Void) -> () -> Void { {} }
  public func every(_ seconds: Double, _ work: @escaping () -> Void) -> () -> Void { {} }
}
public final class PyreonBackgroundTasks {
  public static let minimumPeriodicMinutes = 15
  public private(set) var runs: Int = 0
  public private(set) var lastRun: String = ""
  public private(set) var scheduled: Set<String> = []
  public init(runner: PyreonTaskRunner = PyreonMainQueueTaskRunner()) {}
  public func isScheduled(_ name: String) -> Bool { false }
  public func schedule(_ name: String, _ run: @escaping () -> Void) {}
  public func schedulePeriodic(_ name: String, _ everyMinutes: Int, _ run: @escaping () -> Void) {}
  public func cancel(_ name: String) {}
  public func stop() {}
}
public struct PyreonPushNotification: Sendable, Equatable {
  public let title: String?
  public let body: String?
  public let data: [String: String]
  public init(title: String? = nil, body: String? = nil, data: [String: String] = [:]) {
    self.title = title; self.body = body; self.data = data
  }
}
public final class PyreonPushNotifications {
  public private(set) var token: String?
  public private(set) var lastNotification: PyreonPushNotification?
  public private(set) var notifications: [PyreonPushNotification] = []
  public private(set) var isAuthorized: Bool = false
  public private(set) var error: Error?
  public init() {}
  public var isRegistered: Bool { false }
  public func start() {}
  public func stop() {}
}
public struct PyreonVideoPlayer: View {
  public init(url: URL?, autoPlay: Bool = false, loop: Bool = false, muted: Bool = false, controls: Bool = true, onStatusChange: ((String) -> Void)? = nil) {}
  public var body: some View { EmptyView() }
}
public final class PyreonWebSocket {
  public private(set) var lastMessage: String?
  public private(set) var messages: [String] = []
  public private(set) var isConnected: Bool = false
  public private(set) var error: Error?
  public var isOpen: Bool { false }
  public init() {}
  public func connect(to url: URL) {}
  public func send(_ text: String) {}
  public func close() {}
}
public final class PyreonGeolocation {
  public private(set) var latitude: Double?
  public private(set) var longitude: Double?
  public private(set) var accuracy: Double?
  public private(set) var isAuthorized: Bool = false
  public private(set) var error: Error?
  public var isTracking: Bool { false }
  public init() {}
  public func start() {}
  public func stop() {}
}
public final class PyreonClipboard {
  public private(set) var copied: Bool = false
  public private(set) var text: String = ""
  public init() {}
  public func copy(_ text: String) {}
  public func reset() {}
}
// Mirrors PyreonShare.swift EXACTLY — the stub carried only url, so
// share.text(...), share.textUrl(...) and share.canShare() were all rejected
// despite existing on the real runtime.
public struct PyreonShare {
  public init() {}
  public func text(_ t: String) {}
  public func url(_ u: String) {}
  public func textUrl(_ t: String, _ u: String) {}
  public func canShare() -> Bool { true }
}
public struct PyreonOpenUrlOptions { public init(schemes: [String]? = nil) {} }
public struct PyreonLinking {
  public init() {}
  public func openUrl(_ u: String) {}
  public func openUrl(_ u: String, _ o: PyreonOpenUrlOptions) {}
}
// Mirrors PyreonNotifications.swift EXACTLY — the stub carried only notify,
// so requestPermission (which the real runtime has, and which the web hook
// exposes for prompting ahead of time) was rejected by the type gate.
public struct PyreonNotifications {
  public init() {}
  public func requestPermission() {}
  public func notify(_ title: String, _ body: String) {}
}
// M3.5: authenticate is ASYNC — awaited inside a Task { … } (the M4.5 lowering).
public struct PyreonBiometrics {
  public init() {}
  public func authenticate(_ reason: String) async -> Bool { false }
  public func isAvailable() -> Bool { false }
}
// M3.4 photo picker. Mirrors PyreonImagePicker.swift's surface EXACTLY: pick()
// is async and returns an OPTIONAL String (nil = cancelled), so an emit that
// forgot the optionality (e.g. comparing the result to a bare String) fails
// here rather than on the device gate.
public struct PyreonImagePicker { public init() {}; public func pick() async -> String? { nil }; public func isAvailable() -> Bool { true } }
// M3.8 document picker. Same async optional-String surface as the image picker
// (nil = cancelled) — an emit that drops the optionality fails here.
public struct PyreonFilePicker { public init() {}; public func pick(_ accept: [String] = []) async -> String? { nil }; public func isAvailable() -> Bool { true } }
// AppStorage - SwiftUI's own wrapper, which a persisted signal (\`useStorage\`) emits for SCALAR
// values (a struct value routes to the library's own PyreonAppStorage instead). Stripped
// along with \`import SwiftUI\`, so without this the whole scalar path was
// UNGATED. Mirrors SwiftUI's REAL constrained overloads rather than a loose
// generic: a permissive \`<Value>\` would MASK an emit that ever sent an
// unsupported type to @AppStorage, which is exactly what the gate is for.
@propertyWrapper public struct AppStorage<Value> {
  private let _key: String
  public var wrappedValue: Value { get { fatalError() } nonmutating set {} }
}
extension AppStorage where Value == String {
  public init(wrappedValue: Value, _ key: String) { self._key = key }
}
extension AppStorage where Value == Int {
  public init(wrappedValue: Value, _ key: String) { self._key = key }
}
extension AppStorage where Value == Double {
  public init(wrappedValue: Value, _ key: String) { self._key = key }
}
extension AppStorage where Value == Bool {
  public init(wrappedValue: Value, _ key: String) { self._key = key }
}
// PyreonNetworkStatus — mirror of @pyreon/native-runtime-swift's
// PyreonNetworkStatus.swift surface the emit touches: the no-arg constructor
// plus the isOnline Bool read (bare, since the real type is @Observable).
// The @Observable macro drives runtime reactivity, NOT the type-level compile,
// so a plain class type-checks an @State PyreonNetworkStatus + net.isOnline
// identically. useOnline() returns a web ACCESSOR read as net() — the emit
// lowers that call to this net.isOnline Bool read.
// start()/stop() joined the mirrored surface when the emit gained the
// .onAppear/.onDisappear start/stop harness — the NWPathMonitor behind them
// existed from inception with nothing calling it, so useOnline() on iOS was
// frozen at true forever (2026-08-04).
public final class PyreonNetworkStatus {
  public private(set) var isOnline: Bool
  public init(isOnline: Bool = true) { self.isOnline = isOnline }
  public func start() {}
  public func stop() {}
}
// PyreonAppState — mirror of @pyreon/native-runtime-swift's PyreonAppState.swift
// surface the emit touches: the no-arg constructor + the phase String read
// (bare, since the real type is @Observable — the macro drives runtime
// reactivity, not the type-level compile). useAppState() returns a web
// ACCESSOR read as state(); the emit lowers that call to state.phase.
public final class PyreonAppState {
  public private(set) var phase: String
  public private(set) var wasBackgrounded: Bool = false
  public var visibility: String { phase == "background" ? "hidden" : "visible" }
  public func start() {}
  public func stop() {}
  public init(phase: String = "active") { self.phase = phase }
}
// PyreonReducedMotion — mirror of the runtime surface the emit touches: the no-arg constructor, the enabled
// Bool read (bare — the real type is @Observable) and the start/stop lifecycle. useReducedMotion() returns a web
// ACCESSOR read as motion(); the emit lowers that call to motion.enabled.
public final class PyreonReducedMotion {
  public private(set) var enabled: Bool
  public func start() {}
  public func stop() {}
  public var isMonitoring: Bool { false }
  public static func systemValue() -> Bool { false }
  public func update(_ enabled: Bool) {}
  public init(enabled: Bool? = nil) { self.enabled = enabled ?? false }
}
// PyreonCrashReporter — mirror of the runtime-swift surface the emit touches:
// no-arg init, start(), the lastCrash/hadCrash reads (bare — the real type is
// @Observable), and recordError/breadcrumb/clear methods.
public final class PyreonCrashReporter {
  public private(set) var lastCrash: String = ""
  public private(set) var hadCrash: Bool = false
  public init() {}
  public func start() {}
  public func recordError(_ message: String) {}
  public func breadcrumb(_ message: String) {}
  public func clear() {}
}
public struct PyreonLink<Label: View>: View {
  public init(_ to: String, @ViewBuilder label: () -> Label) {}
  public typealias Body = Never
}
// PyreonGesture + its payloads — mirror of runtime-swift PyreonGesture.swift
// (the <Gesture> primitive). Field names and types are the contract the emit
// reads (e.dx, e.scale, e.phase), so they are listed exactly.
public struct PyreonPanEvent: Equatable {
  public let dx: Double
  public let dy: Double
  public let x: Double
  public let y: Double
  public let phase: String
}
public struct PyreonPinchEvent: Equatable {
  public let scale: Double
  public let centerX: Double
  public let centerY: Double
  public let phase: String
}
public struct PyreonRotateEvent: Equatable {
  public let degrees: Double
  public let phase: String
}
// PyreonCanvas + shapes — mirror of runtime-swift PyreonCanvas.swift (the
// <Canvas> primitive). Path stands in for SwiftUI's Path: the emit only ever
// hands one from a PyreonCanvasPath builder straight to PyreonShape.
public struct Path { public init() {} }
public enum PyreonCanvasPath {
  public static func rect(x: Double, y: Double, width: Double, height: Double, radius: Double) -> Path { Path() }
  public static func circle(cx: Double, cy: Double, r: Double) -> Path { Path() }
  public static func line(x1: Double, y1: Double, x2: Double, y2: Double) -> Path { Path() }
  public static func svg(_ d: String) -> Path { Path() }
}
public struct PyreonShape: View {
  public init(_ path: Path, fill: Color?, stroke: Color?, lineWidth: Double) {}
  public var body: some View { EmptyView() }
}
public struct PyreonCanvas<Content: View>: View {
  public init(width: Double, height: Double, @ViewBuilder content: () -> Content) {}
  public var body: some View { EmptyView() }
}
public struct PyreonCanvasText<Content: View>: View {
  public init(x: Double, y: Double, size: Double, color: Color, @ViewBuilder content: () -> Content) {}
  public var body: some View { EmptyView() }
}
public struct PyreonGesture<Content: View>: View {
  public init(
    onPan: ((PyreonPanEvent) -> Void)? = nil,
    onPinch: ((PyreonPinchEvent) -> Void)? = nil,
    onRotate: ((PyreonRotateEvent) -> Void)? = nil,
    @ViewBuilder content: () -> Content
  ) {}
  public var body: some View { EmptyView() }
}
// <Tabs> / <Split> — mirror router-swift's PyreonNavigation.swift signatures exactly.
public struct PyreonTabItem<Value: Hashable>: Identifiable {
  public let value: Value
  public var id: Value { value }
  public init(value: Value, label: String, systemImage: String? = nil) { self.value = value }
}
public struct PyreonTabs<Value: Hashable, Content: View>: View {
  public init(selection: Binding<Value>, items: [PyreonTabItem<Value>], @ViewBuilder content: @escaping (Value) -> Content) {}
  public typealias Body = Never
}
public struct PyreonSplit<Sidebar: View, Detail: View>: View {
  public init(showDetail: Bool, onBack: @escaping () -> Void, @ViewBuilder sidebar: () -> Sidebar, @ViewBuilder detail: () -> Detail) {}
  public typealias Body = Never
}
// Tab-bar router (#4060) — mirror PyreonNavigation.swift's router-bound tabs.
public struct PyreonRouterTabs<Content: View>: View {
  public init(router: PyreonRouter, items: [PyreonTabItem<String>], @ViewBuilder content: @escaping (String) -> Content) {}
  public typealias Body = Never
}
public struct PyreonTabStack<Content: View>: View {
  public init(router: PyreonRouter, tab: String, @ViewBuilder content: @escaping () -> Content) {}
  public typealias Body = Never
}
public enum PyreonJSON {
  public static func encode<T>(_ value: T) -> String { "" }
  // JSON.stringify(x) lowers here. Encodable, as in the runtime.
  public static func stringify<T: Encodable>(_ value: T) -> String { "" }
  // stringify's bytes, throwing when the value's encode does (PyreonStorage's writes).
  public static func serialize<T: Encodable>(_ value: T) throws -> String { "" }
  // JSON.parse(s) lowers here — Decodable, and THROWS, as in the runtime.
  public static func parse<T: Decodable>(_ type: T.Type, _ text: String) throws -> T { fatalError() }
  // Every emitted decode of a fetch / query / stream body (keeps each object's key order).
  public static func decoder(for data: Data) -> JSONDecoder { JSONDecoder() }
  public static func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T { fatalError() }
}
// PyreonSchema — copied VERBATIM from runtime-swift's PyreonSchema.swift
// (schema-stub-parity.test.ts asserts it byte-for-byte). Every emitted schema
// throws / returns these; they live in the runtime so two schema-bearing
// files in one target cannot both declare them.
public enum PyreonSchemaError: Error, LocalizedError, CustomStringConvertible {
    /// The key is absent (or holds \`undefined\`) where the field requires a value. \`nullable\`: the field is
    /// \`.nullable()\`, which accepts a \`null\` and still requires the key, the most common surprise.
    case missing(field: String, expected: String, nullable: Bool = false)
    /// The key holds a value of the wrong type (a \`null\` included, for a field that accepts none).
    case wrongType(field: String, expected: String)
    case constraintViolation(field: String, rule: String)
    case unknown

    /// The failure of reading \`field\` from \`input\`: \`missing\` when there is no value at all, else \`wrongType\`.
    public static func failedRead(_ input: [String: Any], _ field: String, expected: String) -> PyreonSchemaError {
        let raw = input[field]
        return raw == nil || raw is PyreonUndefined ? .missing(field: field, expected: expected) : .wrongType(field: field, expected: expected)
    }

    /// The same text Kotlin's PyreonSchemaError carries as its message, so a caught Pet.parse(x) failure
    /// reads identically on both targets (e.message in the shared source).
    public var errorDescription: String? {
        switch self {
        case let .missing(field, expected, nullable):
            if nullable {
                return "Field '\\(field)' is missing (expected \\(expected) or null): .nullable() accepts null but still requires the key; use .nullish() to also accept it absent"
            }
            return "Field '\\(field)' is missing (expected \\(expected))"
        case let .wrongType(field, expected):
            return "Field '\\(field)' has the wrong type (expected \\(expected))"
        case let .constraintViolation(field, rule):
            return "Field '\\(field)' violated constraint '\\(rule)'"
        case .unknown:
            return "Schema validation failed"
        }
    }

    public var description: String { errorDescription ?? "Schema validation failed" }
}
public struct PyreonParseResult<T> {
    public let success: Bool
    public let data: T?

    public init(success: Bool, data: T?) {
        self.success = success
        self.data = data
    }
}
// The libraries' own result shapes — copied VERBATIM from PyreonSchema.swift (schema-stub-parity.test.ts).
/// One \`@pyreon/validate\` issue: the message and the key path (\`["address", "city"]\`).
public struct PyreonValidateIssue: Codable, Equatable {
    public let message: String
    public let path: [String]
    public init(message: String, path: [String]) {
        self.message = message
        self.path = path
    }
}

/// \`@pyreon/validate\`'s \`{ ok, value } | { ok: false, issues }\`.
public struct PyreonValidateResult<T> {
    public let ok: Bool
    public let value: T!
    public let issues: [PyreonValidateIssue]
    public init(ok: Bool, value: T?, issues: [PyreonValidateIssue]) {
        self.ok = ok
        self.value = value
        self.issues = issues
    }
}

/// One \`@pyreon/validation\` adapter issue: the message and a dot-separated path (\`"address.city"\`).
public struct PyreonValidationIssue: Codable, Equatable {
    public let path: String
    public let message: String
    public init(path: String, message: String) {
        self.path = path
        self.message = message
    }
}

/// A \`@pyreon/validation\` adapter's \`parse\` result: \`{ ok, value } | { ok: false, issues }\`.
public struct PyreonValidationResult<T> {
    public let ok: Bool
    public let value: T!
    public let issues: [PyreonValidationIssue]
    public init(ok: Bool, value: T?, issues: [PyreonValidationIssue]) {
        self.ok = ok
        self.value = value
        self.issues = issues
    }
}

/// The failing field of a native schema error (\`""\` when it names none).
func pyreonIssueField(_ e: Error) -> String {
    switch e as? PyreonSchemaError {
    case let .missing(field, _, _)?: return field
    case let .wrongType(field, _)?: return field
    case let .constraintViolation(field, _)?: return field
    default: return ""
    }
}

func pyreonIssueMessage(_ e: Error) -> String {
    (e as? LocalizedError)?.errorDescription ?? String(describing: e)
}

/// Run a native schema \`parse\` and report it as \`@pyreon/validate\` does: never throwing.
public func pyreonValidateResult<T>(_ parse: () throws -> T) -> PyreonValidateResult<T> {
    do {
        return PyreonValidateResult(ok: true, value: try parse(), issues: [])
    } catch {
        let field = pyreonIssueField(error)
        let path = field.isEmpty ? [] : field.split(separator: ".").map(String.init)
        return PyreonValidateResult(ok: false, value: nil, issues: [PyreonValidateIssue(message: pyreonIssueMessage(error), path: path)])
    }
}

/// Run a native schema \`parse\` and report it as a \`@pyreon/validation\` adapter's \`parse\` does: never throwing.
public func pyreonValidationResult<T>(_ parse: () throws -> T) -> PyreonValidationResult<T> {
    do {
        return PyreonValidationResult(ok: true, value: try parse(), issues: [])
    } catch {
        return PyreonValidationResult(ok: false, value: nil, issues: [PyreonValidationIssue(path: pyreonIssueField(error), message: pyreonIssueMessage(error))])
    }
}

// Signatures mirror PyreonSchema.swift (schema-stub-parity.test.ts checks them).
public func pyreonSchemaInput<T: Encodable>(_ value: T) -> [String: Any] { [:] }
public func pyreonSchemaInput(_ value: [String: Any]) -> [String: Any] { value }
public func pyreonSchemaValue<T: Encodable>(_ value: T) -> Any { value }
// Copied VERBATIM from PyreonSchema.swift (schema-stub-parity.test.ts): a typed argument's per-property nil rules.
public final class PyreonSchemaNils {
    public let absent: Set<String>
    public let nulls: Set<String>
    public let nested: [String: PyreonSchemaNils]
    public let each: PyreonSchemaNils?
    public let nilValues: String?

    public init(absent: Set<String> = [], nulls: Set<String> = [], nested: [String: PyreonSchemaNils] = [:], each: PyreonSchemaNils? = nil, nilValues: String? = nil) {
        self.absent = absent
        self.nulls = nulls
        self.nested = nested
        self.each = each
        self.nilValues = nilValues
    }

    /// \`value\` (a converted typed value) with each nil property resolved.
    public func apply(_ value: Any) -> Any {
        if let list = value as? [Any] { return list.map(apply) }
        guard var object = value as? [String: Any] else { return value }
        if let each { object = object.mapValues(each.apply) }
        if let nilValues {
            for (key, v) in object where v is NSNull || v is PyreonTypedNil {
                object[key] = pyreonSchemaNilValue(nilValues)
            }
        }
        for key in absent where object[key] is PyreonTypedNil { object.removeValue(forKey: key) }
        for key in nulls where object[key] is PyreonTypedNil { object[key] = NSNull() }
        for (key, rules) in nested {
            if let inner = object[key] { object[key] = rules.apply(inner) }
        }
        return object
    }
}
public func pyreonSchemaNilValue(_ rule: String) -> Any {
    rule == "null" ? NSNull() : PyreonUndefined()
}
public func pyreonSchemaInput<T: Encodable>(_ value: T, nils: PyreonSchemaNils) -> [String: Any] { [:] }
public func pyreonSchemaValue<T: Encodable>(_ value: T, nils: PyreonSchemaNils) -> Any { value }
public func pyreonSchemaWithUndefined(_ object: [String: Any?], _ keys: Set<String>) -> [String: Any] {
    var out: [String: Any] = [:]
    for (key, value) in object {
        if let value { out[key] = value } else { out[key] = keys.contains(key) ? PyreonUndefined() : NSNull() }
    }
    return out
}
public func pyreonSchemaSpread(_ parts: [Any]) -> [String: Any] {
    var out: [String: Any] = [:]
    for part in parts {
        guard let object = part as? [String: Any] else { continue }
        for (key, value) in object { out[key] = value }
    }
    return out
}
public func pyreonSchemaUntyped(_ value: Any) -> Any {
    pyreonSchemaOptional(value) ?? PyreonUndefined()
}
public func pyreonSchemaObject(_ input: [String: Any]?) throws -> [String: Any] {
    guard let input else { throw PyreonSchemaError.wrongType(field: "", expected: "object") }
    return input
}
public func pyreonSchemaOptional(_ value: Any) -> Any? {
    let mirror = Mirror(reflecting: value)
    guard mirror.displayStyle == .optional else { return value }
    return mirror.children.first.flatMap { pyreonSchemaOptional($0.value) }
}
public func pyreonSchemaSettled(_ value: Any) -> Any {
    if let list = value as? [Any] { return list.map(pyreonSchemaSettled) }
    guard let object = value as? [String: Any] else { return value }
    var out: [String: Any] = [:]
    for (key, v) in object where !(v is PyreonTypedNil) { out[key] = pyreonSchemaSettled(v) }
    return out
}
// Copied VERBATIM from PyreonSchema.swift (schema-stub-parity.test.ts): every optional field read calls these.
public struct PyreonTypedNil {
    public init() {}
}
public struct PyreonUndefined {
    public init() {}
}
public func pyreonSchemaAbsent(_ input: [String: Any], _ key: String) -> Bool {
    guard let raw = input[key] else { return true }
    return raw is PyreonUndefined
}
public func pyreonSchemaPresent(_ input: [String: Any], _ key: String, acceptsNull: Bool) -> Any? {
    guard let raw = input[key], !(raw is PyreonUndefined) else { return nil }
    return acceptsNull && raw is NSNull ? nil : raw
}
public func pyreonSchemaIsNull(_ value: Any) -> Bool {
    value is NSNull
}
// Mirror of PyreonWebView.swift's public surface, parameter ORDER included —
// Swift labels are positional, so a stub that reorders them accepts a call
// the real runtime rejects.
public enum PyreonWebViewGrow { case vertical, horizontal, both }
public struct PyreonWebViewDownload: Sendable, Equatable {
  public let url: String
  public let filename: String
  public let mimeType: String
  public init(url: String, filename: String, mimeType: String) { self.url = url; self.filename = filename; self.mimeType = mimeType }
}
public struct PyreonWebView: View {
  public init(html: String? = nil, src: String? = nil, data: String? = nil, onMessage: ((String) -> Void)? = nil, domStorage: Bool = true, grow: PyreonWebViewGrow? = nil, onDownload: ((PyreonWebViewDownload) -> Void)? = nil, saveDownloads: Bool = true, onLoad: (() -> Void)? = nil, onError: ((PyreonWebViewError) -> Void)? = nil, reloadKey: String? = nil, backNavigation: Bool = false, onDownloadError: ((PyreonWebViewDownloadError) -> Void)? = nil) {}
  public typealias Body = Never
}
public struct PyreonWebViewError: Equatable, Sendable {
  public let kind: String
  public let code: Int
  public let description: String
  public let url: String
  public init(kind: String, code: Int, description: String, url: String) { self.kind = kind; self.code = code; self.description = description; self.url = url }
}
public typealias WebViewError = PyreonWebViewError
public struct PyreonWebViewDownloadError: Equatable, Sendable {
  public let url: String
  public let filename: String
  public let message: String
  public let reason: String
  public init(url: String, filename: String, message: String, reason: String) { self.url = url; self.filename = filename; self.message = message; self.reason = reason }
}
public typealias WebViewDownloadError = PyreonWebViewDownloadError

// ---- PyreonRouter (the router-swift module surface the emit imports) ----
// router-hooks emit: @Environment(\\.pyreonRouter) var pyreonRouter: PyreonRouter?
// + useNavigate(router:) -> (String) -> Void + useParams(router:) ->
// [String: String]. Signatures mirror packages/native/router-swift exactly.
public struct PyreonRouterTab {
  public let name: String
  public let root: String
  public init(name: String, root: String) { self.name = name; self.root = root }
}
public final class PyreonRouter {
  // The labels the emit writes, in the real init's order: tabs (#4060), then the global guards and hooks.
  public init(
    tabs: [PyreonRouterTab] = [], beforeEach: [(String) -> Bool] = [], afterEach: [(String) -> Void] = []
  ) {}
  // Static pattern matcher the multi-screen emit calls to resolve a pushed
  // path. Returns the captured params, or nil when the pattern does not match —
  // keeping the OPTIONAL return is load-bearing: an emit that forgets to unwrap
  // it must fail here, not silently on-device.
  public static func matchPath(_ path: String, _ pattern: String) -> [String: String]? { nil }
  public static func canonicalPath(_ url: String) -> String { url }
  public func replace(_ path: String) {}
  public func back() {}
  // Global guards, mirroring the real PyreonRouter (host code may append to them).
  public var beforeEachGuards: [(String) -> Bool] = []
  // The root page behind the global guards: what the root view and the pushed screens read.
  public func rootRefused(_ tab: String? = nil) -> Bool { false }
  public var canGoBack: Bool { false }
  // The pages of the stack, and of one tab: what pyreonPage(in:) compares a page with.
  public var path: [String] { [] }
  public func tabPath(_ name: String) -> [String] { [] }
  public var afterEachHooks: [(String) -> Void] = []
  // Search parameters, mirroring the real PyreonRouter. useUrlState lowers to
  // a value type over these two, so a stub missing them would reject a correct
  // emit — the subset-stub failure, which manufactures bugs exactly as a
  // superset stub masks them.
  public var query: [String: String] { [:] }
  public func setQueryParam(_ key: String, _ value: String?) {}
}
extension EnvironmentValues {
  public var pyreonRouter: PyreonRouter? { get { nil } set {} }
}
public func useNavigate(router: PyreonRouter?) -> (String) -> Void { { _ in } }
public func useParams(router: PyreonRouter?) -> [String: String] { [:] }
// useRouter() — mirrors Hooks.swift's PyreonRouterHandle (push / replace / back / forward).
public struct PyreonRouterHandle {
  public func push(_ path: String) {}
  public func replace(_ path: String) {}
  public func back() {}
  public func forward() {}
}
public func useRouter(router: PyreonRouter?) -> PyreonRouterHandle { PyreonRouterHandle() }
// THIRD subset-stub instance. router-swift's Hooks.swift declares three public
// hooks; the stub had two, so \`const d = useLoaderData<U>()\` — a shipped
// Phase-B6 feature — failed the required gate with "cannot find 'useLoaderData'
// in scope" on a perfectly valid emit. Kotlin passed, the same diagnostic that
// found the other two. The parity test below now enforces the whole SET rather
// than waiting for a fourth to be discovered by hand.
public func useLoaderData<T>(router: PyreonRouter?) -> T? { nil }
// A FOURTH: router-swift's PyreonRouteLoader (the host a loader-bearing route's
// component is wrapped in) was never stubbed, because no example had a route
// loader until the router demo gained one. Mirrors RouteLoader.swift's init.
@available(iOS 17.0, macOS 14.0, *)
public struct PyreonRouteLoader<Content: View>: View {
    public init(path: String, load: @escaping () -> Any, @ViewBuilder content: @escaping () -> Content) {}
    public var body: some View { EmptyView() }
}
// BEGIN runtime mirror: native/router-swift/Sources/PyreonRouter/PyreonUrlState.swift
@available(iOS 17.0, macOS 14.0, *)
public struct PyreonUrlState {
    // Optional because the environment router is: a component rendered outside
    // a RouterProvider must degrade to the default rather than crash, which is
    // the same choice useNavigate/useParams make.
    let router: PyreonRouter?
    let key: String
    let defaultValue: String
    public init(router: PyreonRouter?, key: String, defaultValue: String) {
        self.router = router
        self.key = key
        self.defaultValue = defaultValue
    }
    public func callAsFunction() -> String { router?.query[key] ?? defaultValue }
    public func set(_ value: String) { router?.setQueryParam(key, value) }
    public func clear() { router?.setQueryParam(key, nil) }
}

/// JS \`ToNumber(String)\`, reproduced.
///
/// A URL carries text, so a number-valued \`useUrlState\` has to decode it — and
/// the web decodes with \`+raw\` (\`inferSerializer\`, url-state/src/serializers.ts),
/// whose grammar is NOT what either target's own string→number initializer
/// accepts. Handing the raw string to \`Double(_:)\` / \`toDoubleOrNull()\` would
/// diverge on exactly the inputs this feature exists for (a pasted deep link):
///
///     ""        JS 0          Swift nil      Kotlin null
///     "  42  "  JS 42         Swift nil      Kotlin null
///     "0b101"   JS 5          Swift nil      Kotlin null
///     "inf"     JS NaN        Swift infinity Kotlin null
///     "1.5f"    JS NaN        Swift nil      Kotlin 1.5
///     "NaN"     JS NaN        Swift nan      Kotlin nan
///
/// So the grammar is checked here instead, identically on both targets: trim,
/// empty → the default (the web reads \`?page=\` as absent, not 0), the three
/// \`Infinity\` spellings, the 0x/0o/0b radix prefixes, then a charset guard that
/// rejects every letter except the exponent \`e\`/\`E\` before deferring to the
/// native parse. Unparseable → the declared default, which is what the web does
/// for NaN.
func pyreonUrlNumber(_ raw: String, _ fallback: Double) -> Double {
    let t = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    if t.isEmpty { return fallback }
    if t == "Infinity" || t == "+Infinity" { return .infinity }
    if t == "-Infinity" { return -.infinity }
    if t.count > 2, t.hasPrefix("0") {
        let radix: Int?
        switch t[t.index(t.startIndex, offsetBy: 1)] {
        case "x", "X": radix = 16
        case "o", "O": radix = 8
        case "b", "B": radix = 2
        default: radix = nil
        }
        if let r = radix {
            guard let v = UInt64(String(t.dropFirst(2)), radix: r) else { return fallback }
            return Double(v)
        }
    }
    // Only the decimal grammar's own characters. Rejects "inf"/"NaN"/"1_0"
    // and any suffix form, all of which JS reads as NaN.
    for ch in t where !("0"..."9" ~= ch || ch == "+" || ch == "-" || ch == "." || ch == "e" || ch == "E") {
        return fallback
    }
    guard let v = Double(t), !v.isNaN else { return fallback }
    return v
}

/// JS \`String(v)\` for a number: a whole Double prints WITHOUT a trailing \`.0\`
/// (Swift's own \`String(1.0)\` gives "1.0"). Fractional values and exponent forms
/// (below 1e-6, from 1e21) still use the target's own spelling. Shared by the scalar Double binding
/// and the number-list bindings so one value serializes one way everywhere.
func pyreonUrlFormatDouble(_ value: Double) -> String {
    // JS prints the non-finite values by name; Swift's own \`String(Double.infinity)\` is "inf".
    if value.isNaN { return "NaN" }
    if value.isInfinite { return value < 0 ? "-Infinity" : "Infinity" }
    // A whole number prints as plain digits below 1e21 (JS switches to exponent form there); \`%.0f\` is exact for them.
    if value.rounded() == value && value.magnitude < 1e21 { return String(format: "%.0f", value) }
    return String(value)
}

// MARK: - list codec
//
// The web's comma format (\`inferSerializer\`, url-state/src/serializers.ts): the
// elements join with \`,\`, and an element that itself holds \`,\` or \`%\` is
// escaped (\`%\` -> \`%25\` FIRST so the escape stays reversible, then \`,\` -> \`%2C\`).
// Decoding touches only those two sequences, so a pre-existing \`?tags=50%\` still
// reads \`50%\`; \`%2c\` is accepted case-insensitively, \`%25\` only as written.

func pyreonUrlEscapeElement(_ s: String) -> String {
    guard s.contains("%") || s.contains(",") else { return s }
    return s.replacingOccurrences(of: "%", with: "%25").replacingOccurrences(of: ",", with: "%2C")
}

func pyreonUrlUnescapeElement(_ s: String) -> String {
    guard s.contains("%") else { return s }
    return s.replacingOccurrences(of: "%2C", with: ",", options: .caseInsensitive)
        .replacingOccurrences(of: "%25", with: "%")
}

/// \`''\` is the EMPTY list (not one empty element); otherwise every comma splits,
/// empties included (\`"a,,b"\` is three elements, as JS \`split(',')\` makes it).
func pyreonUrlSplitList(_ raw: String) -> [String] {
    if raw.isEmpty { return [] }
    return raw.split(separator: ",", omittingEmptySubsequences: false).map { pyreonUrlUnescapeElement(String($0)) }
}

func pyreonUrlJoinList(_ parts: [String]) -> String {
    parts.map(pyreonUrlEscapeElement).joined(separator: ",")
}

/// One bad element makes the WHOLE list fall back to the default (the web's
/// \`INVALID\` rule): a URL is untrusted, so a wrong-typed element must not reach
/// app state. NaN is the "invalid" sentinel here, which \`pyreonUrlNumber\`
/// already returns for every spelling JS reads as NaN, and for blank text.
func pyreonUrlListNumbers(_ raw: String) -> [Double]? {
    var out: [Double] = []
    for part in pyreonUrlSplitList(raw) {
        let n = pyreonUrlNumber(part, .nan)
        if n.isNaN { return nil }
        out.append(n)
    }
    return out
}

/// Int-valued search parameter. See \`pyreonUrlNumber\` for the decode.
@available(iOS 17.0, macOS 14.0, *)
public struct PyreonUrlStateInt {
    let router: PyreonRouter?
    let key: String
    let defaultValue: Int
    public init(router: PyreonRouter?, key: String, defaultValue: Int) {
        self.router = router
        self.key = key
        self.defaultValue = defaultValue
    }
    public func callAsFunction() -> Int {
        guard let raw = router?.query[key] else { return defaultValue }
        let n = pyreonUrlNumber(raw, Double(defaultValue))
        // A binding declared with an integer default is a 64-bit integer on
        // both targets (Swift Int and Kotlin Long), so a fractional value has
        // no representation — fall back to the default, the same answer the
        // web gives for a value it cannot read.
        //
        // The bound is the JS safe-integer range on BOTH targets, so one
        // shared source reads the same set: ?page=3000000000 is a number
        // everywhere, the way the web's Number(raw) reads it.
        guard n.rounded() == n, n >= -9007199254740991, n <= 9007199254740991 else { return defaultValue }
        return Int(n)
    }
    public func set(_ value: Int) { router?.setQueryParam(key, String(value)) }
    public func clear() { router?.setQueryParam(key, nil) }
}

/// Double-valued search parameter. \`set\` mirrors JS \`String(v)\`, which prints
/// a whole Double WITHOUT a trailing \`.0\` — Swift's own \`String(1.0)\` gives
/// "1.0", so the round-trip would not match the web's \`?zoom=1\`.
@available(iOS 17.0, macOS 14.0, *)
public struct PyreonUrlStateDouble {
    let router: PyreonRouter?
    let key: String
    let defaultValue: Double
    public init(router: PyreonRouter?, key: String, defaultValue: Double) {
        self.router = router
        self.key = key
        self.defaultValue = defaultValue
    }
    public func callAsFunction() -> Double {
        guard let raw = router?.query[key] else { return defaultValue }
        return pyreonUrlNumber(raw, defaultValue)
    }
    public func set(_ value: Double) { router?.setQueryParam(key, pyreonUrlFormatDouble(value)) }
    public func clear() { router?.setQueryParam(key, nil) }
}

/// Bool-valued search parameter. Mirrors the web decode: true/1 → true,
/// false/0 → false, anything else → the DEFAULT (not \`false\`).
@available(iOS 17.0, macOS 14.0, *)
public struct PyreonUrlStateBool {
    let router: PyreonRouter?
    let key: String
    let defaultValue: Bool
    public init(router: PyreonRouter?, key: String, defaultValue: Bool) {
        self.router = router
        self.key = key
        self.defaultValue = defaultValue
    }
    public func callAsFunction() -> Bool {
        guard let raw = router?.query[key] else { return defaultValue }
        switch raw {
        case "true", "1": return true
        case "false", "0": return false
        default: return defaultValue
        }
    }
    public func set(_ value: Bool) { router?.setQueryParam(key, value ? "true" : "false") }
    public func clear() { router?.setQueryParam(key, nil) }
}

/// String-list search parameter (\`useUrlState('tags', ['a'])\`, or an empty
/// default, which carries no element type so stays strings, as on the web).
@available(iOS 17.0, macOS 14.0, *)
public struct PyreonUrlStateStrings {
    let router: PyreonRouter?
    let key: String
    let defaultValue: [String]
    public init(router: PyreonRouter?, key: String, defaultValue: [String]) {
        self.router = router
        self.key = key
        self.defaultValue = defaultValue
    }
    public func callAsFunction() -> [String] {
        guard let raw = router?.query[key] else { return defaultValue }
        return pyreonUrlSplitList(raw)
    }
    public func set(_ value: [String]) { router?.setQueryParam(key, pyreonUrlJoinList(value)) }
    public func clear() { router?.setQueryParam(key, nil) }
}

/// Int-list search parameter. An element must be a whole number inside the JS
/// safe-integer range, exactly like the scalar Int binding; anything else
/// makes the whole list fall back to the default.
@available(iOS 17.0, macOS 14.0, *)
public struct PyreonUrlStateInts {
    let router: PyreonRouter?
    let key: String
    let defaultValue: [Int]
    public init(router: PyreonRouter?, key: String, defaultValue: [Int]) {
        self.router = router
        self.key = key
        self.defaultValue = defaultValue
    }
    public func callAsFunction() -> [Int] {
        guard let raw = router?.query[key], let nums = pyreonUrlListNumbers(raw) else { return defaultValue }
        var out: [Int] = []
        for n in nums {
            guard n.rounded() == n, n >= -9007199254740991, n <= 9007199254740991 else { return defaultValue }
            out.append(Int(n))
        }
        return out
    }
    public func set(_ value: [Int]) { router?.setQueryParam(key, pyreonUrlJoinList(value.map { String($0) })) }
    public func clear() { router?.setQueryParam(key, nil) }
}

/// Double-list search parameter.
@available(iOS 17.0, macOS 14.0, *)
public struct PyreonUrlStateDoubles {
    let router: PyreonRouter?
    let key: String
    let defaultValue: [Double]
    public init(router: PyreonRouter?, key: String, defaultValue: [Double]) {
        self.router = router
        self.key = key
        self.defaultValue = defaultValue
    }
    public func callAsFunction() -> [Double] {
        guard let raw = router?.query[key], let nums = pyreonUrlListNumbers(raw) else { return defaultValue }
        return nums
    }
    public func set(_ value: [Double]) { router?.setQueryParam(key, pyreonUrlJoinList(value.map(pyreonUrlFormatDouble))) }
    public func clear() { router?.setQueryParam(key, nil) }
}

/// Bool-list search parameter. Each element decodes like the scalar Bool
/// (true/1, false/0); any other element makes the whole list the default.
@available(iOS 17.0, macOS 14.0, *)
public struct PyreonUrlStateBools {
    let router: PyreonRouter?
    let key: String
    let defaultValue: [Bool]
    public init(router: PyreonRouter?, key: String, defaultValue: [Bool]) {
        self.router = router
        self.key = key
        self.defaultValue = defaultValue
    }
    public func callAsFunction() -> [Bool] {
        guard let raw = router?.query[key] else { return defaultValue }
        var out: [Bool] = []
        for part in pyreonUrlSplitList(raw) {
            switch part {
            case "true", "1": out.append(true)
            case "false", "0": out.append(false)
            default: return defaultValue
            }
        }
        return out
    }
    public func set(_ value: [Bool]) { router?.setQueryParam(key, pyreonUrlJoinList(value.map { $0 ? "true" : "false" })) }
    public func clear() { router?.setQueryParam(key, nil) }
}
// END runtime mirror
// RouterProvider — the multi-screen root the showcase apps emit. Mirrors
// router-swift: generic over its content, @ViewBuilder, escaping closure.
public struct RouterProvider<Content: View>: View {
  public init(router: PyreonRouter, @ViewBuilder content: @escaping () -> Content) {}
  public typealias Body = Never
}

// ---- Auth + database service surface (the showcase-app tier) ----
// Mirrors runtime-swift EXACTLY. \`status\` / \`user\` / \`error\` are
// private(set) there, so the stub keeps them read-only from the emit's side —
// a settable stub would let a bad emit assign them and typecheck anyway.
public enum PyreonAuthStatus: Sendable {
  case signedOut, signingIn, signedIn, error
}
// NOT annotated \`@Observable\`, deliberately. The real runtime class is, but the
// attribute is a REACTIVITY concern, not part of the type surface an emit is
// checked against — nothing about it can mask a bad emit. Putting it here would
// force the harness to add \`import Observation\` UNCONDITIONALLY: the guarantee
// is currently driven by whether the EMIT uses @Observable, so a stub-only
// occurrence goes unimported and fails on Linux ("unknown attribute
// 'Observable'") for every emit that does not itself use it. macOS hides that —
// Observation is implicit there — so this only ever reds the Linux PR gate.
public final class PyreonAuth<User> {
  public private(set) var status: PyreonAuthStatus = .signedOut
  public private(set) var user: User?
  public private(set) var error: Error?
  public init(status: PyreonAuthStatus = .signedOut, user: User? = nil) {}
  public var isAuthenticated: Bool { status == .signedIn }
  public var isSigningIn: Bool { status == .signingIn }
  public func beginSignIn() {}
  public func signInSucceeded(_ user: User) {}
  public func signInFailed(_ failure: Error) {}
  public func signOut() {}
}
// PyreonRecord's field bag is [String: String] in runtime-swift — keeping that
// exact type is what makes a record-construction emit bug visible here.
public struct PyreonRecord {
  public let id: String
  public let fields: [String: String]
  public init(id: String, fields: [String: String] = [:]) { self.id = id; self.fields = fields }
}
// PyreonFetch — the data container a \`useFetch\` decl emits.
// \`data\` / \`error\` / \`isPending\` are private(set) in runtime-swift; keeping
// that here means an emit that tries to ASSIGN one fails, as it should (the
// container is driven through begin/resolve/reject/load/refetch).
// No \`@Observable\` here either — same reason as PyreonAuth above.
public final class PyreonFetch<T> {
  public private(set) var data: T?
  public private(set) var error: Error?
  public private(set) var isPending: Bool = false
  public init() {}
  public func begin() {}
  public func resolve(_ value: T) {}
  public func resolveEmpty() {}
  public func reject(_ failure: Error) {}
  public func load(_ fetcher: @escaping () throws -> T) {}
  @MainActor public func run(_ fetcher: @escaping () async throws -> T) async {}
  @MainActor public func runAllowingEmpty(_ fetcher: @escaping () async throws -> T?) async {}
  @discardableResult public func refetch() -> _Concurrency.Task<Void, Never>? { nil }
}
// PyreonHttp — what a \`useFetch(url, { method, headers, body })\` decl emits.
// Mirrors the REAL PyreonHttp.swift surface exactly (a superset stub masks):
// \`send\` is \`async throws\`, \`isOK\` is capitalised where Kotlin's is \`isOk\`,
// \`decode\` is generic + throwing, and the request init's arguments are all
// defaulted except \`url\`.
public enum PyreonHttpMethod: String, Sendable {
  case get = "GET"
  case post = "POST"
  case put = "PUT"
  case patch = "PATCH"
  case delete = "DELETE"
}
public struct PyreonHttpRequest: Sendable {
  public init(
    method: PyreonHttpMethod = .get,
    url: String,
    headers: [String: String] = [:],
    body: Data? = nil,
    upload: PyreonHttpUpload? = nil,
    timeoutMs: Double? = nil
  ) {}
}
public enum PyreonHttpUpload: Sendable {
  case file(PyreonUploadFile)
  case multipart(PyreonMultipartBody)
}
public struct PyreonUploadFile: Sendable {
  public let name: String = ""
  public let type: String = ""
  public static func from(_ uri: String, name: String? = nil, type: String? = nil) async throws -> PyreonUploadFile { fatalError() }
}
public struct PyreonMultipartBody: Sendable {
  public init(_ pairs: Any?...) {}
}
public struct PyreonHttpResponse: Sendable {
  public let status: Int = 0
  public var isOK: Bool { true }
  public var text: String { "" }
  public var isNoContent: Bool { false }
  public func decode<T: Decodable>(_ type: T.Type) throws -> T {
    throw PyreonHttpError.invalidURL("stub")
  }
}
public enum PyreonHttpError: Error, Equatable {
  case invalidURL(String)
  case badStatus(Int)
}
public enum PyreonHttp {
  public static func send(_ request: PyreonHttpRequest) async throws -> PyreonHttpResponse {
    PyreonHttpResponse()
  }
  public static func send(
    _ request: PyreonHttpRequest,
    middleware: [PyreonHttpMiddleware]
  ) async throws -> PyreonHttpResponse {
    PyreonHttpResponse()
  }
  @discardableResult
  public static func call(_ request: PyreonHttpRequest) async throws -> PyreonHttpResponse {
    PyreonHttpResponse()
  }
  @discardableResult
  public static func call(_ request: PyreonHttpRequest, middleware: [PyreonHttpMiddleware]) async throws -> PyreonHttpResponse {
    PyreonHttpResponse()
  }
  public static func fire(_ request: PyreonHttpRequest) {}
  public static func fire(_ request: PyreonHttpRequest, middleware: [PyreonHttpMiddleware]) {}
}
// The lowered \`createHttp({ use: [...] })\` middleware. Mirrors the REAL
// PyreonHttp.swift surface: \`maxDelay\` is a Double, every policy field is
// defaulted, and a bearer token is a plain \`() -> String?\` (an enum payload, so escaping).
public struct PyreonRetryPolicy {
  public init(
    limit: Int = 2,
    methods: [String] = [],
    statuses: [Int] = [],
    network: Bool = true,
    respectRetryAfter: Bool = true,
    maxDelay: Double = 30_000
  ) {}
}
public enum PyreonHttpMiddleware {
  case bearer(baseUrl: String, crossOrigin: Bool, token: () -> String?)
  case retry(PyreonRetryPolicy)
  case logger(production: Bool)
  case reject((PyreonHttpResponse) -> Error)
  case throwHttpErrors
}
// The error \`@pyreon/feature\`'s lowered CRUD hooks reject with (\`.reject { $0.messageError(…) }\`).
public struct PyreonHttpMessageError: LocalizedError, CustomStringConvertible, Equatable {
  public let message: String
  public let status: Int
  public let errors: String?
  public let name: String
  public init(message: String, status: Int, errors: String? = nil, name: String = "Error") { self.message = message; self.status = status; self.errors = errors; self.name = name }
  public var errorDescription: String? { message }
  public var description: String { message }
}
extension PyreonHttpResponse {
  public func messageError(method: String, url: String) -> PyreonHttpMessageError { PyreonHttpMessageError(message: "", status: status) }
  public func httpError(method: String, url: String) -> PyreonHttpMessageError { PyreonHttpMessageError(message: "", status: status) }
  public func fetchError(url: String) -> PyreonHttpMessageError { PyreonHttpMessageError(message: "", status: status) }
}
// PyreonURL — the runtime path-param encoder a templated endpoint URL calls.
// Mirrors the REAL PyreonURL surface: three overloads (String / Int / Double),
// one per type a \`PathParams\` value can take once the compiler has inferred
// it. Listing FEWER would reject a correct emit; listing more would let a
// wrong one through.
public enum PyreonURL {
  public static func encodePathParam(_ value: String) -> String { value }
  public static func encodePathParam(_ value: Int) -> String { "" }
  public static func encodePathParam(_ value: Double) -> String { "" }
  public static func query(_ joiner: String, _ pairs: Any?...) -> String { "" }
}
// pyreonNumberString — JS \`String(number)\`, which every Double-typed
// template interpoland lowers through. Mirrors the real overload pair.
public func pyreonNumberString(_ v: Double) -> String { "" }
public func pyreonNumberString(_ v: Int) -> String { "" }
// pyreonTruthy — JS truthiness of a fractional number: 0, NaN and nil are falsy (PyreonNumber.swift).
// Mirrors the real overload pair.
public func pyreonTruthy(_ v: Double) -> Bool { false }
public func pyreonTruthy(_ v: Double?) -> Bool { false }
// pyreonNumIndexOf / pyreonNumLastIndexOf / pyreonNumIncludes — a numeric array search by value (PyreonNumber.swift).
public func pyreonNumIndexOf<T: BinaryInteger>(_ xs: [T], _ v: Double, _ from: Double = 0) -> Int { -1 }
public func pyreonNumIndexOf<T: BinaryFloatingPoint>(_ xs: [T], _ v: Double, _ from: Double = 0) -> Int { -1 }
public func pyreonNumLastIndexOf<T: BinaryInteger>(_ xs: [T], _ v: Double, _ from: Double? = nil) -> Int { -1 }
public func pyreonNumLastIndexOf<T: BinaryFloatingPoint>(_ xs: [T], _ v: Double, _ from: Double? = nil) -> Int { -1 }
public func pyreonNumIncludes<T: BinaryInteger>(_ xs: [T], _ v: Double, _ from: Double = 0) -> Bool { false }
public func pyreonNumIncludes<T: BinaryFloatingPoint>(_ xs: [T], _ v: Double, _ from: Double = 0) -> Bool { false }
// pyreonToFixed — JS \`n.toFixed(d)\` (PyreonNumber.swift). Mirrors the real signatures.
public func pyreonToFixed(_ x: Double, _ digits: Int) -> String { "" }
public func pyreonToFixed(_ x: Int, _ digits: Int) -> String { "" }
// pyreonInt — a whole-valued Double stored into an Int field, without Int(_:)'s trap
// on NaN / ±Infinity (PyreonNumber.swift). Mirrors the real signature.
public func pyreonInt(_ v: Double) -> Int { 0 }
// pyreonRound — JS \`Math.round\` (PyreonNumber.swift). Mirrors the real signature.
public func pyreonRound(_ x: Double) -> Double { 0 }
// pyreonParseInt / pyreonParseFloat / pyreonToNumber — the ECMAScript text→number algorithms
// (PyreonNumber.swift). Mirrors the real signatures.
public func pyreonParseInt(_ text: String, _ radix: Int? = nil) -> Int? { nil }
public func pyreonParseFloat(_ text: String) -> Double { 0 }
public func pyreonToNumber(_ text: String) -> Double { 0 }
// pyreonOptionalText — an optional value as the web's text (PyreonNumber.swift). Mirrors the real overloads.
public func pyreonOptionalText<T>(_ v: T?, _ absent: String) -> String { "" }
public func pyreonOptionalText(_ v: Double?, _ absent: String) -> String { "" }
// pyreonText — a text made of several parts (PyreonNumber.swift). Mirrors the real signature.
public func pyreonText(_ parts: String...) -> String { "" }
// pyreonAbsent — an always-absent Never? as an optional of any type (PyreonNumber.swift).
public func pyreonAbsent<T>(_ v: Never?) -> T? { nil }
// str.split(sep) / [...str] (PyreonSlice.swift). Mirror the real signatures.
public func pyreonSplit(_ s: String, _ separator: String, _ limit: Int? = nil) -> [String] { [] }
public func pyreonCodePoints(_ s: String) -> [String] { [] }
// Integer and bitwise operators with the web's results (PyreonNumber.swift). Mirror the real signatures.
public func pyreonAdd(_ a: Int, _ b: Int) -> Int { a }
public func pyreonSub(_ a: Int, _ b: Int) -> Int { a }
public func pyreonMul(_ a: Int, _ b: Int) -> Int { a }
public func pyreonNeg(_ a: Int) -> Int { a }
public func pyreonRem(_ a: Int, _ b: Int) -> Int { a }
public func pyreonRem(_ a: Double, _ b: Double) -> Double { a }
public func pyreonAdd(_ a: Double, _ b: Double) -> Double { a }
public func pyreonSub(_ a: Double, _ b: Double) -> Double { a }
public func pyreonMul(_ a: Double, _ b: Double) -> Double { a }
public func pyreonNeg(_ a: Double) -> Double { a }
public protocol PyreonBitwiseOperand { var pyreonInt32: Int32 { get } }
extension Int: PyreonBitwiseOperand { public var pyreonInt32: Int32 { 0 } }
extension Double: PyreonBitwiseOperand { public var pyreonInt32: Int32 { 0 } }
public func pyreonBitAnd<A: PyreonBitwiseOperand, B: PyreonBitwiseOperand>(_ a: A, _ b: B) -> Int { 0 }
public func pyreonBitOr<A: PyreonBitwiseOperand, B: PyreonBitwiseOperand>(_ a: A, _ b: B) -> Int { 0 }
public func pyreonBitXor<A: PyreonBitwiseOperand, B: PyreonBitwiseOperand>(_ a: A, _ b: B) -> Int { 0 }
public func pyreonBitNot<A: PyreonBitwiseOperand>(_ a: A) -> Int { 0 }
public func pyreonShl<A: PyreonBitwiseOperand, B: PyreonBitwiseOperand>(_ a: A, _ b: B) -> Int { 0 }
public func pyreonShr<A: PyreonBitwiseOperand, B: PyreonBitwiseOperand>(_ a: A, _ b: B) -> Int { 0 }
public func pyreonUshr<A: PyreonBitwiseOperand, B: PyreonBitwiseOperand>(_ a: A, _ b: B) -> Int { 0 }
public func pyreonMax(_ xs: [Double]) -> Double { 0 }
public func pyreonMin(_ xs: [Double]) -> Double { 0 }
public func pyreonMax(_ xs: [Int]) -> Double { 0 }
public func pyreonMin(_ xs: [Int]) -> Double { 0 }
// PyreonDate — JS Date as epoch milliseconds (PyreonDate.swift). Mirrors the real surface.
public func pyreonDateFrom(_ text: String) -> Double { 0 }
public func pyreonDateFrom(_ ms: Double) -> Double { 0 }
public func pyreonDateFrom(_ ms: Int) -> Double { 0 }
public func pyreonDateGet(_ ms: Double, _ field: Int, _ utc: Bool) -> Double { 0 }
public func pyreonDateGet(_ ms: Int, _ field: Int, _ utc: Bool) -> Double { 0 }
public func pyreonDateTimezoneOffset(_ ms: Double) -> Double { 0 }
public func pyreonDateTimezoneOffset(_ ms: Int) -> Double { 0 }
public func pyreonDateISO(_ ms: Double) -> String { "" }
public func pyreonDateISO(_ ms: Int) -> String { "" }
public func pyreonDateMake(_ utc: Bool, _ parts: Double...) -> Double { 0 }
// A \`Date\` struct field's ISO-string codec (PyreonDate.swift, date-json.ts).
@propertyWrapper public struct PyreonISODate: Codable, Hashable, Sendable {
  public var wrappedValue: Double
  public init(wrappedValue: Double) { self.wrappedValue = wrappedValue }
}
@propertyWrapper public struct PyreonOptionalISODate: Codable, Hashable, Sendable {
  public var wrappedValue: Double?
  public init(wrappedValue: Double?) { self.wrappedValue = wrappedValue }
}
@propertyWrapper public struct PyreonISODates: Codable, Hashable, Sendable {
  public var wrappedValue: [Double]
  public init(wrappedValue: [Double]) { self.wrappedValue = wrappedValue }
}
// PyreonTimers — JS setTimeout / setInterval / clear* (PyreonTimers.swift). Mirrors the real surface.
public enum PyreonTimers {
  @discardableResult public static func setTimeout(_ ms: Double, @_implicitSelfCapture _ fn: @escaping () -> Void) -> Int { 0 }
  @discardableResult public static func setTimeout(_ ms: Int, @_implicitSelfCapture _ fn: @escaping () -> Void) -> Int { 0 }
  @discardableResult public static func setInterval(_ ms: Double, @_implicitSelfCapture _ fn: @escaping () -> Void) -> Int { 0 }
  @discardableResult public static func setInterval(_ ms: Int, @_implicitSelfCapture _ fn: @escaping () -> Void) -> Int { 0 }
  public static func clear(_ id: Int?) {}
  public static var pendingCount: Int { 0 }
}
// Promises (runtime-swift's PyreonPromise.swift), with its exact signatures.
public final class PyreonPromise<T>: @unchecked Sendable {
  @discardableResult public init(@_implicitSelfCapture _ work: @escaping @MainActor () async throws -> T) {}
  @discardableResult public init(start: (_ resolve: @escaping (T) -> Void, _ reject: @escaping (Error) -> Void) throws -> Void) {}
  public static func resolve(_ value: T) -> PyreonPromise<T> { fatalError() }
  public static func reject(_ error: Error) -> PyreonPromise<T> { fatalError() }
  public static func all(_ promises: [PyreonPromise<T>]) -> PyreonPromise<[T]> { fatalError() }
  public static func race(_ promises: [PyreonPromise<T>]) -> PyreonPromise<T> { fatalError() }
  @discardableResult @MainActor public func wait() async throws -> T { fatalError() }
  @discardableResult public func then<R>(@_implicitSelfCapture _ done: @escaping @MainActor (T) async throws -> R) -> PyreonPromise<R> { fatalError() }
  @discardableResult public func then<R>(@_implicitSelfCapture _ done: @escaping @MainActor (T) async throws -> R, @_implicitSelfCapture _ failed: @escaping @MainActor (Error) async throws -> R) -> PyreonPromise<R> { fatalError() }
  @discardableResult public func \`catch\`(@_implicitSelfCapture _ failed: @escaping @MainActor (Error) async throws -> T) -> PyreonPromise<T> { fatalError() }
  @discardableResult public func caught(@_implicitSelfCapture _ failed: @escaping @MainActor (Error) async throws -> Void) -> PyreonPromise<T?> { fatalError() }
  @discardableResult public func finally(@_implicitSelfCapture _ done: @escaping @MainActor () async throws -> Void) -> PyreonPromise<T> { fatalError() }
  public var done: PyreonPromise<Void> { fatalError() }
}
extension PyreonPromise where T == Void {
  @discardableResult public static func starting(_ start: (_ resolve: @escaping () -> Void, _ reject: @escaping (Error) -> Void) throws -> Void) -> PyreonPromise<Void> { fatalError() }
}
public func pyreonUnheard(_ error: Error) {}
@discardableResult @MainActor public func pyreonAwait<T>(_ promise: PyreonPromise<T>) async throws -> T { fatalError() }
@discardableResult @MainActor public func pyreonAwait<T>(_ promise: PyreonPromise<T>?) async throws -> T? { nil }
@_disfavoredOverload @discardableResult @MainActor public func pyreonAwait<T>(_ value: T) async throws -> T { value }
// Intl.DateTimeFormat / Intl.NumberFormat — the real PyreonIntl.swift surface,
// exactly: every parameter defaulted, labelled, in declaration order.
public final class PyreonDateTimeFormat {
  public init(locale: String? = nil, dateStyle: String? = nil, timeStyle: String? = nil, skeleton: String? = nil, timeZone: String? = nil) {}
  public func format(_ epochMs: Double) -> String { "" }
  public func format(_ epochMs: Int) -> String { "" }
}
public final class PyreonNumberFormat {
  public init(locale: String? = nil, style: String = "decimal", currency: String? = nil, currencyDisplay: String = "symbol", minimumFractionDigits: Int? = nil, maximumFractionDigits: Int? = nil, minimumIntegerDigits: Int? = nil, useGrouping: Bool = true) {}
  public func format(_ value: Double) -> String { "" }
  public func format(_ value: Int) -> String { "" }
}
// pyreonSlice — JS \`slice\` for a bound whose sign is not known at compile time
// (runtime-swift's PyreonSlice.swift).
public func pyreonSlice<T>(_ a: [T], _ start: Int, _ end: Int? = nil) -> [T] { a }
public func pyreonSlice(_ s: String, _ start: Int, _ end: Int? = nil) -> String { s }
public func pyreonSliceIndex(_ d: Double) -> Int { 0 }
public func pyreonSubstring(_ s: String, _ start: Int, _ end: Int? = nil) -> String { s }
public func pyreonCharAt(_ s: String, _ i: Int) -> String { s }
public func pyreonAt<T>(_ xs: [T], _ i: Int) -> T? { nil }
public func pyreonAt<T>(_ xs: [T?], _ i: Int) -> T? { nil }
public func pyreonAt<T>(_ xs: [T], _ i: Double) -> T? { nil }
public func pyreonAt<T>(_ xs: [T?], _ i: Double) -> T? { nil }
public func pyreonIndexOf(_ s: String, _ search: String, _ from: Int = 0) -> Int { 0 }
public func pyreonStartsWith(_ s: String, _ search: String, _ position: Int) -> Bool { false }
public func pyreonEndsWith(_ s: String, _ search: String, _ endPosition: Int) -> Bool { false }
public final class PyreonDatabase {
  public init() {}
  public func insert(_ collection: String, _ record: PyreonRecord) {}
  public func get(_ collection: String, id: String) -> PyreonRecord? { nil }
  public func all(_ collection: String) -> [PyreonRecord] { [] }
  @discardableResult public func delete(_ collection: String, id: String) -> Bool { false }
  public func find(_ collection: String, field: String, equals value: String) -> [PyreonRecord] { [] }
  public func count(_ collection: String) -> Int { 0 }
}
// PyreonSecureStorage — the secret store. Mirrors runtime-swift EXACTLY:
// key-first labelled write (write(key:value:)); a value-first or positional
// emit must FAIL here, because with two String parameters a crossed call
// would otherwise compile and silently store the secret under the wrong key.
// The accessibility class (#4981): an explicit \`useSecureStorage({ accessibility })\`
// lowers to \`PyreonSecureStorage(accessibility: .<case>)\`; the runtime's other
// initialiser takes a backend, which the emit never writes.
public enum PyreonSecureAccessibility: String {
  case afterFirstUnlock, afterFirstUnlockThisDeviceOnly, whenUnlocked, whenUnlockedThisDeviceOnly, whenPasscodeSetThisDeviceOnly
}
public final class PyreonSecureStorage {
  public init() {}
  public init(accessibility: PyreonSecureAccessibility) {}
  @discardableResult public func write(key: String, value: String) -> Bool { false }
  public func read(key: String) -> String? { nil }
  @discardableResult public func remove(key: String) -> Bool { false }
  public func contains(key: String) -> Bool { false }
}
// ---- Additional SwiftUI surface (fonts / images / scroll / spacing) ----
public struct Font {
  public static let largeTitle = Font(), title = Font(), title2 = Font(), title3 = Font()
  public static let headline = Font(), subheadline = Font(), body = Font(), callout = Font()
  public static let footnote = Font(), caption = Font(), caption2 = Font()
  // Custom (bundled) font — what a \`<Text font="Brand">\` lowers to. Keeping the
  // size: label (rather than an argument-less overload) is what catches an emit
  // that drops or misnames it. Double mirrors the sibling VStack stub; the real
  // signature says CGFloat, which is the same type on 64-bit and is not
  // reliably resolvable on the Linux toolchain this gate runs on.
  public static func custom(_ name: String, size: Double) -> Font { Font() }
  // .system(size:weight:design:) — the emit uses it for a numeric font size.
  // Real SwiftUI defaults weight and design, so both are optional here too; a
  // stub that REQUIRED them would reject the emit's one-argument call, which is
  // the narrower-than-the-runtime failure that manufactures a phantom bug.
  public static func system(
    size: Double,
    weight: Font.Weight = .regular,
    design: Font.Design = .default
  ) -> Font { Font() }
  public enum Weight { case ultraLight, thin, light, regular, medium, semibold, bold, heavy, black }
  public enum Design { case \`default\`, serif, rounded, monospaced }
}
// Color — theme-token colors lower to the component initialiser, so the
// Double-channel init is the load-bearing one (a token emitted with the wrong
// argument labels must fail here). \`opacity\` defaults, as in SwiftUI.
// \`Color: View\` in real SwiftUI, and the conformance is load-bearing here, not
// cosmetic: it is what gives \`Color\` the whole \`View\` modifier surface. The
// stub declared a bare struct, so \`Color.clear.frame(width: 0, height: 0)\` — the
// Modal sheet ANCHOR — failed with "value of type 'Color' has no member 'frame'"
// even though the real toolchain compiles it (the device build proved it). That
// is the subset-stub failure mode: a stub NARROWER than the real API
// manufactures failures on valid source, the mirror image of a superset stub
// masking real breakage.
// KeyEquivalent / EventModifiers — the two types a keyboard shortcut needs.
// The named members are exactly those SwiftUI declares; an emit asking for one
// it does not have (e.g. 'insert') must FAIL the gate rather than compile
// against a stub that invented it.
public struct KeyEquivalent {
  public init(_ character: Character) {}
  // Placeholder characters: the stub exists to TYPE-check a shortcut binding,
  // and nothing ever compares these values. Real control-character escapes
  // would have to survive a TS template literal into Swift source, which is a
  // needless way to break the file.
  public static let escape = KeyEquivalent("a")
  public static let \`return\` = KeyEquivalent("b")
  public static let delete = KeyEquivalent("c")
  public static let tab = KeyEquivalent("d")
  public static let space = KeyEquivalent("e")
  public static let upArrow = KeyEquivalent("f")
  public static let downArrow = KeyEquivalent("g")
  public static let leftArrow = KeyEquivalent("h")
  public static let rightArrow = KeyEquivalent("i")
  public static let home = KeyEquivalent("j")
  public static let end = KeyEquivalent("k")
  public static let pageUp = KeyEquivalent("l")
  public static let pageDown = KeyEquivalent("m")
}

public struct EventModifiers: OptionSet {
  public let rawValue: Int
  public init(rawValue: Int) { self.rawValue = rawValue }
  public static let command = EventModifiers(rawValue: 1)
  public static let control = EventModifiers(rawValue: 2)
  public static let shift = EventModifiers(rawValue: 4)
  public static let option = EventModifiers(rawValue: 8)
}

public struct Color: View {
  // RGBColorSpace + the colour-space-first initialiser: the style/token lowering
  // emits \`Color(.sRGB, red:green:blue:opacity:)\`, which is a DIFFERENT
  // initialiser from the bare \`Color(red:…)\` below. Both are real SwiftUI, and
  // the stub needs both or the emit fails with "extra argument in call".
  public enum RGBColorSpace { case sRGB, sRGBLinear, displayP3 }
  public init(
    _ colorSpace: RGBColorSpace = .sRGB,
    red: Double,
    green: Double,
    blue: Double,
    opacity: Double = 1
  ) {}
  public init(red: Double, green: Double, blue: Double, opacity: Double = 1) {}
  public static let black = Color(red: 0, green: 0, blue: 0)
  public static let white = Color(red: 1, green: 1, blue: 1)
  public static let clear = Color(red: 0, green: 0, blue: 0, opacity: 0)
  // The standard SwiftUI colour set the danger variant reaches for.
  public static let red = Color(red: 1, green: 0, blue: 0)
  public static let green = Color(red: 0, green: 1, blue: 0)
  public static let blue = Color(red: 0, green: 0, blue: 1)
  public static let primary = Color(red: 0, green: 0, blue: 0)
  public static let secondary = Color(red: 0.5, green: 0.5, blue: 0.5)
}
// TaskPriority — only the cases \`.task(priority:)\` call sites can name.
public struct TaskPriority {
  public static let userInitiated = TaskPriority(), high = TaskPriority()
  public static let medium = TaskPriority(), low = TaskPriority(), background = TaskPriority()
}
// LazyVStack — the lazily-materialising column a <Scroll>-wrapped <For>
// lowers to. Mirrors SwiftUI: optional alignment + spacing, @ViewBuilder body.
public struct LazyVStack<Content: View>: View {
  public init(
    alignment: HorizontalAlignment = .center,
    spacing: Double? = nil,
    @ViewBuilder content: () -> Content
  ) {}
  public typealias Body = Never
}
public struct Spacer: View { public init(minLength: Double? = nil) {}; public typealias Body = Never }
public struct ScrollView<Content: View>: View {
  // Mirrors the real init including both defaults, so the emit's
  // \`ScrollView { }\` and \`ScrollView(.horizontal) { }\` both resolve. Only the
  // content-only form was declared, so \`<Scroll axis="horizontal">\` — a
  // shipped, documented lowering — had never been through this gate.
  //
  // Reuses the \`Axis\` declared above rather than restating it. That one is a
  // deliberate simplification of SwiftUI's OptionSet, which is safe here
  // because \`axis\` is single-valued (\`'vertical' | 'horizontal'\`) and no emit
  // can ever combine the two — a stub narrower than the runtime only
  // manufactures a bug where the emit can reach the missing part.
  public init(
    _ axes: Axis.Set = .vertical,
    showsIndicators: Bool = true,
    @ViewBuilder content: () -> Content
  ) {}
  public typealias Body = Never
}
public struct Image: View {
  public init(_ name: String) {}
  public init(systemName: String) {}
  public typealias Body = Never
}
public struct AsyncImage: View {
  public init(url: URL?) {}
  // The content-closure form, which is the only place \`.resizable()\` can
  // reach the loaded Image — so it is what \`fit\` on a REMOTE src lowers to.
  // Absent until now, which is part of why that lowering was deferred: there
  // was nothing to compile it against.
  public init<C: View, P: View>(
    url: URL?,
    scale: Double = 1,
    @ViewBuilder content: (Image) -> C,
    @ViewBuilder placeholder: () -> P
  ) {}
  public typealias Body = Never
}
`
