---
'@pyreon/query': patch
---

In a server render, the hooks of a page now use a `shareAcrossRequests` client until the request ends, as they use a client in a browser until their component unmounts. Between requests nothing observes its queries, so a query with a `gcTime` leaves the client that long after the last page that used it. A query keeps the longest `gcTime` it was given, and a server's default is forever: set it in the client's `defaultOptions`, or everywhere the query is named. The page and the fetches it starts are the same as before, and a fetch still running when the page is sent goes on for the next visitor.

A query that no page is using is not active, so `invalidateQueries({ queryKey })` on a shared client only marks it. **To change in your app:** add `refetchType: 'all'` to fetch it at once. For a page that waits for the new data, use both: `refetchType: 'all'` where the data changes, and a loader with a time as `staleTime` (`client.query({ ...q, staleTime: 60_000 })`, not `'static'`). A change that arrives during a query's first fetch shows after the `staleTime`.
