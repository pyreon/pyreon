---
'@pyreon/command': minor
---

`palette.retry()` asks the async sources that failed for the current query again (#4976). Since a failed source drops its rows, it stayed failed until the user edited the query: typing the same query does not ask again. `retry()` re-runs only the sources that failed (the page's source, and each failed `inline: true` source), at once and without the debounce; sources that answered are not asked and their rows and the active row stay. The retried source is `'loading'` again with its error cleared, and it is a request like any other: a newer query, leaving the page or closing supersedes it, aborts its `AbortSignal` and ignores its late answer. It does nothing when nothing failed, and a failed command run is not retried. `palette.canRetry()` says whether there is something to retry.

`<CommandError retry />` adds a native Retry button (labelled by the new `messages.retry`, default "Retry", translatable like the other words) that appears only while a source has failed and moves focus back to the input when activated. **The default dialog now shows this button under the error**: without it, the default dialog's error state (new in this release) was a dead end. In a layout of your own, `<CommandError />` is unchanged unless you pass `retry`. With `retry`, the error element is no longer `aria-hidden` as a whole (a focusable button must not sit in a hidden subtree): the message inside it is, and the live region still announces it.

Also fixed: leaving a page whose source had failed (Back, Escape, or closing the palette) kept that error, so the root reported `status()` `'error'` and announced "Failed: …" until the next request. Cancelling a source's request now drops its error with it.
