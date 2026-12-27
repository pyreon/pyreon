// PyreonInfiniteQuery — the state machine behind `useInfiniteQuery`: pages in fetch order, the next parameter, and the
// guards (no double request, a superseded response is dropped, a failure keeps what loaded and retries the same
// parameter). Compiled with ../swift/PyreonInfiniteQuery.swift; run from PyreonQueryTests' `@main` chain.

import Foundation

@available(iOS 17.0, macOS 14.0, *)
private func makeQuery(_ requests: Box, next: @escaping (String) -> String?) -> PyreonInfiniteQuery<String> {
    let q = PyreonInfiniteQuery<String>(queryKey: "feed", initialParam: "0")
    q.requestPage = { requests.params.append($0) }
    q.getNextParam = next
    return q
}

private final class Box { var params: [String] = [] }

private struct Offline: Error {}

private func expect(_ cond: Bool, _ what: String) {
    if !cond { fatalError("PyreonInfiniteQueryTests: \(what)") }
}

func runPyreonInfiniteQueryTests() async {
    guard #available(iOS 17.0, macOS 14.0, *) else { return }

    await runPyreonInfiniteQueryClearTests()

    do { // start requests the initial page once
        let r = Box()
        let q = makeQuery(r) { _ in nil }
        expect(q.data == nil, "no data before the first page")
        q.start()
        expect(r.params == ["0"], "start requests the initial param")
        expect(q.isPending && q.isFetching, "first page in flight is pending")
        expect(!q.isFetchingNextPage, "the first page is not 'next page'")
        q.start()
        expect(r.params.count == 1, "start is a no-op while a page is in flight")
    }

    do { // pages append in order; the next param follows the last page
        let r = Box()
        let q = makeQuery(r) { $0 == "p1" ? "c2" : nil }
        q.start()
        q.resolve("p1", param: "0")
        expect(!q.isPending && !q.isFetching, "settled after the first page")
        expect(q.hasNextPage, "p1 names a next param")
        expect(q.data?.pages == ["p1"], "first page stored")
        q.fetchNextPage()
        expect(r.params == ["0", "c2"], "fetchNextPage requests the param the last page named")
        expect(q.isFetchingNextPage && q.isFetching && !q.isPending, "a later page is next-page, not pending")
        q.resolve("p2", param: "c2")
        expect(q.data?.pages == ["p1", "p2"], "pages append in fetch order")
        expect(q.data?.pageParams == ["0", "c2"], "each page remembers the param it was fetched with")
        expect(!q.hasNextPage, "p2 names no next param")
        q.fetchNextPage()
        expect(r.params.count == 2, "fetchNextPage is a no-op when there is no next page")
    }

    do { // no double request while fetching
        let r = Box()
        let q = makeQuery(r) { _ in "more" }
        q.start()
        q.resolve("p1", param: "0")
        q.fetchNextPage()
        q.fetchNextPage()
        expect(r.params == ["0", "more"], "a second call while in flight does not double-request")
    }

    do { // a superseded response is dropped
        let r = Box()
        let q = makeQuery(r) { _ in "more" }
        q.start()
        q.resolve("stale", param: "not-the-awaited-param")
        expect(q.data == nil, "a response for another param is ignored")
        expect(q.isPending, "still waiting for the real first page")
        q.resolve("p1", param: "0")
        q.resolve("late", param: "0")
        expect(q.data?.pages == ["p1"], "a duplicate answer for a settled request is ignored")
    }

    do { // a failure keeps pages and retries the same param
        let r = Box()
        let q = makeQuery(r) { _ in "more" }
        q.start()
        q.resolve("p1", param: "0")
        q.fetchNextPage()
        q.reject(Offline())
        expect(q.error != nil, "error recorded")
        expect(!q.isFetching && !q.isFetchingNextPage, "no longer fetching")
        expect(q.data?.pages == ["p1"], "loaded pages survive a failed next page")
        expect(q.hasNextPage, "the next param is still known")
        q.fetchNextPage()
        expect(r.params == ["0", "more", "more"], "retry asks for the SAME param again")
        expect(q.error == nil, "error cleared when the retry starts")
    }

    do { // a failed first page is retried by start()
        let r = Box()
        let q = makeQuery(r) { _ in nil }
        q.start()
        q.reject(Offline())
        expect(!q.isPending, "a failed first page is no longer pending")
        q.start()
        expect(r.params == ["0", "0"], "start retries the initial page after a failure")
    }

    do { // parameter helper
        let none: String? = nil
        expect(pyreonPageParam(none) == nil, "nil stays nil")
        expect(pyreonPageParam(3) == "3", "a number becomes its digits")
        expect(pyreonPageParam("abc") == "abc", "a string is itself")
    }

    print("[PyreonInfiniteQueryTests] all assertions passed")
}

/// `queryClient.clear()`; on the main actor, where the queries on screen change at once.
@available(iOS 17.0, macOS 14.0, *)
@MainActor
private func runPyreonInfiniteQueryClearTests() {
    do { // queryClient.clear(): the pages go, nothing is asked for, and a page from before counts for nothing
        let cache = PyreonQueryCache()
        let r = Box()
        let q = PyreonInfiniteQuery<String>(queryKey: "feed", initialParam: "0", cache: cache)
        var rounds: [Int] = []
        q.requestPage = { r.params.append($0); rounds.append(q.round) }
        q.getNextParam = { _ in "c2" }
        q.start()
        q.resolve("p1", param: "0", began: rounds[0])
        q.fetchNextPage()
        expect(q.isFetchingNextPage, "the second page is on its way")
        cache.clear()
        expect(q.data == nil && q.error == nil, "clear takes the pages away")
        expect(!q.isPending && !q.isFetching && !q.isFetchingNextPage && !q.hasNextPage, "and every flag")
        expect(r.params == ["0", "c2"], "and asks for nothing")
        q.resolve("p2", param: "c2", began: rounds[1])
        q.reject(Offline(), began: rounds[1])
        expect(q.data == nil && q.error == nil, "what was on its way settles nothing")
        q.fetchNextPage()
        expect(r.params == ["0", "c2", "0"], "with no page there, the next one is the first")
        expect(q.isPending && q.isFetching && !q.isFetchingNextPage, "which is a first page")
        cache.clear()
        q.fetchNextPage()
        expect(r.params.count == 4, "asked for again after a second clear")
        q.resolve("old", param: "0", began: rounds[2])
        q.reject(Offline(), began: rounds[2])
        expect(q.data == nil && q.error == nil && q.isPending, "the first page from before is not the one awaited now")
        q.resolve("new", param: "0", began: rounds[3])
        expect(q.data?.pages == ["new"] && !q.isPending, "the one asked for after the clear is")
    }

    do { // its screen opens again after a clear: `start` loads the first page
        let cache = PyreonQueryCache()
        let r = Box()
        let q = PyreonInfiniteQuery<String>(queryKey: "feed", initialParam: "0", cache: cache)
        q.requestPage = { r.params.append($0) }
        q.start()
        q.resolve("p1", param: "0")
        q.start()
        expect(r.params == ["0"], "a loaded query does not start again")
        cache.clear()
        q.start()
        expect(r.params == ["0", "0"], "a cleared one does")
        q.resolve("p1 again", param: "0")
        expect(q.data?.pages == ["p1 again"], "and shows the new page")
    }

    do { // a query that is gone is not kept by the cache
        let cache = PyreonQueryCache()
        weak var gone: PyreonInfiniteQuery<String>?
        do {
            let q = PyreonInfiniteQuery<String>(queryKey: "feed", initialParam: "0", cache: cache)
            gone = q
            expect(gone != nil, "there")
        }
        expect(gone == nil, "gone")
        cache.clear()
    }
}
