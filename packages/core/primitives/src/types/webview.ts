// Prop type for the `<WebView>` primitive — the native host that embeds
// web content (a URL or an inline HTML page) on iOS/Android, and an
// `<iframe>` on web. The canonical way to render web-only-rich viz
// (`@pyreon/charts` / `@pyreon/flow` / heavy tables) inside a native shell.

/**
 * What `<WebView onError>` receives. Branch on `kind`, the cross-platform part:
 *
 * - `'load'`: the page could not be loaded (offline, DNS failure, connection
 *   refused, TLS). `code` is the platform's error code (an `NSURLError` code on
 *   iOS, a `WebViewClient.ERROR_*` code on Android).
 * - `'http'`: the server answered with a status of 400 or more; `code` is the
 *   status.
 * - `'crash'`: the web content process kept dying and the native host stopped
 *   reloading the page (it reloads by itself after the first losses); `code` is
 *   0. A new `reloadKey` tries again.
 *
 * `description` is the platform's message (for logs, not for users), `url` the
 * address that failed.
 */
export interface WebViewError {
  kind: 'load' | 'http' | 'crash'
  code: number
  description: string
  url: string
}

/**
 * A download the hosted page started (see `WebViewProps.onDownload`). The
 * same three fields on every native target: Swift `PyreonWebViewDownload`,
 * Kotlin `PyreonWebViewDownload`.
 */
export interface WebViewDownload {
  /** The URL being downloaded: `http(s)`, or a `blob:` / `data:` URL the page created. */
  readonly url: string
  /**
   * The file name: the link's `download` attribute, the
   * `Content-Disposition` name, or the URL's last path segment, with path
   * separators and control characters removed; `download` when none is usable.
   */
  readonly filename: string
  /** The MIME type, or `''` when it is not known. */
  readonly mimeType: string
}

/**
 * Why a download failed (see `WebViewDownloadError.reason`):
 *
 * - `'csp'`: the page's Content-Security-Policy refused reading the blob
 *   (`connect-src` without `blob:`); Android only, for a blob URL minted where
 *   the host could not keep the Blob (see `WebViewProps.onDownload`).
 * - `'unreadable'`: the page could not hand the bytes over (a revoked or
 *   unknown blob, a malformed `data:` URL).
 * - `'too-large'`: over the 256 MB cap of a `blob:` / `data:` download.
 * - `'fetch'`: fetching it failed (the server answered 400 or more, the
 *   network, redirects).
 * - `'storage'`: no room or no writable place for the file.
 * - `'save'`: it could not be handed to the user (no "save as" picker, no
 *   window for the share sheet, the chosen place not writable).
 * - `'navigated'`: the page left its origin before the file was ready (Android).
 */
export type WebViewDownloadErrorReason =
  | 'csp'
  | 'unreadable'
  | 'too-large'
  | 'fetch'
  | 'storage'
  | 'save'
  | 'navigated'

/**
 * What `<WebView onDownloadError>` receives: a download the host allowed that
 * could not be saved. The same four fields on every native target: Swift and
 * Kotlin `PyreonWebViewDownloadError`.
 */
export interface WebViewDownloadError {
  /** The download's URL: `http(s)`, or the `blob:` / `data:` URL the page created. */
  readonly url: string
  /** The name it would have been saved under (see `WebViewDownload.filename`). */
  readonly filename: string
  /** What went wrong, for logs (not for users). */
  readonly message: string
  /** Why, the cross-platform part: branch on this. */
  readonly reason: WebViewDownloadErrorReason
}

export interface WebViewProps {
  /**
   * Inline HTML to render (e.g. an ECharts page). Takes precedence over
   * `src` if both are set. On native this is a document at the app bundle's
   * `file://` URL (iOS `loadSimulatedRequest`, Android `loadDataWithBaseURL`);
   * on web an `<iframe srcdoc>`.
   */
  html?: string
  /**
   * A LOCAL bundled asset name (preferred — policy-safe) or a remote
   * `http(s)` URL. On native: a bundled file (iOS `Bundle.main` /
   * Android `assets/`) or a remote `URLRequest`; on web an `<iframe src>`.
   * A bundled name may not contain a `..` segment, a scheme or a backslash,
   * and a non-bundled `src` loads only when it is `http(s)`.
   *
   * ORIGIN SCOPE (native). The host pins the origin its own load lands on
   * (after server redirects): `file://` for `html` and bundled files, the
   * remote page's origin otherwise. Afterwards the main frame stays on it — a
   * tapped link elsewhere opens in the system browser, any other off-origin
   * main-frame navigation is cancelled — and `data` / `onMessage` reach only
   * the MAIN frame of that origin, never an iframe inside the page. This is
   * the web host's reach too (a cross-origin frame is unreachable).
   */
  src?: string
  /**
   * Live data pushed into the hosted page as `window.__pyreonData` — the
   * reactive bridge for driving a chart from signals. On change it's
   * PUSHED into the already-loaded page (a `pyreondata` event fires)
   * WITHOUT reloading, so the chart updates in place. On native, PMTC
   * JSON-encodes the value (`PyreonJSON.encode` / `PyreonJson.encode`) and
   * pushes via `evaluateJavaScript`; on web the iframe's
   * `contentWindow.__pyreonData` is set directly (same-origin / `srcdoc`).
   * The hosted page reads `window.__pyreonData` + re-reads on `pyreondata`.
   * Pass a `signal()` value (or an accessor) for reactivity.
   */
  data?: unknown
  /**
   * Reverse bridge — invoked with a string the hosted page sends back via
   * the unified `window.pyreonPostMessage("…")` API (e.g. a chart bar
   * tapped, a selection made), so webview-hosted viz can drive native
   * signals. On iOS this is a `WKScriptMessageHandler`; on Android a
   * main-thread-marshalled `@JavascriptInterface`; on web the parent
   * defines `window.pyreonPostMessage` on the iframe (same-origin /
   * `srcdoc`). The payload is a plain string — JSON-stringify structured
   * data in the page and parse it here.
   *
   * WHEN IT EXISTS. Before the page's first script wherever the platform
   * allows: iOS always; Android when the app has androidx.webkit (`pyreon-native
   * wire` adds it to an app that uses `<WebView>`) and the system WebView
   * supports its document-start scripts; web for `html`, through a script
   * prepended to the iframe's `srcdoc` (so `srcdoc` is not byte-equal to
   * `html`), unless the app's CSP blocks inline scripts. Otherwise (a web `src`
   * page, an Android app or WebView without it, the first page after a
   * cross-origin redirect) it appears after the page started, and the host
   * dispatches a `pyreonready` window event when it does. In the page:
   *
   * ```js
   * function whenHosted(cb) {
   *   if (typeof window.pyreonPostMessage === 'function') cb()
   *   else window.addEventListener('pyreonready', cb, { once: true })
   * }
   * whenHosted(() => window.pyreonPostMessage('ready'))
   * ```
   *
   * `connectWebHost().emit` does this for you and keeps what is emitted
   * meanwhile. A page that never sees either is not in a host (a browser tab).
   *
   * HOST GROUPS. A hosted page may post the reserved `__pyreonWebViewGroup`
   * messages (see `connectWebHost().joinGroup` / `relay`) through this same
   * channel. The host consumes them — they never reach `onMessage` — and
   * fans a relayed string into every OTHER hosted page of the same group by
   * calling its `window.__pyreonWebViewGroupMessage(message)`. Identical on
   * web (sibling iframes), iOS (sibling WKWebViews) and Android (sibling
   * WebViews); this is how separate hosted pages mirror shared state (a
   * viewport, a selection) with each other.
   */
  onMessage?: (message: string) => void
  /**
   * Whether the hosted page may use DOM storage (`localStorage` /
   * `sessionStorage`). Default `true` on every target. Android's WebView
   * ships with `WebSettings.domStorageEnabled = false`, which makes
   * `localStorage` throw in the hosted page, so the native host turns it on.
   * `false` opts out: Android leaves it disabled; iOS (where WebKit cannot
   * disable Web Storage) uses a non-persistent data store, so nothing
   * survives the view. Native-only and read ONCE at creation — must be a
   * literal `true`/`false` (a dynamic value warns and keeps the default); on
   * web the `<iframe>` follows the browser and this prop is ignored.
   */
  domStorage?: boolean
  /**
   * Fill the free space of the parent `<Stack>` / `<Inline>` along its main
   * axis, the way `<Spacer>` does — the sizing for a web view that should take
   * the rest of a screen (an embedded checkout, a support form, a map).
   *
   * WITHOUT `grow` a web view is the size of an `<iframe>` with no CSS: as wide
   * as its parent and **150 high** (the CSS replaced-element default), on every
   * target. With it:
   *
   * | parent                  | web                          | iOS                                    | Android                    |
   * | ----------------------- | ---------------------------- | -------------------------------------- | -------------------------- |
   * | `<Stack>` (column)      | `flex: 1 1 150px` (height)   | `.frame(maxHeight: .infinity)`         | `Modifier.weight(1f)`      |
   * | `<Inline>` (row)        | `flex: 1 1 150px` (width)    | `.frame(maxWidth: .infinity)`          | `Modifier.weight(1f)`      |
   * | anything else           | `height: 100%`               | fills both axes                        | `Modifier.fillMaxSize()`   |
   *
   * Siblings keep their own size and several `grow` children share the space
   * equally. Where the parent has no free space to give — inside a `<Scroll>`
   * along its scroll axis, or a web container with no height of its own — a
   * growing view keeps the 150 default instead of collapsing. On native PMTC
   * warns when it can SEE that (`grow` inside a `<Scroll>` in the same
   * component) and drops the prop, since `Modifier.weight` in a scrolling
   * Compose column measures to zero.
   *
   * On web the free space is the flex container's: a root `<Stack>` only has
   * height to share when the page gives it one (`height: 100vh` on the app
   * root), exactly as a native screen always does.
   *
   * Must be a literal `true` / `false` on native (the layout is decided at
   * compile time); a dynamic value warns and is ignored there.
   */
  grow?: boolean
  /**
   * Called each time the MAIN frame finishes loading a document: the first page
   * and every page the user follows inside the view. Not called for a load that
   * failed (`onError` is). Native: `didFinish` (iOS) / `onPageFinished`
   * (Android). Web: the `<iframe>`'s `load` event.
   */
  onLoad?: () => void
  /**
   * Called when the MAIN frame's load fails (see {@link WebViewError}), so the
   * app can put its own "can't be reached" screen over the view and retry with
   * `reloadKey`. A download that could not be saved is not a load failure (the
   * page is fine): it goes to `onDownloadError`. A failed image or XHR inside the page is the page's business
   * and is not reported, and neither is a cancelled navigation (a newer load,
   * or a link handed to the system browser). On Android the system error page
   * stays visible under the app's own screen; on iOS the view is blank.
   *
   * Web: never called. A browser does not tell the parent document that an
   * `<iframe>` failed to load (a cross-origin frame fires `load` on the error
   * page too).
   */
  onError?: (error: WebViewError) => void
  /**
   * Load `html` / `src` again whenever this value CHANGES (any string or
   * number: a retry counter is typical). Setting the same `src` again is not a
   * change, so this is how a failed page is retried:
   * `reloadKey={attempt()}` with a "Try again" button that bumps `attempt`.
   * Every target, the web included (the `<iframe>` navigates again).
   */
  reloadKey?: string | number
  /**
   * Native: let the user go back (and forward) in the PAGE's history. Android
   * system Back goes back while the page has history (at the first page Back
   * leaves the screen as before: the route pops or the activity finishes); iOS
   * turns on the edge swipe (`allowsBackForwardNavigationGestures`).
   *
   * Defaults to `true` for a `grow` view (a full-screen hosted flow the user
   * navigates inside) and `false` otherwise, so a small embedded chart never
   * swallows Back. A literal or a reactive boolean. Web: ignored (the browser's
   * own Back already walks an `<iframe>`'s history).
   */
  backNavigation?: boolean
  /**
   * Called when the hosted page starts a DOWNLOAD (native): an
   * `<a download>` link (including `blob:` and `data:` URLs the page built
   * itself, e.g. a CSV export), a response sent with
   * `Content-Disposition: attachment`, or a response whose MIME type the
   * engine cannot display. It receives the URL, a safe file name (one path
   * component, at most 255 UTF-8 bytes, no bidi controls) and the MIME type
   * (`''` when unknown).
   *
   * WHICH downloads (native, the same rule on iOS and Android): only one
   * the MAIN frame starts while it shows the page the app loaded, after a tap
   * or key press in that frame (each gesture allows ONE download), and one at
   * a time. A download from an iframe (an ad), without a gesture, or while
   * another is in flight is refused with a `[Pyreon] <WebView>` log and
   * `onDownload` is not called.
   *
   * With `saveDownloads={false}` it is called as the download starts and the
   * app handles it. Otherwise the host saves the file where the user can find
   * it, and calls `onDownload` once the file is ready to hand over. A download
   * that cannot be fetched, read or saved is never silent: it reaches
   * `onDownloadError` (and is logged as a `[Pyreon] <WebView>` warning either
   * way). On Android an `http(s)` download is reported to `onDownload` when
   * `DownloadManager` has queued it; if it then fails (a 404, the network, a
   * full disk) `onDownloadError` follows.
   *
   * | target  | `http(s)`                                   | `blob:` / `data:`                          |
   * | ------- | ------------------------------------------- | ------------------------------------------ |
   * | iOS     | fetched by WebKit, then the share sheet (Save to Files, AirDrop, …) | same                |
   * | Android | `DownloadManager` → Downloads, with the system notification | `blob:` streamed from the page, `data:` decoded by the host, then the system "save as" picker |
   *
   * A page Content-Security-Policy does not stop a `blob:` download: Android
   * keeps the Blob the page passed to `URL.createObjectURL` and reads it with
   * `FileReader`, which `connect-src` does not govern. The one exception is a
   * blob URL minted before the host's script reached the page (during the
   * page's first scripts) or in another frame or a worker: Android reads that
   * one with `fetch`, so under `connect-src` without `blob:` it fails, and
   * `onDownloadError` gets `reason: 'csp'`. The host keeps at most 32 such
   * Blobs (256 MB in all), oldest first, so a page that mints many and never
   * revokes them through `URL.revokeObjectURL` can reach the same case.
   *
   * WEB: the browser handles downloads in the `<iframe>` itself (its own
   * download UI); `onDownload` and `saveDownloads` are native-only and are
   * ignored there.
   */
  onDownload?: (download: WebViewDownload) => void
  /**
   * Called when a download the host allowed (see `onDownload`) could not be
   * saved, with the file name, the URL, a message and a `reason`
   * ({@link WebViewDownloadError}). Dismissing the share sheet or the "save
   * as" picker, or cancelling the system download, is the user's choice and is
   * not reported. Without this prop the failure is still logged as a
   * `[Pyreon] <WebView>` warning. Native-only: on the web the browser downloads
   * from the `<iframe>` with its own UI and its own errors, and this prop is
   * ignored.
   */
  onDownloadError?: (error: WebViewDownloadError) => void
  /**
   * Whether the native host saves a download for the user (default `true`;
   * see `onDownload`). `false` leaves every download to `onDownload` — the
   * app intercepts it (opens an `http(s)` URL itself, ignores it, or asks
   * the page for the content over `onMessage`). Native-only and read ONCE at
   * creation: must be a literal `true`/`false` (a dynamic value warns and
   * keeps the default).
   */
  saveDownloads?: boolean
  /** Pass-through `data-*` / `aria-*` / `id` / `class` attrs (web). */
  [key: `data-${string}`]: unknown
  [key: `aria-${string}`]: unknown
}
