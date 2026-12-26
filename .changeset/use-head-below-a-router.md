---
'@pyreon/head': patch
---

`useHead()` works in every component below a `<RouterProvider>`, without a `<HeadProvider>`, so also in an app that `startClient()` from `@pyreon/server/client` started: the title and the tags follow when a visitor moves to another page (#5469). A call that did nothing until now sets the title and its tags from this version on. An app without a router still wraps its root in `<HeadProvider>`. An app that does not call `useHead()` gets nothing added.

Two heads in one document (two apps, or a call beside a `<HeadProvider>`) no longer take away each other's tags and attributes of `<html>` and `<body>`. In tests, what a mounted app wrote now stays until you unmount it, also when the next test mounts another one.

Upgrade: none
