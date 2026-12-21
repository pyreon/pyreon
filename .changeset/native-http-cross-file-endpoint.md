---
'@pyreon/native-compiler': patch
'@pyreon/http': patch
'@pyreon/query': patch
---

On iOS and Android, an `@pyreon/http` endpoint imported from another file now lowers. `useQuery(() => listItems.query())` with `listItems` exported from `./data` used to warn "useQuery options function must return an object literal" and emit no `PyreonQuery`, while the same code in one file lowered.

- An endpoint or client exported from a `.tsx` or `.ts` module lowers in the file that imports it, through barrel re-exports and renamed imports, for every reader of a request (`useQuery`, `useFetch`, mutations, `useStream`).
- An endpoint declared on a client imported from another file lowers too, including the three-file layout (client, endpoints, screen).
- A client whose `bearer` token is read in the declaring file stays web in an importing file, and `check` says why, instead of sending the request without the token.
- Plugins can read another module's scan through the new `ModuleScan.importedBindings`.
- Three files that each declare a client by the same name (`users/api.tsx`, `posts/api.tsx`, `tags/api.tsx`, each with `const http = createHttp(...)`) keep three clients: each imported endpoint calls its own base URL with its own middleware.
- `mutation({ invalidates: [list, one] })` on imported endpoints invalidates the same `GET:` roots as in one file, with or without client middleware, instead of warning that `list` is not a `GET` endpoint.
- An imported endpoint declared with a `response` schema stays web in the importing file and `check` names it, because the schema cannot type the decode across files and an `s.number()` field would decode as an integer.
- A request name is read through scope, in one file and across files: inside a component, `const listItems = other` requests `other`'s URL, and a local `listItems` that is not an endpoint is not lowered as the module-level one.
