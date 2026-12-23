---
'@pyreon/upload': patch
---

`chunkedTransport` sends the parts that `complete` reports as missing (#5442).

When `complete` answers 409 with `{ missing: number[] }`, the transport sends exactly those parts and asks `complete` once more, in the same attempt. A second 409, an empty list or a list with anything else than indexes of this file's parts fails the file; `retry()` then asks the server which parts it has and goes on from there.
