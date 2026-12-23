# @pyreon/upload

## 0.59.1

No changes in this release.

## 0.59.0

### Patch Changes

- Updated dependencies [[`2233d70`](https://github.com/pyreon/pyreon/commit/2233d70db0c76c3df95aa574b2b5af127b1828a8), [`2b1c211`](https://github.com/pyreon/pyreon/commit/2b1c211ea861d2b604481f5c98141753d4f9c487), [`d063383`](https://github.com/pyreon/pyreon/commit/d063383f22995a1843e2e06849c72551ec0c178b), [`7c227d3`](https://github.com/pyreon/pyreon/commit/7c227d3887d7dab7e1f9a812633212c82227067d), [`9caa5fb`](https://github.com/pyreon/pyreon/commit/9caa5fb482811a84d211d105fef28aa99c8f8afa)]:
  - @pyreon/core@0.59.0
  - @pyreon/reactivity@0.59.0

## 0.58.0

### Patch Changes

- Updated dependencies [[`fed23e9`](https://github.com/pyreon/pyreon/commit/fed23e95dc5bd61cfd691d14dd3bc975952b090a), [`9c521f4`](https://github.com/pyreon/pyreon/commit/9c521f401e478da69e20f4eefa5488cf0ec95c9f)]:
  - @pyreon/core@0.58.0
  - @pyreon/reactivity@0.58.0

## 0.57.0

### Patch Changes

- Updated dependencies [[`8bf9d50`](https://github.com/pyreon/pyreon/commit/8bf9d5031cfc09e0469ddb519db10a683b38b552), [`07a4e3e`](https://github.com/pyreon/pyreon/commit/07a4e3e84df442f201a55f11484b943b9cdd15e7), [`737de98`](https://github.com/pyreon/pyreon/commit/737de98f8041a6c8b68bf919a5fff31b29e6ccca)]:
  - @pyreon/core@0.57.0
  - @pyreon/reactivity@0.57.0

## 0.56.0

### Patch Changes

- [#4947](https://github.com/pyreon/pyreon/pull/4947) [`e6b9c0d`](https://github.com/pyreon/pyreon/commit/e6b9c0d5530019184a4e15e2935b65ca4ac1146a) Thanks [@vitbokisch](https://github.com/vitbokisch)! - A middleware can now tell a client timeout from a cancellation ([#4936](https://github.com/pyreon/pyreon/issues/4936)). The client's `timeout` aborts the request signal with the request's own `TimeoutError`, the default transport rejects with that same object, and the caller receives it, so a middleware sees `req.signal.reason` and the error as a `TimeoutError` and can map it to the app's own error. A caller's `abort(reason)` keeps `reason` on the signal unchanged and settles as an `AbortError`.

  A timeout on the caller's own signal is now a timeout too: an abort whose reason is named `TimeoutError` (what `AbortSignal.timeout(ms)` produces) settles as a `TimeoutError` with `timeout: undefined` and the reason as `cause`. Through the default transport it used to end as a `NetworkError` (`fetch` rejects with the reason itself, which was read as a network failure). Through a mock route or a custom transport that rejects with an abort-shaped error it ended as an `AbortError`, which consumers are told never to report, so there the platform timeout went silent.

  What changes for existing code:
  - a middleware's `catch` receives a `TimeoutError` (not an `AbortError`) when the request times out, and `req.signal.reason` is that `TimeoutError` instead of a `DOMException` named `AbortError`. A custom middleware that used `isAbortError(e)` to detect "the request's own signal ended it" should also check `e instanceof TimeoutError`;
  - a request ended by the caller's `AbortSignal.timeout()` rejects with a `TimeoutError`, not a `NetworkError` (default transport) or an `AbortError` (mock or custom transport);
  - `TimeoutError.timeout` is typed `number | undefined` (`undefined` for a timeout on the caller's signal), and the constructor takes an optional `{ cause }`.

  The rule every layer follows: decide by the signal, but re-label only the failure the abort itself caused (the signal's reason, or an abort-shaped rejection). An error a middleware mapped the abort to passes through unchanged, and so does a custom transport's own error.
  - `createFetchTransport` classifies a rejection by the signal, not its shape: it never reports an abort as a `NetworkError` (a cancellation with a custom reason used to become one). A custom transport that rejects with its own error while the signal is aborted is passed through unchanged;
  - `retry()` never replays a cancellation or a timeout, reports a timeout that fires during the backoff as the `TimeoutError` (it reported the earlier network error), and rethrows an error a middleware below it mapped the abort to, unchanged;
  - `dedupe()` aborts its shared request with an `AbortError` reason, and a caller whose timeout fired leaves with a `TimeoutError`. A mapper must sit above `dedupe()`: dedupe settles each caller itself, so a mapper below it never sees a caller's timeout or cancellation (documented);
  - a mock route's `delay` rejects like the transport does; an error body cut off by an abort reports the abort, not an unreadable body;
  - a stream's `ctx.signal` aborts with an `AbortError` on `close()` / `break` and with the external signal's own reason when `options.signal` aborts; an `options.signal` that times out ends the stream in `error` with a `TimeoutError` instead of closing it quietly, also when it fires while the consumer is still inside its loop body (the next pull throws);
  - the native `retry` (Swift and Kotlin runtimes) no longer replays a timeout: `URLError.timedOut` on iOS, and on Android any `InterruptedIOException`, which is OkHttp's call deadline and also its connect and read timeouts (`SocketTimeoutException`). A connect or read timeout was retried before. The native deadline still applies per attempt, not to the whole call.

  `@pyreon/upload`:
  - `xhrHttpTransport` classifies an abort the way the fetch transport does: a timeout rejects with its reason, so a middleware above sees a timeout as a timeout; any other reason, the upload queue's own cancel included, rejects with a `DOMException` named `AbortError`, so `isAbortError(e)` holds and a user cancel is never reported as a failure;
  - `toUploadError` maps a `TimeoutError` (from `@pyreon/http` or `AbortSignal.timeout()`) to a retryable `timeout` error, as the `xhrTransport` docs promise; it was a non-retryable `network` error.

- [#4999](https://github.com/pyreon/pyreon/pull/4999) [`ec49bc6`](https://github.com/pyreon/pyreon/commit/ec49bc6f0e3369dcbbe9866e50a2ece90ffd4be7) Thanks [@vitbokisch](https://github.com/vitbokisch)! - The API reference now says `openingWindows` and `SpecialHours` in `@pyreon/schedule`, and `openingWindows` from `@pyreon/schedule/fp`, were added in 0.55.0, the first release that has them. Before, it said 0.53.0, which was the default for every entry. The manifests of `@pyreon/calendar`, `@pyreon/money`, `@pyreon/schedule` and `@pyreon/upload` now let an entry set its own `since` instead of always getting the package default (0.53.0, the version each package was first published at). The entries added since 0.55.0 (`applyDocumentAttrs` and `prepareDocumentAttrs` in `@pyreon/head`, `CommandError` and `palette.retry` in `@pyreon/command`, `preferredLocales` and `matchLocale` in `@pyreon/i18n`) now carry `since: 'next'`, which the Version PR replaces with the version being released.
- Updated dependencies [[`a33c82d`](https://github.com/pyreon/pyreon/commit/a33c82dfbe3cff179ee4c252f50ead3a570ac4ab), [`35dd3c5`](https://github.com/pyreon/pyreon/commit/35dd3c59a4c1532b216dcf620af43a852e887bcb), [`6065c87`](https://github.com/pyreon/pyreon/commit/6065c87a5b48a670205c6496655665ae7679e91c), [`381fe30`](https://github.com/pyreon/pyreon/commit/381fe3070225fcb81e42fcb90cf851bb8baecb55)]:
  - @pyreon/reactivity@0.56.0
  - @pyreon/core@0.56.0

## 0.55.0

### Patch Changes

- [#4858](https://github.com/pyreon/pyreon/pull/4858) [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d) Thanks [@vitbokisch](https://github.com/vitbokisch)! - Every published package declares the supported Node.js floor: `"engines": { "node": ">=22" }`. 73 packages declared no `engines`, 13 said `>= 22` and the seven `@pyreon/compiler-*` binaries still said `>=18`. Node.js 22 is the floor of the support matrix (Node.js 22+, Bun 1.3+, browsers at Baseline 2024, iOS 17+, Android minSdk 26+), now stated on the stability page and in SECURITY.md; the new `check-support-matrix` gate keeps every package, the native platform floors and both documents in agreement, so a new package cannot ship without the field.

  Upgrade: manual — run on Node.js 22 or later (or Bun 1.3 or later); npm warns on an older Node.js

- [#4884](https://github.com/pyreon/pyreon/pull/4884) [`3af1ad0`](https://github.com/pyreon/pyreon/commit/3af1ad0d6cf1ac90588ddcdd8fdd1f600c4f2175) Thanks [@vitbokisch](https://github.com/vitbokisch)! - `tusTransport`: a `PATCH` answered 409 (offset conflict) no longer fails the upload. The transport asks the server its offset again with `HEAD` and continues from there, up to three conflicts in a row; past that it fails with a `[Pyreon]` error (not retryable), and if the server no longer has the upload after a conflict it fails retryably, so the queue's retry starts a new one.
- Updated dependencies [[`e63f109`](https://github.com/pyreon/pyreon/commit/e63f109a145b96da6301323988bbab32fa10f8f0), [`9cd77ca`](https://github.com/pyreon/pyreon/commit/9cd77ca2f0e69b259d6f6775c077086e91ebf620), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`8485cd3`](https://github.com/pyreon/pyreon/commit/8485cd31118f1f6fe87ed7fa03f9164ebb022861), [`d7350a3`](https://github.com/pyreon/pyreon/commit/d7350a39ecee9a17dafd11d3c60330644e31dbb6), [`552188e`](https://github.com/pyreon/pyreon/commit/552188ec945af3a5e999c6776d338777bb0d7758), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`6a71c5f`](https://github.com/pyreon/pyreon/commit/6a71c5fba5a64a6ab32fc3fc023afabdf8977989), [`5566eb0`](https://github.com/pyreon/pyreon/commit/5566eb099b799a2bb705e287ef1b4214102dd17c), [`eb1234a`](https://github.com/pyreon/pyreon/commit/eb1234a28aca17f7c4f74f07db8aac00f8167e65), [`79c6ebb`](https://github.com/pyreon/pyreon/commit/79c6ebb9b2e7f753cbe751765b77a7376cb1197f), [`579a51e`](https://github.com/pyreon/pyreon/commit/579a51ecda33f7fba2b32d1f6b60f8965ad2e404), [`aee634a`](https://github.com/pyreon/pyreon/commit/aee634aac159f80ead617e32fe105b34b1b8cc9d)]:
  - @pyreon/core@0.55.0
  - @pyreon/reactivity@0.55.0

## 0.54.0

### Minor Changes

- [#4738](https://github.com/pyreon/pyreon/pull/4738) [`e8fedbe`](https://github.com/pyreon/pyreon/commit/e8fedbe3ad940127ec9337b73ec9be1d2a3c9a04) Thanks [@vitbokisch](https://github.com/vitbokisch)! - New package `@pyreon/upload` (Experimental), first release: file selection, validation, preview and upload with progress as signals.

  - **Core (`@pyreon/upload/core`, no dependencies):** `validateFile` / `validateFiles` (size as bytes or `"10 MB"`, `accept` like the HTML attribute, image dimensions, `sniffType` magic numbers, your own rule; rejections have a `code`, a message and `params` for i18n), chunk planning (`planChunks`, never reads the file), progress math, and an error taxonomy that says what is retryable (`errorFromStatus`, `parseRetryAfter`).
  - **Queue (`createUploader` / `useUploader`):** concurrency limit and fair order, pause, resume, cancel, retry with jittered back-off for failures a retry can fix (never a 4xx; `Retry-After` honoured), offline pause, previews as object URLs that are revoked, progress that never goes backwards and is written once per animation frame, and a `dispose` that leaves no request, timer, listener or object URL.
  - **`@pyreon/upload/transport-xhr`:** `xhrTransport` sends with XMLHttpRequest (real upload progress), optionally through an `@pyreon/http` client so its base URL, headers and middleware apply.
  - **State for the DOM:** `useFilePicker` (same file twice works, cancel detected) and `useFileDrop` (counted enter and leave, folders, paste, judged while dragging).
  - **Resumable transports (own entries, none imports another):** `chunkedTransport` (a small documented server contract with a reference handler: init, parts with optional SHA-256, complete, delete), `s3Transport` (presigned single and multipart, no SDK; the app supplies `presign`, `create`, `signPart`, `complete`, `abort`, `list`) and `tusTransport` (tus 1.0 with creation and termination). They save resume state after every part; `createResumeStore` persists it (for example in `localStorage`) so an upload continues after a page reload, and the finished parts are not sent again.
  - **Headless components and adapters:** `@pyreon/upload/components` has `<FileDrop>` (a labelled `role="button"` zone that opens the dialog on Enter and Space, with a live region for refusals and their reasons, focus returned after intake, drag state that does not flicker over children, case-insensitive `accept`) and `<FilePicker>`; `@pyreon/upload/form` makes files a normal `@pyreon/form` field (`bindFileField`, `fileValidator`; resetting the form clears the queue); `@pyreon/upload/query` is `uploadMutation` for `useMutation`.

### Patch Changes

- Updated dependencies [[`a4a2ebc`](https://github.com/pyreon/pyreon/commit/a4a2ebc7f014a7f93fc34431aef232f6e28b83ab), [`8d3ca8a`](https://github.com/pyreon/pyreon/commit/8d3ca8ad3216e33216bbc28ebbc750ecc052d6fa), [`e73349e`](https://github.com/pyreon/pyreon/commit/e73349e22a4da8491b27a3eebef7a4cc253a2e77), [`c7760f6`](https://github.com/pyreon/pyreon/commit/c7760f6801d1d73f52454729ebb5132fc2e62011), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`aede571`](https://github.com/pyreon/pyreon/commit/aede571eb489fa90250a2690102020718217b137), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`34990d5`](https://github.com/pyreon/pyreon/commit/34990d5155b03fa6c9eefaed4388b901e6adc111), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`cfd192d`](https://github.com/pyreon/pyreon/commit/cfd192d363b5a4c0860ee31280c1a6d3a743d38a), [`4360a8e`](https://github.com/pyreon/pyreon/commit/4360a8ec022b24674e767ee0877ef6d8d5946a23), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`2610d24`](https://github.com/pyreon/pyreon/commit/2610d248313fb85ccd787af6d65e62e2aa56c8a9), [`f511cff`](https://github.com/pyreon/pyreon/commit/f511cff66985676f6d21cb79b0cc0f5da7121757), [`956a521`](https://github.com/pyreon/pyreon/commit/956a5214e0208b883767aee1d91acefefe7c1557), [`5599585`](https://github.com/pyreon/pyreon/commit/559958524ecef0983eb604ce5628ed258d932b42), [`26815df`](https://github.com/pyreon/pyreon/commit/26815dfed810d848b28e09395d6ee171f3c10db4), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`1e1c9b7`](https://github.com/pyreon/pyreon/commit/1e1c9b7c54cb7c02d30e64e86da5d823cb3595e4), [`1d0d0b8`](https://github.com/pyreon/pyreon/commit/1d0d0b8afde33477e6e7191f6607fd029a79b33a), [`5f64d7e`](https://github.com/pyreon/pyreon/commit/5f64d7e1821eb6b7fed029a33d926a6315dcda09), [`511dd4a`](https://github.com/pyreon/pyreon/commit/511dd4acac8c673cafcc26dc9d4af88311300f98), [`5abcb2d`](https://github.com/pyreon/pyreon/commit/5abcb2d51816c8e114b0755cf761ba58a4ea8db5), [`96616a5`](https://github.com/pyreon/pyreon/commit/96616a57db3e85db9415f7cbd780f4a7a43e7ca9), [`0fc7458`](https://github.com/pyreon/pyreon/commit/0fc745886238a2ead837732f4eea6022fdd33781), [`cc39f71`](https://github.com/pyreon/pyreon/commit/cc39f7107e4c0283687f5ce2e10cd66d77468b18), [`327771b`](https://github.com/pyreon/pyreon/commit/327771b3abd8513416f324aa7b202bcca800463c), [`38f7aaa`](https://github.com/pyreon/pyreon/commit/38f7aaa8ee7f73c168d66b4e53f24d7f85e62ee4), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3), [`556de62`](https://github.com/pyreon/pyreon/commit/556de62953e46d3d5b30afdd04c3f8c9d3bcbb05), [`a48a7cb`](https://github.com/pyreon/pyreon/commit/a48a7cba1703ad1920a0835052dac2b50848fee6), [`bc6f40c`](https://github.com/pyreon/pyreon/commit/bc6f40ca8281e08f1a8f3e7cb988ad4092aadff8), [`03727ea`](https://github.com/pyreon/pyreon/commit/03727ea27fadbce6a5c0f93293757c90d2ac3ceb), [`1cd43b5`](https://github.com/pyreon/pyreon/commit/1cd43b5c6b6a3d71b671221ad292b12548f9b90e), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`87ccdb5`](https://github.com/pyreon/pyreon/commit/87ccdb56ca5247dcfbb1309c7875d65204549b0d), [`9018b4b`](https://github.com/pyreon/pyreon/commit/9018b4b2ef3fb50b6eacbdca9f9e553ad0efb541), [`3f1009e`](https://github.com/pyreon/pyreon/commit/3f1009eb66fbf6aac01a9b74c096d747bd6f5e6c), [`a6c4897`](https://github.com/pyreon/pyreon/commit/a6c48979002c0ab1b1066d63321e414814967862), [`e1c9e02`](https://github.com/pyreon/pyreon/commit/e1c9e0225bfc512e149840fa59a2b83ffe0f0bcb), [`5fa21a9`](https://github.com/pyreon/pyreon/commit/5fa21a95219b8714ed9648a1790a619f6cfa8092), [`112ac72`](https://github.com/pyreon/pyreon/commit/112ac7231dd464b99ddefb7eb23b305b5151da90), [`2655fa3`](https://github.com/pyreon/pyreon/commit/2655fa3b4a29943b5c3f83dd6516eeeb3f26ec67), [`c655989`](https://github.com/pyreon/pyreon/commit/c6559893e81150811adf41052b550d58e196d43a), [`c1f21cc`](https://github.com/pyreon/pyreon/commit/c1f21cca9d17b2563fa847907e0019fc4e6425d2), [`d1fde54`](https://github.com/pyreon/pyreon/commit/d1fde5475234338be3967179a8239547081eacd3)]:
  - @pyreon/core@0.54.0
  - @pyreon/reactivity@0.54.0
