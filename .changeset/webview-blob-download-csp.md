---
'@pyreon/hooks': patch
'@pyreon/primitives': patch
---

`<WebView>` downloads a `blob:` export on Android under a page Content-Security-Policy of `connect-src 'self'`, and a download that cannot be saved is never silent. The Android host used to read a `blob:` URL with `fetch` from inside the page, which that policy refuses (`blob:` is its own scheme), so the download was dropped with only a log line. The host's page script now keeps the Blob the page passes to `URL.createObjectURL` (until the page revokes it) and reads it with `FileReader`, which no CSP directive governs; a `data:` URL is decoded by the host instead of being fetched by the page. A blob URL minted before the host's script reached the page, or in another frame or a worker, still has to be fetched; under such a policy that fails and the reason names the page's CSP.

Every download the host allowed that then fails, on Android and iOS (the blob could not be read, it was over the 256 MB cap, `DownloadManager` refused it, the temporary file could not be created, the chosen location could not be written, no window for the share sheet), now reaches `onError` with the new kind `'download'`: `code` is 0, `url` is the download's URL and `description` says why. The page itself is fine, so branch on `kind` before showing a "can't be reached" screen. Dismissing the share sheet or the "save as" picker is not an error. On Android the Kotlin `PyreonDownloadRoute` has a new `INLINE` value for `data:` URLs.
