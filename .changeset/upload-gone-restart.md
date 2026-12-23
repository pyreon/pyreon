---
'@pyreon/upload': patch
---

`s3Transport` starts a new upload when the saved one is gone, as `chunkedTransport` and `tusTransport` do.

- **One rule for all three:** a 404 or 410 for a saved upload, on any request about it, drops the saved state and starts a new upload in the same attempt. When an upload started in this attempt vanishes, the file fails, and `retry()` starts a new one instead of asking for the lost one again.
- **Your `list`, `signPart` and `complete` functions** report it with an error that has the `status`: `if (!response.ok) throw errorFromStatus(response.status)`.
- **A part URL that expired (403)** is signed and sent once more, so sign a new URL on every `signPart` call.
- **`complete` is asked again when its answer was lost.** Answer the finished result again; after a refusal (404 or another 4xx, which is what to answer for an upload the server does not know) the whole file is sent a second time. When no answer arrives, `complete` is asked again.
- **A list of received parts that does not fit the file** (from `list` or `GET BASE/:id`) is not used: every part is sent again.
- `s3Transport` says so when `list` returns something other than an array, for example the JSON of an error answer.
- For your own transports: `ctx.saveResumeState(undefined)` drops what was saved, and `onResumeState` is called with `undefined`.
