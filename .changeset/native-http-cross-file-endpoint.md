---
'@pyreon/native-compiler': minor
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
- A `response` schema types the decode struct wherever the schema, the type, the endpoint and the call live. In the Lathe layout (types, schema and endpoints in one file, the screen in another) and with the schema or the type in a third file, `price: s.number()` is now `Double` in the one struct the build declares, as in a single file; before, it was an integer with no warning. A schema imported into the endpoint's own file was likewise ignored and is now read.
- A decode of a type declared in another file now gets the integer-field warning when no schema proves its number fields (before, neither file warned).
- A request name is read through scope, in one file and across files: inside a component, `const listItems = other` requests `other`'s URL, a local `listItems` that is not an endpoint is not lowered as the module-level one, and a nested callback's parameter named like an endpoint (`(listItems) => listItems()`) is that parameter, not a request.
- An alias of an endpoint declares nothing natively, like the endpoint itself: `const listItems = other` and `const send = ping` in a component used to emit `let listItems = other`, which did not compile (with no warning). The alias now emits no declaration, and its calls lower, `send()` in a handler included.
- An endpoint read as a value (`run(other)`, `[other].forEach(...)`, `<Child fetcher={other} />`) is now named with a warning, "the request `other` used as a value", instead of emitting a dangling reference to a declaration that does not exist.
- Plugin API (`@pyreon/native-compiler/plugin-api`, additive): `RequestSource.identity(name, ctx)` and `ParseContext.requests.identity(name)` return an endpoint's declared method and path parameters (`RequestIdentity`); `ResolvedRequest.response` is a `ResponseSchemaRef`, whose optional `home` names the module that declares the schema.
