---
"@pyreon/router": patch
"@pyreon/mcp": patch
---

The docs say how the steps of a route behave on the first page of a server-rendered app. `middleware` and guards run on the server and again in the browser before the page becomes interactive, so they decide and set values, and what the page shows comes from a loader. The router never sends `ctx.data`: after hydration `useMiddlewareData()` holds what the browser's own run wrote. A new section, "Who is signed in", shows a check that works for the first page and for a click, with zero and with the router alone.
