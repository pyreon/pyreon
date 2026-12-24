---
'@pyreon/server': minor
---

The server renders an island that hydrates with exactly the props the browser gets, so its HTML is what the browser renders. Children, functions and elements with a component never reached the browser, and now the server renders without them too.

**What can break:** an island that calls a function prop while it renders worked on the server and failed in the browser. It now fails on the server as well, where you see it. Pass data and create the function inside the island (for example in its event handler), or use `hydrate: 'never'` if the browser has nothing to do in it. A `never` island, and an island inside one, keeps every prop.

In development, `island()` now names every function and element among the props that the island does not get.
