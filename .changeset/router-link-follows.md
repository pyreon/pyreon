---
'@pyreon/router': patch
---

`<Link>` and `useLink()` follow a `prefetch` that changes to or from `"viewport"` after the page was shown, and a `<Link>` without children shows its new address as its text.
