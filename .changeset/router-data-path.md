---
'@pyreon/router': minor
'@pyreon/zero': patch
'@pyreon/compiler': patch
---

Router data path fixes.

- A client navigation's data request sends the page's query as written (`?tag=a&tag=b`, `?flag`), and the same for `from`; zero's data endpoint gives the server loader a `request` with the page's URL and the visitor's headers, so a server loader sees on a client navigation what it sees on a full page load (#5095).
- A guard or route middleware whose lazy chunk is stale after a deploy loads the target as a document (the first navigation reloads once), like a stale `validateSearch` chunk; any other client guard throw is reported through `onError` and still cancels the navigation. Server behaviour is unchanged (#5103).
- A `RouterLink` navigation that fails is reported through `onError` (or the console), never an unhandled rejection. A `revalidate()` the server answers without the route's data (403, 404, or an error status) reloads the page instead of keeping the old data on screen; when it cannot (hash or memory router, or refused again right after the reload) the route shows its error state (#5130).
- `pyreon doctor diagnose` explains the new messages.
