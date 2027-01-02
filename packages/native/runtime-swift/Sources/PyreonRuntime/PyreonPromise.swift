import Foundation

/// JavaScript's `Promise` for emitted code: what an async function of the app gives.
///
/// The web's contract, kept here:
///
/// - the work of a promise starts when it is made, and goes on when the screen that started it is gone;
/// - `wait()` (`await p`) gives the value or throws the error, as often as it is asked, and what stands after it runs
///   later, never at once — also when the promise has settled already;
/// - an error that nobody waits for is printed, as a browser prints an unhandled rejection. It never ends the app.
///
/// The error is the Swift `Error` that was thrown, unchanged. Everything runs on the main actor.
public final class PyreonPromise<T>: @unchecked Sendable {
    private var outcome: Result<T, Error>?
    private var waiting: [(Result<T, Error>) -> Void] = []
    private var isHeard = false

    /// `async () => { … }`: the part of a function that stands after what it did at the call.
    @discardableResult
    public init(@_implicitSelfCapture _ work: @escaping @MainActor () async throws -> T) {
        let run = PyreonAsyncWork(work: work)
        _Concurrency.Task { @MainActor in
            do {
                self.settle(.success(try await run.work()))
            } catch {
                self.settle(.failure(error))
            }
        }
    }

    /// `new Promise((resolve, reject) => { … })`: `start` runs at once, and the first of the two calls counts.
    @discardableResult
    public init(start: (_ resolve: @escaping (T) -> Void, _ reject: @escaping (Error) -> Void) throws -> Void) {
        do {
            try start({ self.settle(.success($0)) }, { self.settle(.failure($0)) })
        } catch {
            settle(.failure(error))
        }
    }

    private init(outcome: Result<T, Error>?) {
        if let outcome { settle(outcome) }
    }

    /// A promise with its value: `Promise.resolve(value)`, and an async function that waits for nothing.
    public static func resolve(_ value: T) -> PyreonPromise<T> { PyreonPromise(outcome: .success(value)) }

    /// A promise with its error: `Promise.reject(error)`, and an async function that throws before it waits.
    public static func reject(_ error: Error) -> PyreonPromise<T> { PyreonPromise(outcome: .failure(error)) }

    /// `await p`.
    @discardableResult
    @MainActor
    public func wait() async throws -> T {
        isHeard = true
        if let outcome {
            await _Concurrency.Task.yield()
            return try outcome.get()
        }

        return try await withCheckedThrowingContinuation { next in
            waiting.append { next.resume(with: $0) }
        }
    }

    /// `p.then(done)`.
    @discardableResult
    public func then<R>(@_implicitSelfCapture _ done: @escaping @MainActor (T) async throws -> R) -> PyreonPromise<R> {
        isHeard = true
        return PyreonPromise<R> { try await done(try await self.wait()) }
    }

    /// `p.then(done, failed)`: an error of `done` itself does not reach `failed`.
    @discardableResult
    public func then<R>(
        @_implicitSelfCapture _ done: @escaping @MainActor (T) async throws -> R,
        @_implicitSelfCapture _ failed: @escaping @MainActor (Error) async throws -> R
    ) -> PyreonPromise<R> {
        isHeard = true
        return PyreonPromise<R> {
            let value: T
            do { value = try await self.wait() } catch { return try await failed(error) }
            return try await done(value)
        }
    }

    /// `p.catch(failed)`, where `failed` gives a value of the same type.
    @discardableResult
    public func `catch`(@_implicitSelfCapture _ failed: @escaping @MainActor (Error) async throws -> T) -> PyreonPromise<T> {
        isHeard = true
        return PyreonPromise {
            do { return try await self.wait() } catch { return try await failed(error) }
        }
    }

    /// `p.catch(failed)`, where `failed` gives nothing: after an error the value is `undefined`, as on the web.
    @discardableResult
    public func caught(@_implicitSelfCapture _ failed: @escaping @MainActor (Error) async throws -> Void) -> PyreonPromise<T?> {
        isHeard = true
        return PyreonPromise<T?> {
            do { return try await self.wait() } catch {
                try await failed(error)
                return nil
            }
        }
    }

    /// `p.finally(done)`: the value or the error passes through, unless `done` throws.
    @discardableResult
    public func finally(@_implicitSelfCapture _ done: @escaping @MainActor () async throws -> Void) -> PyreonPromise<T> {
        isHeard = true
        return PyreonPromise {
            do {
                let value = try await self.wait()
                try await done()
                return value
            } catch {
                if case .success = self.outcome { throw error }
                try await done()
                throw error
            }
        }
    }

    /// `Promise.all(promises)`: every value in its place, or the first error.
    public static func all(_ promises: [PyreonPromise<T>]) -> PyreonPromise<[T]> {
        let joined = PyreonPromise<[T]>(outcome: promises.isEmpty ? .success([]) : nil)
        var values: [Int: T] = [:]
        for (at, promise) in promises.enumerated() {
            promise.hear { result in
                switch result {
                case .success(let value):
                    values[at] = value
                    if values.count == promises.count { joined.settle(.success(promises.indices.compactMap { values[$0] })) }
                case .failure(let error):
                    joined.settle(.failure(error))
                }
            }
        }

        return joined
    }

    /// `Promise.race(promises)`: whatever the first of them gives.
    public static func race(_ promises: [PyreonPromise<T>]) -> PyreonPromise<T> {
        let first = PyreonPromise<T>(outcome: nil)
        for promise in promises { promise.hear { first.settle($0) } }

        return first
    }

    /// The same promise without its value, for a list of promises of several types.
    public var done: PyreonPromise<Void> {
        let end = PyreonPromise<Void>(outcome: nil)
        hear { end.settle($0.map { _ in }) }

        return end
    }

    private func hear(_ listener: @escaping (Result<T, Error>) -> Void) {
        isHeard = true
        if let outcome { listener(outcome) } else { waiting.append(listener) }
    }

    private func settle(_ result: Result<T, Error>) {
        guard outcome == nil else { return }
        outcome = result
        let listeners = waiting
        waiting = []
        for listener in listeners { listener(result) }
        guard case .failure(let error) = result, !isHeard else { return }
        // Who made the promise may still ask for it in the same turn, or in the work that this turn starts.
        DispatchQueue.main.async {
            DispatchQueue.main.async {
                if !self.isHeard { pyreonUnheard(error) }
            }
        }
    }
}

extension PyreonPromise where T == Void {
    /// `new Promise((resolve) => setTimeout(resolve, 500))`: a promise without a value, whose `resolve` takes none.
    @discardableResult
    public static func starting(_ start: (_ resolve: @escaping () -> Void, _ reject: @escaping (Error) -> Void) throws -> Void) -> PyreonPromise<Void> {
        PyreonPromise<Void>(start: { resolve, reject in try start({ resolve(()) }, reject) })
    }
}

/// An error that nobody waits for is printed, as a browser prints an unhandled rejection. It never ends the app.
public func pyreonUnheard(_ error: Error) {
    print("[Pyreon] Unhandled error in an async handler: \(error)")
}

/// Carries the work of a promise into the task that runs it on the main actor.
private struct PyreonAsyncWork<T>: @unchecked Sendable {
    let work: @MainActor () async throws -> T
}

/// `await x`, where the source does not say whether `x` is a promise.
@discardableResult
@MainActor
public func pyreonAwait<T>(_ promise: PyreonPromise<T>) async throws -> T { try await promise.wait() }

@discardableResult
@MainActor
public func pyreonAwait<T>(_ promise: PyreonPromise<T>?) async throws -> T? { try await promise?.wait() }

@_disfavoredOverload
@discardableResult
@MainActor
public func pyreonAwait<T>(_ value: T) async throws -> T {
    await _Concurrency.Task.yield()
    return value
}
