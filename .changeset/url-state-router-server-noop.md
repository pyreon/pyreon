---
'@pyreon/url-state': patch
---

`setUrlRouter` does nothing on the server (#5133). A component that also renders on the server and calls `setUrlRouter(useRouter())` kept that request's router, and with it the request's route state, in a module slot until the next call. url-state reads no URL on the server, so nothing changes for a page; the router simply is not retained.
