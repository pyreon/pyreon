---
'@pyreon/toast': patch
---

`<Toaster>` shows its toasts wherever it stands in the page when `document.body` itself is the hydration root. Hydration removed the element that they are rendered in, unless `<Toaster>` was the last thing in the body (#5480).

Upgrade: none
