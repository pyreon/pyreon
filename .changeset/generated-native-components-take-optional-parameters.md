---
"@pyreon/lathe": minor
"@pyreon/query": patch
"@pyreon/http": patch
"@pyreon/native-compiler": patch
---

The components Lathe generates for iOS and Android (`<Op>Data`, `<Op>Mutation`, `<Op>Stream`) take the query parameters of the operation. Run `lathe generate` to get them.

- An optional query parameter is an optional prop. It is left out of the request while it is `undefined`; `''`, `0` and `false` are sent. Before, the component did not have it.
- `<Op>Data` calls `children(data, error, refetch)`. `error` is set while there is no data because the request failed, and `refetch` asks again. An existing `(data) => …` stays as it is.
- A read whose whole answer may be `null` has no component and is reported as web-only, with the reason. A write may answer `null`.
- A write with a required query parameter gets a component. Before, it was web-only.
- A `number` parameter can be a fraction on iOS and Android, an `integer` is a whole number. Before, both were whole numbers there.
- `<Op>Stream` sends its query parameters. Before, a stream with a required one opened without it.
- A parameter a component does not send (a header, an array, an object) is named in the comment above it and counted under "native reach". A path parameter named `body` leaves the operation web-only, because a SwiftUI view has a `body` of its own.
- `@pyreon/query`, iOS and Android: when the key of a query changes to one that is in the cache, the error of the old key goes away.
- `@pyreon/http`: `list.key({ query: { page: undefined } })` is the key of `list.key()`. Both send the same request.
- iOS and Android: `useQuery(() => list.query({ query: { limit: props.limit } }))` builds when `limit` may be `undefined`. Before, it stopped the build with a message about `JSON.stringify`.
