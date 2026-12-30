---
"@pyreon/runtime-server": patch
"@pyreon/compiler": patch
---

A `<Suspense>` that a page hands to its layout streams. With `renderToStream`, a boundary in `{props.children}`, in another prop or in the result of a call held back the whole layout until its content was there. The layout and the fallback now go out first and the content follows. When the content fails or takes longer than `suspenseTimeoutMs`, the layout stays and shows the fallback; before, the layout was missing or the stream did not end.

A `redirect()` or `notFound()` elsewhere in the layout still decides the status of the page.

Upgrade: none for most apps. In stream mode, a `useHead()` inside such a `<Suspense>` that comes after an `await` now reaches the page with a script instead of the first `<head>`, as in any other `<Suspense>`. Set the title of the page outside of it.
