/**
 * The compile-gate stubs the `@pyreon/query` lowering's emit needs beyond the SwiftUI / Compose stub
 * bundle: `PyreonQuery` (the keyed cache a `useQuery` declaration emits) and `PyreonStream` (what a
 * `useStream` declaration emits, with its SSE / NDJSON request and decoder types). They mirror the
 * REAL runtimes (`@pyreon/query/native`, `@pyreon/http/native`) exactly — a superset stub masks real
 * breakage, a narrower one manufactures it.
 *
 * Each is appended to the bundle only for an emit that names its runtime type (see
 * {@link queryStubs}); the compiler never reads them.
 */

import type { StubAugmentation } from '@pyreon/native-compiler/plugin-api'

export const QUERY_SWIFT_STUBS = `// PyreonQuery — the cached data container a \`useQuery\` decl emits. Mirrors
// runtime-swift's PyreonQuery.swift: \`data\`/\`error\`/\`isPending\`/\`isFetching\`
// are private(set), the emit's \`.task\` hands the request to \`run\` (which
// \`refetch\` re-runs), and the init takes \`queryKey\` + defaulted
// \`staleSeconds\`. A superset stub would MASK a real mismatch, so
// the signatures track the runtime exactly.
public final class PyreonQueryRollback {
  @MainActor public func rollback() {}
}
public final class PyreonQueryCache {
  public static let shared = PyreonQueryCache()
  public var maxEntries: Int = 100
  public init(maxEntries: Int = 100) {}
  public var count: Int { 0 }
  public var liveCount: Int { 0 }
  public func invalidate(_ key: String) {}
  public func clearAll() {}
  public func clear() {}
  @discardableResult public func invalidateQueries(_ root: String) -> _Concurrency.Task<Void, Never> { _Concurrency.Task {} }
  @discardableResult public func invalidateQueries(_ key: String, exact: Bool) -> _Concurrency.Task<Void, Never> { _Concurrency.Task {} }
  @discardableResult public func invalidateAllQueries() -> _Concurrency.Task<Void, Never> { _Concurrency.Task {} }
  public func setQueryData<T>(_ key: String, as _: T.Type, _ update: (T) -> T) -> PyreonQueryRollback? { nil }
  public func settleMutation<T>(invalidating root: String, rollback: PyreonQueryRollback? = nil, _ operation: () async throws -> T) async throws -> T { try await operation() }
}
public struct PyreonQueryDataUndefined: LocalizedError, CustomStringConvertible, Equatable {
  public let queryHash: String
  public init(queryHash: String) { self.queryHash = queryHash }
  public var message: String { "" }
  public var errorDescription: String? { message }
  public var description: String { message }
}
public final class PyreonQuery<T> {
  public private(set) var data: T?
  public private(set) var error: Error?
  public private(set) var isPending: Bool = false
  public private(set) var isFetching: Bool = false
  public private(set) var queryKey: String = ""
  public var isStale: Bool { true }
  public init(queryKey: String, staleSeconds: TimeInterval = 0, cache: PyreonQueryCache = .shared) {}
  public func setKey(_ key: String) {}
  public func begin() {}
  public func resolve(_ value: T) {}
  public func reject(_ failure: Error) {}
  @MainActor public func run(_ fetcher: @escaping () async throws -> T) async {}
  @discardableResult public func refetch() -> _Concurrency.Task<Void, Never>? { nil }
}
`

export const MUTATION_SWIFT_STUBS = `// PyreonMutation — the container a \`useMutation\` decl emits. Mirrors
// @pyreon/query/native/swift/PyreonMutation.swift: private(set) result fields,
// computed status flags, and the two generic call-site entry points taking the
// already-built request and a send+decode operation.
public struct PyreonMutationCallbacks<T> {
  public init(onSuccess: ((T) -> Void)? = nil, onError: ((Error) -> Void)? = nil, onSettled: ((T?, Error?) -> Void)? = nil) {}
}
public struct PyreonMutationCallbacksOrEmpty<T> {
  public init(onSuccess: ((T?) -> Void)? = nil, onError: ((Error) -> Void)? = nil, onSettled: ((T?, Error?) -> Void)? = nil) {}
}
public final class PyreonMutation<T> {
  public private(set) var data: T?
  public private(set) var error: Error?
  public private(set) var status: String = "idle"
  public var isIdle: Bool { true }
  public var isPending: Bool { false }
  public var isSuccess: Bool { false }
  public var isError: Bool { false }
  public init(perUser: Bool = true) {}
  public func reset() {}
  public func mutate<R>(_ input: R, _ operation: @escaping (R) async throws -> T, options: PyreonMutationCallbacks<T> = PyreonMutationCallbacks(), call: PyreonMutationCallbacks<T> = PyreonMutationCallbacks()) {}
  @discardableResult
  public func mutateAsync<R>(_ input: R, _ operation: @escaping (R) async throws -> T, options: PyreonMutationCallbacks<T> = PyreonMutationCallbacks(), call: PyreonMutationCallbacks<T> = PyreonMutationCallbacks()) async throws -> T { fatalError() }
  public func mutate<R>(_ input: R, orEmpty operation: @escaping (R) async throws -> T?, options: PyreonMutationCallbacksOrEmpty<T> = PyreonMutationCallbacksOrEmpty(), call: PyreonMutationCallbacksOrEmpty<T> = PyreonMutationCallbacksOrEmpty()) {}
  @discardableResult
  public func mutateAsync<R>(_ input: R, orEmpty operation: @escaping (R) async throws -> T?, options: PyreonMutationCallbacksOrEmpty<T> = PyreonMutationCallbacksOrEmpty(), call: PyreonMutationCallbacksOrEmpty<T> = PyreonMutationCallbacksOrEmpty()) async throws -> T? { nil }
}
extension View {
  public func pyreonShows<T>(_ mutation: PyreonMutation<T>) -> some View { self }
}
`

export const STREAM_SWIFT_STUBS = `// PyreonStream — what a \`useStream\` decl emits. Mirrors the REAL
// @pyreon/http/native/swift/PyreonStream.swift surface the emit touches: the
// @Observable result fields are private(set), the run methods are
// \`@MainActor async\`, the decoders are static factories returning throwing
// closures, and the reconnect struct's init is fully defaulted. ONE deliberate
// omission: the runtime's \`session: URLSession = .shared\` parameter. The emit
// never passes it, and naming URLSession here would need FoundationNetworking
// on Linux for EVERY stubbed file, not only the ones that fetch.
public struct PyreonSseMessage: Equatable, Sendable {
  public var type: String
  public var data: String
  public var id: String
  public var retry: Int?
  public init(type: String, data: String, id: String, retry: Int?) { self.type = type; self.data = data; self.id = id; self.retry = retry }
}
public struct PyreonStreamReconnect: Equatable, Sendable {
  public init(attempts: Int = 5, delay: Int = 1000, maxDelay: Int = 30_000, onEnd: Bool = false) {}
}
public struct PyreonSseOptions: Sendable {
  public init(events: [String]? = nil, lastEventId: String? = nil, reconnect: PyreonStreamReconnect? = PyreonStreamReconnect()) {}
}
public struct PyreonStreamRequest: Sendable {
  public init(method: String = "GET", url: String, headers: [String: String] = [:], body: Data? = nil) {}
}
public struct PyreonSseEvent<T> {
  public var type: String
  public var data: T
  public var id: String
  public init(type: String, data: T, id: String) { self.type = type; self.data = data; self.id = id }
}
public enum PyreonStreamDecode {
  public static func sseJSON<T: Decodable>(_ type: T.Type) -> (PyreonSseMessage) throws -> PyreonSseEvent<T> { fatalError() }
  public static func sseText() -> (PyreonSseMessage) throws -> PyreonSseEvent<String> { fatalError() }
  public static func ndjson<T: Decodable>(_ type: T.Type) -> (String) throws -> T { fatalError() }
}
public final class PyreonStream<E> {
  public private(set) var events: [E] = []
  public private(set) var latest: E?
  public private(set) var status: String = "idle"
  public private(set) var error: Error?
  public private(set) var restartTick: Int = 0
  public let maxEvents: Int
  public init(maxEvents: Int = 1000) { self.maxEvents = maxEvents }
  public func begin() {}
  public func push(_ event: E) {}
  public func fail(_ failure: Error) {}
  public func abort() {}
  public func restart() {}
  public func idle() {}
  @MainActor public func runSse(_ request: PyreonStreamRequest, options: PyreonSseOptions = PyreonSseOptions(), accept: String = "text/event-stream", onEvent: ((E) -> Void)? = nil, decode: @escaping (PyreonSseMessage) throws -> E) async {}
  @MainActor public func runNdjson(_ request: PyreonStreamRequest, accept: String = "application/x-ndjson", onEvent: ((E) -> Void)? = nil, decode: @escaping (String) throws -> E) async {}
}
`

export const QUERY_KOTLIN_STUBS = `// PyreonQuery — mirror of @pyreon/native-runtime-kotlin's PyreonQuery.kt.
// The cached data container a \`useQuery\` decl emits: MutableState fields
// (\`data\`/\`error\`/\`isPending\`/\`isFetching\` — the emit reads \`.value\`),
// the suspend \`run\` the emit's LaunchedEffect hands the request and a
// launcher to (\`refetch\` re-runs it), and a ctor taking
// \`queryKey\` + defaulted \`staleMillis\`. Signatures track the runtime exactly.
// PyreonQueryCache is the query client a feature mutation settles through.
class PyreonQueryRollback {
  fun rollback() {}
}
object PyreonQueryCache {
  var maxEntries: Int = 100
  val count: Int get() = 0
  val liveCount: Int get() = 0
  fun invalidate(key: String) {}
  fun clearAll() {}
  fun clear() {}
  fun invalidateQueries(root: String) {}
  fun invalidateQueries(key: String, exact: Boolean) {}
  fun invalidateAllQueries() {}
  inline fun <reified T> setQueryData(key: String, noinline update: (T) -> T): PyreonQueryRollback? = null
  suspend fun <T> settleMutation(invalidating: String, rollback: PyreonQueryRollback? = null, operation: suspend () -> T): T = operation()
}
class PyreonQueryDataUndefined(val queryHash: String) : Exception(queryHash)
class PyreonQuery<T>(queryKey: String, val staleMillis: Long = 0) : RememberObserver {
  var queryKey: String = queryKey
    private set
  val data: MutableState<T?> = mutableStateOf(null)
  val error: MutableState<Throwable?> = mutableStateOf(null)
  val isPending: MutableState<Boolean> = mutableStateOf(false)
  val isFetching: MutableState<Boolean> = mutableStateOf(false)
  val isStale: Boolean get() = true
  fun setKey(key: String) {}
  fun begin() {}
  fun resolve(value: T) {}
  fun reject(e: Throwable) {}
  suspend fun run(launch: (suspend () -> Unit) -> Unit, fetcher: suspend () -> T) {}
  fun refetch() {}
  fun dispose() {}
  override fun onRemembered() {}
  override fun onForgotten() {}
  override fun onAbandoned() {}
}

`

export const MUTATION_KOTLIN_STUBS = `// PyreonMutation — mirror of @pyreon/query/native/kotlin/.../PyreonMutation.kt:
// MutableState result fields (read \`.value\`), \`begin\` on the calling thread,
// and the suspend \`run\` / \`runAsync\` the call site launches.
class PyreonMutationCallbacks<T>(val onSuccess: ((T) -> Unit)? = null, val onError: ((Throwable) -> Unit)? = null, val onSettled: ((T?, Throwable?) -> Unit)? = null)
typealias PyreonMutationCallbacksOrEmpty<T> = PyreonMutationCallbacks<T?>
class PyreonMutationFlight
class PyreonMutation<T>(perUser: Boolean = true) {
  val data: MutableState<T?> = mutableStateOf(null)
  val error: MutableState<Throwable?> = mutableStateOf(null)
  val status: MutableState<String> = mutableStateOf("idle")
  val isIdle: MutableState<Boolean> = mutableStateOf(true)
  val isPending: MutableState<Boolean> = mutableStateOf(false)
  val isSuccess: MutableState<Boolean> = mutableStateOf(false)
  val isError: MutableState<Boolean> = mutableStateOf(false)
  fun reset() {}
  fun begin(): PyreonMutationFlight = PyreonMutationFlight()
  suspend fun <R> run(mine: PyreonMutationFlight, input: R, operation: suspend (R) -> T, options: PyreonMutationCallbacks<T> = PyreonMutationCallbacks(), call: PyreonMutationCallbacks<T> = PyreonMutationCallbacks()) {}
  suspend fun <R> runAsync(input: R, operation: suspend (R) -> T, options: PyreonMutationCallbacks<T> = PyreonMutationCallbacks(), call: PyreonMutationCallbacks<T> = PyreonMutationCallbacks()): T = operation(input)
  suspend fun <R> runOrEmpty(mine: PyreonMutationFlight, input: R, operation: suspend (R) -> T?, options: PyreonMutationCallbacksOrEmpty<T> = PyreonMutationCallbacks(), call: PyreonMutationCallbacksOrEmpty<T> = PyreonMutationCallbacks()) {}
  suspend fun <R> runAsyncOrEmpty(input: R, operation: suspend (R) -> T?, options: PyreonMutationCallbacksOrEmpty<T> = PyreonMutationCallbacks(), call: PyreonMutationCallbacksOrEmpty<T> = PyreonMutationCallbacks()): T? = operation(input)
}

`

export const STREAM_KOTLIN_STUBS = `// PyreonStream — mirror of @pyreon/http/native/kotlin/.../PyreonStream.kt, the
// surface a \`useStream\` decl emits: MutableState result fields (read
// \`.value\`), \`restartTick\` the DisposableEffect keys on, and start/stop.
// \`delay\`/\`maxDelay\` are Long and \`retry\` is Long? — as in the runtime. The
// optional \`transport\` parameter is omitted: the emit never passes it.
data class PyreonSseMessage(val type: String, val data: String, val id: String, val retry: Long?)
data class PyreonStreamReconnect(val attempts: Long = 5L, val delay: Long = 1000, val maxDelay: Long = 30_000, val onEnd: Boolean = false)
data class PyreonSseOptions(val events: List<String>? = null, val lastEventId: String? = null, val reconnect: PyreonStreamReconnect? = PyreonStreamReconnect())
data class PyreonStreamRequest(val method: String = "GET", val url: String, val headers: Map<String, String> = emptyMap(), val body: String? = null)
data class PyreonSseEvent<T>(val type: String, val data: T, val id: String)
// The main-looper executor (PyreonStreamAndroid.kt) the emit hands the container.
object PyreonStreamMain : java.util.concurrent.Executor {
  override fun execute(command: Runnable) {}
}
class PyreonStream<E>(val maxEvents: Long = 1000L, main: java.util.concurrent.Executor = java.util.concurrent.Executor { it.run() }) {
  val events: MutableState<List<E>> = mutableStateOf(emptyList())
  val latest: MutableState<E?> = mutableStateOf(null)
  val status: MutableState<String> = mutableStateOf("idle")
  val error: MutableState<Throwable?> = mutableStateOf(null)
  val restartTick: MutableState<Int> = mutableStateOf(0)
  fun begin() {}
  fun push(event: E) {}
  fun fail(failure: Throwable) {}
  fun abort() {}
  fun restart() {}
  fun stop() {}
  fun idle() {}
  fun startSse(request: PyreonStreamRequest, options: PyreonSseOptions = PyreonSseOptions(), accept: String = "text/event-stream", onEvent: ((E) -> Unit)? = null, decode: (PyreonSseMessage) -> E) {}
  fun startNdjson(request: PyreonStreamRequest, accept: String = "application/x-ndjson", onEvent: ((E) -> Unit)? = null, decode: (String) -> E) {}
}

`

export const INFINITE_SWIFT_STUBS = `// PyreonInfiniteQuery — mirrors @pyreon/query/native/swift/PyreonInfiniteQuery.swift:
// private(set) result fields, the two harness closures, and the resolve/reject report-back.
public struct PyreonInfiniteData<Page> {
  public let pages: [Page]
  public let pageParams: [String]
  public init(pages: [Page], pageParams: [String]) {}
}
public func pyreonPageParam<T>(_ value: T?) -> String? { value.map { String(describing: $0) } }
public final class PyreonInfiniteQuery<Page> {
  public private(set) var data: PyreonInfiniteData<Page>?
  public private(set) var error: Error?
  public private(set) var isPending: Bool = false
  public private(set) var isFetching: Bool = false
  public private(set) var isFetchingNextPage: Bool = false
  public private(set) var hasNextPage: Bool = false
  public let queryKey: String
  public let initialParam: String
  public var requestPage: ((String) -> Void)?
  public var getNextParam: ((Page) -> String?)?
  public private(set) var round = 0
  public init(queryKey: String, initialParam: String) { self.queryKey = queryKey; self.initialParam = initialParam }
  public func start() {}
  public func fetchNextPage() {}
  public func resolve(_ page: Page, param: String, began: Int? = nil) {}
  public func reject(_ failure: Error, began: Int? = nil) {}
}
`

export const INFINITE_KOTLIN_STUBS = `// PyreonInfiniteQuery — mirrors @pyreon/query/native/kotlin/.../PyreonInfiniteQuery.kt.
class PyreonInfiniteData<Page>(val pages: List<Page>, val pageParams: List<String>)
fun pyreonPageParam(value: Any?): String? = value?.toString()
class PyreonInfiniteQuery<Page>(val queryKey: String, val initialParam: String) {
  val data: MutableState<PyreonInfiniteData<Page>?> = mutableStateOf(null)
  val error: MutableState<Throwable?> = mutableStateOf(null)
  val isPending: MutableState<Boolean> = mutableStateOf(false)
  val isFetching: MutableState<Boolean> = mutableStateOf(false)
  val isFetchingNextPage: MutableState<Boolean> = mutableStateOf(false)
  val hasNextPage: MutableState<Boolean> = mutableStateOf(false)
  var requestPage: ((String) -> Unit)? = null
  var getNextParam: ((Page) -> String?)? = null
  val round: Int = 0
  fun start() {}
  fun fetchNextPage() {}
  fun resolve(page: Page, param: String, began: Int? = null) {}
  fun reject(failure: Throwable, began: Int? = null) {}
}

`

export const queryStubs: StubAugmentation = {
  swift: (source) =>
    (/\bPyreonQuery(Cache|DataUndefined)?\b/.test(source) ? QUERY_SWIFT_STUBS : '') +
    (/\bPyreonMutation\b/.test(source) ? MUTATION_SWIFT_STUBS : '') +
    (/\bPyreonStream\b/.test(source) ? STREAM_SWIFT_STUBS : '') +
    (/\bPyreonInfiniteQuery\b/.test(source) ? INFINITE_SWIFT_STUBS : ''),
  kotlin: (source) =>
    (/\bPyreonQuery(Cache|DataUndefined)?\b/.test(source) ? QUERY_KOTLIN_STUBS : '') +
    (/\bPyreonMutation\b/.test(source) ? MUTATION_KOTLIN_STUBS : '') +
    (/\bPyreonStream\b/.test(source) ? STREAM_KOTLIN_STUBS : '') +
    (/\bPyreonInfiniteQuery\b/.test(source) ? INFINITE_KOTLIN_STUBS : ''),
}
