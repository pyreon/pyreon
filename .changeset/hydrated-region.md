---
"@pyreon/runtime-dom": minor
"@pyreon/compiler": patch
---

Where the server's HTML differs from what the browser renders, hydration corrects it in its place. What fits stays, typed text included. What the server did not have is created, and what the browser does not render is removed and reported. A difference stays inside its element, its list row, its `{() => …}` or its async component: what stands beside it keeps its elements.

An element that the browser renders without children is empty after hydration, as it is after a navigation in the browser. Not emptied are custom elements, `<textarea>`, an element with `contenteditable` and what is in it, `<html>`, `<head>`, `<body>` and the container. In development a warning names the element, and `pyreon doctor diagnose` explains it.

A component that failed without an `<ErrorBoundary>` around it, or that is still loading, keeps what the server sent for it, inside a `{() => …}` as in an element. It goes when the component is there, or when the part of the page around it renders again.

Not corrected by this change: an `async` component in a place where the server rendered something else. The server's content stays there.

Upgrade: manual — an element that a script fills before the page is hydrated is emptied now, if the browser renders it without children. Fill it in a `ref`, or in the `onMount` of the component that renders it, or give it `dangerouslySetInnerHTML={{ __html: '' }}`, and hydration keeps what it holds.
