---
'@pyreon/router': patch
---

`<RouterProvider>` may come and go around a router that was made once, in a module:

- A router that is shown again after it was hidden loads the data of its page and asks its guards. A `push()` at the same moment goes first, so a sign-in that shows the app and goes to `/orders` ends on `/orders`. When the server answers with a page of its own (a sign-in page in front of the app), that page is loaded.
- A navigation that still waits when the app is unmounted ends there: the address stays as it is, and no further request starts.
- When two providers show one router and one of them leaves, the back button works for the other one.
