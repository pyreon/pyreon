---
'@pyreon/http': minor
'@pyreon/lathe': minor
---

- Two queries that send different bodies to one endpoint each keep their own answer. Before, `search.query({ json: { text: 'dogs' } })` could show the answer of `{ text: 'cats' }`. This holds for `json`, `form`, a `multipart` form of texts and a `body` that is a string, in clients that Lathe generates too. On iOS and Android the key is still the method and the URL.
- On the web, a search whose body reads a signal is sent again when the signal changes. Before, it kept the first answer.
- The body is in the key as it is, beside `params` and `query`. `endpoint.key.prefix`, and the key of a query without a body, are the same as before.
- A file, a stream or bytes cannot be compared, so they are not in the key. In development, `.query()` warns and asks for `{ key: (base) => [...base, { file: id }] }`.

**To change in your app**, only if you use `.query()` or `.key()` with a body:

- A key goes where the answer goes: into the devtools, a persisted cache and the HTML of a page from the server. Send secrets with a mutation, or give the key yourself: `search.query(args, { key: () => [...search.key.prefix, { text }] })`. Do the same for a very large body.
- The body has a value that is new each time, such as `Date.now()` or a random id: every request has its own key now, so no stored answer is found, and the data of a page from the server is loaded once more in the browser. Send the value as a header, or give the key yourself as above.
- You write such a key by hand, or compare it: use `search.key({ json })`. `search.key.prefix` still matches every search.
- Answers that the browser keeps between visits: those of queries with a body are loaded once more.
- You use a client that Lathe generated: generate it again.
