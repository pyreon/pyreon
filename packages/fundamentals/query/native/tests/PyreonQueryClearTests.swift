// `queryClient.clear()` on iOS (`PyreonQueryCache.clear()`), case for case with the `clear()` tests of PyreonQueryTest.kt. Compiled with
// ../swift/*.swift and run from PyreonQueryTests' `@main` chain.

import Foundation
import PyreonRuntime

private func check(_ cond: Bool, _ message: String) {
    if !cond { fatalError("PyreonQueryClearTests: \(message)") }
}

private struct Offline: Error {}

/// Long enough for work on the main actor that must NOT happen.
@MainActor
private func settle() async {
    for _ in 0..<5 { try? await _Concurrency.Task.sleep(nanoseconds: 2_000_000) }
}

@MainActor
func runPyreonQueryClearTests() async {
    guard #available(iOS 17.0, macOS 14.0, *) else { return }
    await clearEmptiesWhatIsOnScreen()
    await aCutOffQueryComesBack()
    await whatWasOnItsWaySettlesNothing()
    await whatWasAskedForJustBeforeDoesNotStart()
    await anOptimisticWriteFromBeforeIsNotRolledBack()
    await clearFromAnotherThread()
}

@available(iOS 17.0, macOS 14.0, *)
@MainActor
private func clearEmptiesWhatIsOnScreen() async {
    let cache = PyreonQueryCache()
    let calls = Calls()
    let one = PyreonQuery<Int>(queryKey: "one", staleSeconds: 60, cache: cache)
    await one.run { calls.next(1) }
    let failed = PyreonQuery<Int>(queryKey: "failed", cache: cache)
    await failed.run { _ = calls.next(0); throw Offline() }
    // Not `enabled`: it shows what the cache has and never registered a request.
    let idle = PyreonQuery<Int>(queryKey: "one", staleSeconds: 60, cache: cache)
    check(one.data == 1 && idle.data == 1 && failed.error != nil, "on screen")
    check(cache.count == 1 && cache.liveCount == 2, "one entry, two live queries")
    cache.clear()
    check(one.data == nil && idle.data == nil && failed.error == nil, "data and error leave the screen")
    check(!one.isPending && !one.isFetching && !failed.isFetching, "nothing is loading")
    check(cache.count == 0 && cache.liveCount == 0, "the cache is empty, no query is live")
    _ = await cache.invalidateAllQueries().value
    _ = await cache.invalidateQueries("one").value
    await settle()
    check(calls.count == 2 && one.data == nil, "nothing asks by itself, and an invalidation does not reach a cut off query")
    check(cache.setQueryData("one", as: Int.self) { $0 + 1 } == nil, "there is nothing to patch")
}

@available(iOS 17.0, macOS 14.0, *)
@MainActor
private func aCutOffQueryComesBack() async {
    let cache = PyreonQueryCache()
    let calls = Calls()
    let one = PyreonQuery<Int>(queryKey: "one", staleSeconds: 60, cache: cache)
    await one.run { calls.next(1) }
    cache.clear()
    await one.refetch()?.value
    check(one.data == 1 && calls.count == 2, "its own refetch() loads it again")
    check(cache.liveCount == 1, "and it is live again")
    await cache.invalidateQueries("one").value
    check(calls.count == 3, "so an invalidation reaches it")

    cache.clear()
    one.setKey("two")
    await one.run { calls.next(2) }
    check(one.data == 2 && cache.liveCount == 1, "a new key loads it")

    cache.clear()
    await one.run { calls.next(3) }
    check(one.data == 3, "its screen opening again loads it")

    // Another screen loaded the key since: opening again takes that, without a request.
    cache.clear()
    let other = PyreonQuery<Int>(queryKey: "two", staleSeconds: 60, cache: cache)
    await other.run { 4 }
    let before = calls.count
    await one.run { calls.next(5) }
    check(one.data == 4 && calls.count == before, "a fresh entry is shown without a request")
}

@available(iOS 17.0, macOS 14.0, *)
@MainActor
private func whatWasOnItsWaySettlesNothing() async {
    // The first run, and a refetch, each with an answer and with a failure.
    for failing in [false, true] {
        for refetching in [false, true] {
            let what = "\(refetching ? "refetch" : "first run"), \(failing ? "a failure" : "an answer")"
            let cache = PyreonQueryCache()
            let gates = Gates()
            let q = PyreonQuery<Int>(queryKey: "k", cache: cache)
            var loaded = !refetching
            let fetcher: () async throws -> Int = {
                if !loaded { loaded = true; return 1 }
                return try await gates.wait()
            }
            var running: _Concurrency.Task<Void, Never>?
            if refetching {
                await q.run(fetcher)
                running = q.refetch()
            } else {
                running = _Concurrency.Task { @MainActor in await q.run(fetcher) }
            }
            await gates.waitUntil(1)
            check(q.isFetching, "\(what): on its way")
            cache.clear()
            check(!q.isFetching && !q.isPending && q.data == nil, "\(what): the query is empty at once")
            gates.release(0, with: failing ? .failure(Offline()) : .success(7))
            await running?.value
            check(q.data == nil && q.error == nil && cache.count == 0, "\(what): it settles nothing, on screen or in the cache")
        }
    }

    // Asked again in between: the answer from before is not the one that counts.
    do {
        let cache = PyreonQueryCache()
        let gates = Gates()
        let q = PyreonQuery<Int>(queryKey: "k", cache: cache)
        let old = _Concurrency.Task { @MainActor in await q.run { try await gates.wait() } }
        await gates.waitUntil(1)
        cache.clear()
        let new = q.refetch()
        await gates.waitUntil(2)
        gates.release(0, with: .success(1))
        await old.value
        check(q.data == nil && q.isPending && cache.count == 0, "the answer from before the clear is dropped")
        gates.release(1, with: .success(2))
        await new?.value
        check(q.data == 2 && cache.count == 1, "the one from after it counts")
    }

    // Its screen has just gone: the query is in no list any more, the request still ends.
    for answer in [Result<Int, Error>.success(7), .failure(Offline())] {
        let cache = PyreonQueryCache()
        let gates = Gates()
        let q = PyreonQuery<Int>(queryKey: "k", cache: cache)
        let running = _Concurrency.Task { @MainActor in await q.run { try await gates.wait() } }
        await gates.waitUntil(1)
        cache.unregister(ObjectIdentifier(q))
        cache.clear()
        gates.release(0, with: answer)
        await running.value
        check(cache.count == 0 && q.data == nil && q.error == nil, "a request of a screen that has gone writes nothing")
    }
}

@available(iOS 17.0, macOS 14.0, *)
@MainActor
private func whatWasAskedForJustBeforeDoesNotStart() async {
    let cache = PyreonQueryCache()
    let calls = Calls()
    let q = PyreonQuery<Int>(queryKey: "k", staleSeconds: 60, cache: cache)
    await q.run { calls.next(1) }
    let refetch = q.refetch()
    let invalidation = cache.invalidateQueries("k")
    cache.clear()
    await refetch?.value
    await invalidation.value
    await settle()
    check(calls.count == 1, "a refetch and an invalidation from right before the clear send nothing")
    check(q.data == nil && cache.count == 0 && cache.liveCount == 0, "and the query stays cut off")
}

@available(iOS 17.0, macOS 14.0, *)
@MainActor
private func anOptimisticWriteFromBeforeIsNotRolledBack() async {
    let cache = PyreonQueryCache()
    let calls = Calls()
    let q = PyreonQuery<Int>(queryKey: "todo:1", staleSeconds: 60, cache: cache)
    await q.run { calls.next(10) }
    let rollback = cache.setQueryData("todo:1", as: Int.self) { _ in 11 }
    check(q.data == 11, "optimistic")
    cache.clear()
    do {
        _ = try await cache.settleMutation(invalidating: "todo", rollback: rollback) { () async throws -> Int in throw Offline() }
        check(false, "a failed mutation throws")
    } catch {}
    check(q.data == nil && cache.count == 0, "the rollback writes nothing back, on screen or into the cache")

    // It loaded again since: a rollback from before does not touch what is there now.
    let older = cache.setQueryData("todo:1", as: Int.self) { $0 }
    check(older == nil, "nothing to patch")
    await q.refetch()?.value
    let patch = cache.setQueryData("todo:1", as: Int.self) { _ in 12 }
    cache.clear()
    await q.run { calls.next(20) }
    patch?.rollback()
    check(q.data == 20 && cache.lookup("todo:1", as: Int.self)?.value == 20, "what was loaded after the clear stays")

    // After a sign-out a rollback does not run: what was loaded since stays, and is asked for again.
    let undo = cache.setQueryData("todo:1", as: Int.self) { _ in 21 }
    PyreonUser.signedOut()
    cache.write("todo:1", 30)
    undo?.rollback()
    let kept = cache.lookup("todo:1", as: Int.self)
    check(kept?.value == 30 && kept?.ageSeconds == .infinity, "a sign-out takes the rollback away")

    // A mutation that succeeds after the clear invalidates what is live by then.
    let asked = calls.count
    _ = try? await cache.settleMutation(invalidating: "todo") { 1 }
    await waitFor { calls.count == asked + 1 && !q.isFetching }
    check(calls.count == asked + 1, "its invalidation reaches a query that was loaded again")
}

@available(iOS 17.0, macOS 14.0, *)
@MainActor
private func clearFromAnotherThread() async {
    let cache = PyreonQueryCache()
    let q = PyreonQuery<Int>(queryKey: "k", staleSeconds: 60, cache: cache)
    await q.run { 1 }
    await _Concurrency.Task.detached { cache.clear() }.value
    check(cache.count == 0, "the cache is empty at once")
    await waitFor { q.data == nil }
    check(q.data == nil, "and the query on screen follows on the main thread")
}
