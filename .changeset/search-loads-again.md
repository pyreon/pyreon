---
'@pyreon/zero-content': minor
---

Search loads its index again after a failed load. One failed request used to leave `useSearch()` and `<Search>` on `'searching'` until the page was reloaded.

- `status` has a new value, `'error'`: the index could not be loaded for the current query. The next search, or the next opening, loads it again. The cause is logged to the console and is no longer an unhandled rejection.
- `<Search>` shows a message for it, in the place of the "no results" message. Set the text with the new `errorText` prop, a function of the query like `noResultsText`.
- Clearing the field empties the results at once, also while the index is still loading, and a search that finishes after its component is gone writes nothing.
- Two search components with different `catalogUrl` or `fetchFn` options each keep their own index. Components with the same options share one request.

If your own UI has a `switch` over every value of `status`, add a case for `'error'`.

The build's code highlighter follows the same rule: when it fails to start, the next page starts it again, a theme changed while it starts is the one that is used, and pages that are being built with the older theme still finish.
