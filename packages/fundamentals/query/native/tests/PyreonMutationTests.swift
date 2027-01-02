// Smoke tests for PyreonMutation — the `useMutation` state machine and
// TanStack's callback order, the Swift twin of PyreonMutationTest.kt.

import Foundation
import PyreonRuntime

private struct Boom: Error {}

/// A mutation whose answer comes when the test says so, and what its callbacks said.
@available(iOS 17.0, macOS 14.0, *)
@MainActor
private final class Save {
    let mutation: PyreonMutation<String>
    var log: [String] = []
    var awaited: Result<String, Error>?
    var onOptionsSuccess: () -> Void = {}
    private var waiting: [CheckedContinuation<String, Error>] = []

    init(perUser: Bool = true) { mutation = PyreonMutation(perUser: perUser) }

    private func callbacks(_ layer: String, then: @escaping () -> Void = {}) -> PyreonMutationCallbacks<String> {
        PyreonMutationCallbacks(
            onSuccess: { _ in self.log.append("\(layer) success"); then() },
            onError: { _ in self.log.append("\(layer) error") },
            onSettled: { _, _ in self.log.append("\(layer) settled") }
        )
    }

    private func send() async throws -> String {
        try await withCheckedThrowingContinuation { waiting.append($0) }
    }

    func mutate() {
        mutation.mutate((), { [self] in try await send() }, options: callbacks("options") { [self] in onOptionsSuccess() }, call: callbacks("call"))
    }

    func mutateAsync() {
        _Concurrency.Task { @MainActor in
            do {
                awaited = .success(try await mutation.mutateAsync((), { [self] in try await send() }, options: callbacks("options")))
            } catch let failure {
                awaited = .failure(failure)
            }
        }
    }

    func leave() { mutation.pageHasLeft = true }

    /// Another page is pushed over this one, or taken away again.
    func cover(_ covered: Bool) { mutation.isOnTop = { !covered } }

    /// Answers the first request that waits, and lets everything it starts run.
    func answer(_ result: Result<String, Error> = .success("saved")) async {
        for _ in 0..<100 where waiting.isEmpty { await _Concurrency.Task.yield() }
        waiting.removeFirst().resume(with: result)
        for _ in 0..<50 { await _Concurrency.Task.yield() }
    }

    /// Lets a request that was just made begin to wait.
    func sent() async { for _ in 0..<100 where waiting.isEmpty { await _Concurrency.Task.yield() } }
}

/// What a page has started goes on when the page leaves, and what ends it.
@available(iOS 17.0, macOS 14.0, *)
@MainActor
private func whatGoesOn() async {
    let options = ["options success", "options settled"]
    let all = options + ["call success", "call settled"]

    // The page has gone: the options' callbacks run, the call's do not, and the state is not written.
    let saved = Save()
    saved.mutate(); saved.leave(); await saved.answer()
    precondition(saved.log == options, "after the page: \(saved.log)")
    precondition(saved.mutation.isPending && saved.mutation.data == nil, "the state of a page that has gone stays")
    let failed = Save()
    failed.mutate(); failed.leave(); await failed.answer(.failure(Boom()))
    precondition(failed.log == ["options error", "options settled"], "a failure after the page: \(failed.log)")
    // Another page covers it: the same, and it shows the answer when it comes back.
    let covered = Save()
    covered.mutate(); covered.cover(true); await covered.answer()
    precondition(covered.log == options && covered.mutation.data == "saved", "below another page: \(covered.log)")
    covered.cover(false)
    covered.log = []; covered.mutate(); await covered.answer()
    precondition(covered.log == all, "on top again: \(covered.log)")
    let awaited = Save()
    awaited.mutateAsync(); await awaited.sent(); awaited.leave(); await awaited.answer()
    precondition((try? awaited.awaited?.get()) == "saved", "a handler that awaits goes on")
    precondition(PyreonUser.runningCount == 0, "what has settled is let go of")

    // `auth.signOut()`: idle at once, and nothing runs when the answer comes, with its page or without it.
    for left in [false, true] {
        for answer in [Result<String, Error>.success("saved"), .failure(Boom())] {
            let save = Save()
            save.mutate()
            if left { save.leave() }
            PyreonUser.signedOut()
            precondition(save.mutation.isIdle, "a sign-out leaves it idle")
            await save.answer(answer)
            precondition(save.log.isEmpty && save.mutation.isIdle, "nothing runs after a sign-out: \(save.log)")
            let asked = Save()
            asked.mutateAsync(); await asked.sent()
            PyreonUser.signedOut()
            await asked.answer(answer)
            guard case .failure(is PyreonMutationEnded) = asked.awaited, asked.log.isEmpty else { preconditionFailure("an awaited one throws") }
        }
    }
    let shared = Save(perUser: false)
    shared.mutate(); shared.leave(); PyreonUser.signedOut(); await shared.answer()
    precondition(shared.log == options, "`perUser: false` goes on: \(shared.log)")

    // A callback that signs the user out reaches its last line, and is the last one.
    let leaves = Save()
    leaves.onOptionsSuccess = { PyreonUser.signedOut(); leaves.log.append("last line") }
    leaves.mutate(); await leaves.answer()
    precondition(leaves.log == ["options success", "last line"] && leaves.mutation.isIdle, "its own callback: \(leaves.log)")

    // A call made after a sign-out is a new one, and runs to its end.
    let again = Save()
    again.mutate(); await again.sent()
    PyreonUser.signedOut()
    await again.answer()
    again.mutate(); await again.answer()
    precondition(again.log == all && again.mutation.data == "saved", "the next call: \(again.log)")

    // `client.clear()` ends the mutations of pages that have gone, and leaves one whose page is there alone.
    let shown = Save()
    shown.mutate(); PyreonQueryCache.shared.clear(); await shown.answer()
    precondition(shown.log == all, "its page is there: \(shown.log)")
    for clearFirst in [true, false] {
        let gone = Save()
        gone.mutate()
        if clearFirst { PyreonQueryCache.shared.clear(); gone.leave() } else { gone.leave(); PyreonQueryCache.shared.clear() }
        await gone.answer()
        precondition(gone.log.isEmpty && PyreonUser.runningCount == 0, "its page has gone: \(gone.log)")
    }
    let kept = Save(perUser: false)
    kept.mutate(); kept.leave(); PyreonQueryCache.shared.clear(); await kept.answer()
    precondition(kept.log == options, "`perUser: false` stays: \(kept.log)")
}

@available(iOS 17.0, macOS 14.0, *)
@MainActor
func runPyreonMutationTests() async {
    // Success: options callbacks BEFORE the state update, the call's after it.
    do {
        let m = PyreonMutation<String>()
        precondition(m.isIdle && m.status == "idle", "starts idle")
        var log: [String] = []
        let value = try? await m.mutateAsync(
            "req",
            { r in "ok:\(r)" },
            options: PyreonMutationCallbacks(
                onSuccess: { log.append("options.onSuccess:\($0):\(m.status)") },
                onSettled: { d, e in log.append("options.onSettled:\(d ?? "nil"):\(e == nil)") }
            ),
            call: PyreonMutationCallbacks(
                onSuccess: { log.append("call.onSuccess:\($0):\(m.status)") },
                onSettled: { d, _ in log.append("call.onSettled:\(d ?? "nil")") }
            )
        )
        precondition(value == "ok:req" && m.isSuccess && m.data == "ok:req", "success state")
        precondition(
            log == [
                "options.onSuccess:ok:req:pending",
                "options.onSettled:ok:req:true",
                "call.onSuccess:ok:req:success",
                "call.onSettled:ok:req",
            ],
            "callback order: \(log)"
        )
    }
    // Failure: mutateAsync throws to the caller and records the error.
    do {
        let m = PyreonMutation<Int>()
        var errors = 0
        do {
            _ = try await m.mutateAsync((), { _ in throw Boom() }, options: PyreonMutationCallbacks(onError: { _ in errors += 1 }))
            preconditionFailure("must throw")
        } catch {
            precondition(error is Boom, "rethrows the failure")
        }
        precondition(m.isError && m.data == nil && errors == 1, "error state + options.onError")
    }
    // Fire-and-forget mutate: the state settles on its own Task.
    do {
        let m = PyreonMutation<Int>()
        m.mutate(5, { v in v * 2 })
        precondition(m.isPending, "mutate begins synchronously")
        for _ in 0..<100 where !m.isSuccess { await Task.yield() }
        precondition(m.data == 10, "mutate settled to 10, got \(String(describing: m.data))")
    }
    // A slow first call settling after a newer one began writes nothing.
    do {
        let m = PyreonMutation<String>()
        var stale = 0
        var fresh = 0
        m.mutate("a", { r in
            try await Task.sleep(nanoseconds: 50_000_000)
            return r
        }, call: PyreonMutationCallbacks(onSuccess: { _ in stale += 1 }))
        m.mutate("b", { r in r }, call: PyreonMutationCallbacks(onSuccess: { _ in fresh += 1 }))
        try? await Task.sleep(nanoseconds: 200_000_000)
        precondition(m.data == "b" && fresh == 1 && stale == 0, "newest call owns the state")
    }
    // The task does not hold the container, and the options' callbacks run without it.
    do {
        var fired = 0
        var m: PyreonMutation<Int>? = PyreonMutation<Int>()
        weak var held = m
        m?.mutate(1, { v in
            try await Task.sleep(nanoseconds: 50_000_000)
            return v
        }, options: PyreonMutationCallbacks(onSuccess: { _ in fired += 1 }))
        m = nil
        precondition(held == nil, "a mutation on its way does not hold its container")
        try? await Task.sleep(nanoseconds: 200_000_000)
        precondition(fired == 1, "the options' callback runs without the container")
    }
    await whatGoesOn()
    // No content (a 204 on `@pyreon/feature`'s create / update): an `orEmpty:` nil is a SUCCESS with no data,
    // and onSuccess fires with nil — the web's `onSuccess(undefined)`.
    do {
        let m = PyreonMutation<String>()
        var log: [String] = []
        let value = try? await m.mutateAsync(
            "req",
            orEmpty: { _ in nil },
            options: PyreonMutationCallbacksOrEmpty(
                onSuccess: { log.append("options.onSuccess:\($0 ?? "nil")") },
                onSettled: { d, e in log.append("options.onSettled:\(d ?? "nil"):\(e == nil)") }
            ),
            call: PyreonMutationCallbacksOrEmpty(onSuccess: { log.append("call.onSuccess:\($0 ?? "nil"):\(m.status)") })
        )
        precondition(value == .some(nil), "mutateAsync resolves nil, not a throw: \(String(describing: value))")
        precondition(m.isSuccess && m.data == nil && m.error == nil, "no content is success with no data")
        precondition(
            log == ["options.onSuccess:nil", "options.onSettled:nil:true", "call.onSuccess:nil:success"],
            "no-content callbacks: \(log)"
        )
        // A value through the same entry point is an ordinary success.
        m.mutate("x", orEmpty: { r in "ok:\(r)" })
        for _ in 0..<100 where m.data == nil { await Task.yield() }
        precondition(m.isSuccess && m.data == "ok:x", "orEmpty with data")
    }
    print("[PyreonMutationTests] all smoke tests passed")
}
