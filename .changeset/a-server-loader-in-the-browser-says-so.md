---
"@pyreon/router": patch
"@pyreon/compiler": patch
---

Since 0.64, in development the browser names a route record that has a `serverLoader` and no `loader`: only a server runs a `serverLoader`, so a click opens the page without it. Write `loader`, or with zero export `serverLoader` from a `.server.ts` file next to the page.
