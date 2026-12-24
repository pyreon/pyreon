---
'@pyreon/toast': patch
---

`<Toaster>` follows a change of `position`, `max`, `gap`, `offset`, `duration` and `injectStyles`. They were read once, so `position={isNarrow() ? 'top-center' : 'bottom-right'}` stayed in the first corner. The toasts on the page move and stay the same elements; a new `duration` counts for toasts raised after it. `max={0}` shows no toast; it showed all of them.

A `<Toaster>` that goes away while the pointer or the focus is in it no longer stops the countdown of every later toast.
