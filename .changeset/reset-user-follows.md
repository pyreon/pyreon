---
'@pyreon/reactivity': patch
'@pyreon/auth': patch
---

A sign-out reaches the other open tabs in every app with `@pyreon/auth`

A page with `createAuth` or `useOidc` starts over when the user signs out in another tab. The app needs neither `resetScope` nor `<UserScope>` for that. And an error on the page that is over by the time of `signOut()` does not make it fail.
