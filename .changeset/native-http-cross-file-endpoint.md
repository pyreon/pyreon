---
'@pyreon/native-compiler': patch
'@pyreon/http': patch
---

On iOS and Android, an `@pyreon/http` endpoint imported from another file now lowers. `useQuery(() => listItems.query())` with `listItems` exported from `./data` used to warn "useQuery options function must return an object literal" and emit no `PyreonQuery`, while the same code in one file lowered.

- An endpoint or client exported from a `.tsx` or `.ts` module lowers in the file that imports it, through barrel re-exports and renamed imports, for every reader of a request (`useQuery`, `useFetch`, mutations, `useStream`).
- An endpoint declared on a client imported from another file lowers too, including the three-file layout (client, endpoints, screen).
- A client whose `bearer` token is read in the declaring file stays web in an importing file, and `check` says why, instead of sending the request without the token.
- Plugins can read another module's scan through the new `ModuleScan.importedBindings`.
