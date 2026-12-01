---
'@pyreon/hooks': patch
'@pyreon/primitives': patch
'@pyreon/native-compiler': patch
---

`<WebView>` downloads a `blob:` export on Android under a page Content-Security-Policy of `connect-src 'self'`, and a download that cannot be saved is never silent. The Android host used to read a `blob:` URL with `fetch` from inside the page, which that policy refuses (`blob:` is its own scheme), so the download was dropped with only a log line. The host's page script now keeps the Blob the page passes to `URL.createObjectURL` (until the page revokes it, at most 32 Blobs and 256 MB, oldest first) and reads it with `FileReader`, which no CSP directive governs; a `data:` URL is decoded by the host instead of being fetched by the page (its `#fragment` dropped first, as the Fetch standard does). A blob URL the host does not hold (minted before its script reached the page, in another frame or a worker, or evicted) still has to be fetched; under such a policy that fails and the reason says so.

New `onDownloadError` prop (native; ignored on the web, where the browser downloads from the `<iframe>` with its own UI): every download the host allowed that then fails, on Android and iOS, calls it with `{ url, filename, message, reason }`, `reason` being `'csp'`, `'unreadable'`, `'too-large'`, `'fetch'`, `'storage'`, `'save'` or `'navigated'`. On Android that includes an `http(s)` download that fails after `DownloadManager` queued it (a 404, the network, a full disk), which the host now watches to its end. Without the prop the failure is still logged as a `[Pyreon] <WebView>` warning. `onError` is unchanged: it reports only the page's own load outcome. Dismissing the share sheet or the "save as" picker is not an error.
