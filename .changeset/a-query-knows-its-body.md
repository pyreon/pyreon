---
'@pyreon/http': patch
'@pyreon/lathe': patch
'@pyreon/query': patch
'@pyreon/native-compiler': patch
'@pyreon/native-runtime-swift': patch
'@pyreon/native-runtime-kotlin': patch
---

- Two queries that send different bodies to one endpoint each keep their own answer. Before, `search.query({ json: { text: 'dogs' } })` could show the answer of `{ text: 'cats' }`. This holds for `json`, `form`, a `multipart` form of texts and a `body` that is a string, on the web, on iOS and Android, and in clients that Lathe generates.
- A search whose body reads a signal is sent again when the signal changes. Before, it kept the first answer.
- The key holds a short digest of the body, not its text. `endpoint.key.prefix`, and the key of a query without a body, are the same as before.
- A file, a stream or bytes cannot be compared, so they are not in the key. In development, `.query()` warns and asks for `{ key: (base) => [...base, { file: id }] }`.

A query with a body has a new key, so an answer that a persisted cache holds for it is loaded once more. If you wrote such a key by hand, use `endpoint.key({ json })`. Generate a Lathe client again to get the change.
