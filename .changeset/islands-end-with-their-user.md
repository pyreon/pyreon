---
'@pyreon/reactivity': patch
'@pyreon/server': patch
'@pyreon/zero': patch
---

`resetScope('user')` reaches a page that has not started yet

- **A page that waits for its route's code** is built again after the reset, with the data loaded for whoever is signed in then. `startClient` of `@pyreon/zero` and `@pyreon/server` uses neither the loader data nor the markup the document came with.
- **On a page of islands**, an island that has not started yet leaves the page together with its props. Islands that run, `never` islands and plain HTML stay, so end the sign-out with a page load.
- **A server island** does not show a fragment that was asked for before the reset, and one that has not asked yet stays on its fallback.
- **A document that is still arriving** is covered too: the islands in its later parts do not start.
- **An island in an app** follows the app: inside `<RouterView>` and `<UserScope>` it leaves with the page, in a shell outside of them it stays with its props.

Upgrade: none
