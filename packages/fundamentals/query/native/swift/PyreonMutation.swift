// PyreonMutation — the SwiftUI side of `useMutation`: a request made when
// something HAPPENS (a submit, a save), as opposed to `PyreonQuery`'s read at
// mount. Mirrors the web `useMutation` result contract:
//
//     m.mutate(vars)         // fire and forget — the state carries the outcome
//     m.mutateAsync(vars)    // the same, awaited: resolves the data, throws the failure
//     m.data / m.error       // the latest mutation's outcome (cleared when the next begins)
//     m.isPending / m.isSuccess / m.isError / m.isIdle / m.status
//     m.reset()              // back to idle
//
// An operation that may answer with NO CONTENT (`@pyreon/feature`'s create /
// update, where the web's helper resolves `undefined` for a 204) uses the
// `orEmpty:` entry points: the operation returns `T?`, a `nil` is a SUCCESS
// with no data (`status == "success"`, `data == nil`), and the callbacks
// (`PyreonMutationCallbacksOrEmpty`) receive `T?` — `onSuccess` fires for it,
// as the web's `onSuccess(undefined)` does.
//
// ## Transport-agnostic on purpose
//
// The container owns the STATE MACHINE and the callback order; the request is
// an injected `operation`. The compiler builds the request at the CALL SITE —
// as an argument, so every runtime value (a typed email, a token) is read at
// the moment the web reads it, before the handler moves on — and passes it in
// as `input`, with the send + decode as `operation`. That keeps this file free
// of the base runtime's HTTP types, unit-testable with a stub operation, and
// one-for-one with the Kotlin twin.
//
// ## Semantics (TanStack Query's MutationObserver, which the web wraps)
//
// - The LATEST call owns the state. Each `mutate` bumps a generation; an older
//   call that settles after a newer one started writes nothing and fires none
//   of its CALL-level callbacks — the stale-resolution class a slow first save
//   clobbering a fast second one would otherwise be.
// - Callback order: the `useMutation` options' `onSuccess` / `onError`, then
//   their `onSettled`, THEN the state update, then the call's own `onSuccess`
//   / `onError` and `onSettled` (latest call only).
// - When the page leaves, the request goes on, and so do the options' callbacks:
//   a save says that it was saved, wherever the user is by then. The state is not
//   written any more, and what one `mutate(…)` call was given does not run, also
//   when another page covers this one, which is still there and shows the answer
//   when it comes back. The
//   page says that it has gone (`.pyreonShows(m)`): a weak reference could not,
//   because a callback that reads the page holds it, and the mutation with it.
// - `signOut()` ends every mutation in flight: it is idle, no callback runs, and
//   an awaited `mutateAsync` throws. `client.clear()` ends those of pages that are
//   no longer there. `perUser: false` keeps a mutation out of both.

import Foundation
import Observation
import PyreonRuntime
import SwiftUI

/// The callbacks one layer (the `useMutation` options, or one `mutate` call) contributes.
public struct PyreonMutationCallbacks<T> {
    public var onSuccess: ((T) -> Void)?
    public var onError: ((Error) -> Void)?
    public var onSettled: ((T?, Error?) -> Void)?

    public init(
        onSuccess: ((T) -> Void)? = nil,
        onError: ((Error) -> Void)? = nil,
        onSettled: ((T?, Error?) -> Void)? = nil
    ) {
        self.onSuccess = onSuccess
        self.onError = onError
        self.onSettled = onSettled
    }
}

/// The callbacks of an `orEmpty:` call, whose success may carry no data (a 204):
/// `onSuccess` receives `nil` for it. A separate type rather than
/// `PyreonMutationCallbacks<T?>`, whose `onSettled` would take a `T??`.
public struct PyreonMutationCallbacksOrEmpty<T> {
    public var onSuccess: ((T?) -> Void)?
    public var onError: ((Error) -> Void)?
    public var onSettled: ((T?, Error?) -> Void)?

    public init(
        onSuccess: ((T?) -> Void)? = nil,
        onError: ((Error) -> Void)? = nil,
        onSettled: ((T?, Error?) -> Void)? = nil
    ) {
        self.onSuccess = onSuccess
        self.onError = onError
        self.onSettled = onSettled
    }
}

extension PyreonMutationCallbacks {
    /// The same callbacks for the state machine, which settles `T?`. A plain
    /// operation never yields `nil`, so `onSuccess` always receives a value.
    var orEmpty: PyreonMutationCallbacksOrEmpty<T> {
        let success = onSuccess
        return PyreonMutationCallbacksOrEmpty(
            onSuccess: success.map { cb in { value in if let value { cb(value) } } },
            onError: onError,
            onSettled: onSettled
        )
    }
}

/// What an awaited `mutateAsync` throws when its mutation was ended before the answer came.
public struct PyreonMutationEnded: Error, CustomStringConvertible {
    public let description = "This mutation was ended by `signOut()` or `client.clear()`. One that must go on says `perUser: false`."
}

/// One call on its way, from `begin` until it has settled. The task holds it and the callbacks, and nothing else does.
@available(iOS 17.0, macOS 14.0, *)
private final class PyreonMutationFlight<T> {
    private weak var mutation: PyreonMutation<T>?
    private let perUser: Bool
    private let generation: Int
    private let round = PyreonQueryCache.shared.currentRound
    private var settled: () -> Void = {}

    /// Nothing of it runs any more.
    private(set) var hasEnded = false

    init(_ mutation: PyreonMutation<T>, _ generation: Int, perUser: Bool) {
        self.mutation = mutation
        self.generation = generation
        self.perUser = perUser
        if perUser { settled = PyreonUser.untilSignOut { [weak self] in self?.end() } }
    }

    /// The mutation, while its page is there and shows this call.
    private var shown: PyreonMutation<T>? {
        guard !hasEnded, let mutation, !mutation.pageHasLeft, mutation.generation == generation else { return nil }
        return mutation
    }

    private func end() {
        hasEnded = true
        if let mutation, mutation.generation == generation { mutation.reset() }
    }

    /// The answer is there. Any callback may end the mutation: what comes after it asks again.
    func land(_ answer: Result<T?, Error>, options: PyreonMutationCallbacksOrEmpty<T>, call: PyreonMutationCallbacksOrEmpty<T>) {
        defer { settled() }
        if perUser, mutation?.pageHasLeft ?? true, round != PyreonQueryCache.shared.currentRound { end() }
        tell(answer, options)
        guard let shown else { return }
        shown.show(answer)
        // A page that another one covers shows the answer when it comes back. The call was made on it, so nobody waits any more.
        if shown.isOnTop() { tell(answer, call) }
    }

    private func tell(_ answer: Result<T?, Error>, _ callbacks: PyreonMutationCallbacksOrEmpty<T>) {
        guard !hasEnded else { return }
        switch answer {
        case .success(let value):
            callbacks.onSuccess?(value)
            if !hasEnded { callbacks.onSettled?(value, nil) }
        case .failure(let failure):
            callbacks.onError?(failure)
            if !hasEnded { callbacks.onSettled?(nil, failure) }
        }
    }
}

/// Observable mutation container — the SwiftUI half of `useMutation`.
@available(iOS 17.0, macOS 14.0, *)
@Observable
public final class PyreonMutation<T> {
    /// The latest successful mutation's result.
    public private(set) var data: T?
    /// The latest failed mutation's error.
    public private(set) var error: Error?
    /// `idle` → `pending` → `success` | `error`, as on the web.
    public private(set) var status: String = "idle"

    public var isIdle: Bool { status == "idle" }
    public var isPending: Bool { status == "pending" }
    public var isSuccess: Bool { status == "success" }
    public var isError: Bool { status == "error" }

    /// Which call owns the state; bumped by every `mutate` and by `reset`.
    @ObservationIgnored fileprivate private(set) var generation = 0
    @ObservationIgnored var pageHasLeft = false
    /// Whether no other page covers the one of this mutation.
    @ObservationIgnored var isOnTop: () -> Bool = { true }
    @ObservationIgnored private let perUser: Bool

    public init(perUser: Bool = true) {
        self.perUser = perUser
    }

    /// Back to idle. A call still in flight settles without writing anything.
    public func reset() {
        generation += 1
        data = nil
        error = nil
        status = "idle"
    }

    /// Fire-and-forget: the web's `mutate(vars, callbacks)`. `input` is the
    /// already-built request, so it holds the values of the moment of the call.
    public func mutate<R>(
        _ input: R,
        _ operation: @escaping (R) async throws -> T,
        options: PyreonMutationCallbacks<T> = PyreonMutationCallbacks(),
        call: PyreonMutationCallbacks<T> = PyreonMutationCallbacks()
    ) {
        mutate(input, orEmpty: { try await operation($0) }, options: options.orEmpty, call: call.orEmpty)
    }

    /// `mutate` for an operation that may answer with no content: a `nil`
    /// result is a success with no data, and `onSuccess` receives `nil`.
    public func mutate<R>(
        _ input: R,
        orEmpty operation: @escaping (R) async throws -> T?,
        options: PyreonMutationCallbacksOrEmpty<T> = PyreonMutationCallbacksOrEmpty(),
        call: PyreonMutationCallbacksOrEmpty<T> = PyreonMutationCallbacksOrEmpty()
    ) {
        let flight = begin()
        // Spelled through its module: an app's own `Task` model shares this module and would shadow it.
        _Concurrency.Task { @MainActor in
            flight.land(await outcome(of: operation, for: input), options: options, call: call)
        }
    }

    /// The web's `mutateAsync(vars, callbacks)`: the same state machine, with
    /// the result returned and a failure thrown to the awaiting caller.
    @discardableResult
    @MainActor
    public func mutateAsync<R>(
        _ input: R,
        _ operation: @escaping (R) async throws -> T,
        options: PyreonMutationCallbacks<T> = PyreonMutationCallbacks(),
        call: PyreonMutationCallbacks<T> = PyreonMutationCallbacks()
    ) async throws -> T {
        // A plain operation never yields nil, so the unwrap cannot fail.
        try await mutateAsync(input, orEmpty: { try await operation($0) }, options: options.orEmpty, call: call.orEmpty)!
    }

    /// `mutateAsync` for an operation that may answer with no content: resolves
    /// `nil` for it (the web's `await mutateAsync(v)` is `undefined`).
    @discardableResult
    @MainActor
    public func mutateAsync<R>(
        _ input: R,
        orEmpty operation: @escaping (R) async throws -> T?,
        options: PyreonMutationCallbacksOrEmpty<T> = PyreonMutationCallbacksOrEmpty(),
        call: PyreonMutationCallbacksOrEmpty<T> = PyreonMutationCallbacksOrEmpty()
    ) async throws -> T? {
        let flight = begin()
        let answer = await outcome(of: operation, for: input)
        flight.land(answer, options: options, call: call)
        if flight.hasEnded { throw PyreonMutationEnded() }

        return try answer.get()
    }

    // MARK: - State machine

    // TanStack's reducer clears `data` on `pending` and on `error`: a new
    // mutation's state never carries the previous one's result.
    private func begin() -> PyreonMutationFlight<T> {
        generation += 1
        data = nil
        error = nil
        status = "pending"

        return PyreonMutationFlight(self, generation, perUser: perUser)
    }

    fileprivate func show(_ answer: Result<T?, Error>) {
        switch answer {
        case .success(let value):
            data = value
            error = nil
            status = "success"
        case .failure(let failure):
            data = nil
            error = failure
            status = "error"
        }
    }
}

private func outcome<R, T>(of operation: (R) async throws -> T?, for input: R) async -> Result<T?, Error> {
    do {
        return .success(try await operation(input))
    } catch let failure {
        return .failure(failure)
    }
}

/// Tells a mutation that its page has gone. SwiftUI lets go of this state with the page. One that another page covers is
/// still there, and is not on top.
@available(iOS 17.0, macOS 14.0, *)
private struct PyreonMutationPage<T>: ViewModifier {
    private final class Shown {
        var mutation: PyreonMutation<T>?

        deinit { mutation?.pageHasLeft = true }
    }
    let mutation: PyreonMutation<T>
    @State private var shown = Shown()
    @Environment(\.pyreonPage) private var page

    func body(content: Content) -> some View {
        content.onAppear {
            shown.mutation = mutation
            mutation.isOnTop = { [page] in page?.isOnTop ?? true }
        }
    }
}

@available(iOS 17.0, macOS 14.0, *)
extension View {
    /// The page that shows `mutation`, which is told when the page has gone.
    public func pyreonShows<T>(_ mutation: PyreonMutation<T>) -> some View {
        modifier(PyreonMutationPage(mutation: mutation))
    }
}
