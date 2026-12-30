---
"@pyreon/router": patch
---

`<Link ref={…}>` gives you the link's `<a>`. The ref was left out before. A component built on `useLink()` passes its `ref` on as well, once it puts `link.ref` on its root element.
