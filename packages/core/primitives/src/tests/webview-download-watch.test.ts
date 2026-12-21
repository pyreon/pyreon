// @vitest-environment node
// A queued Android system download is watched for the host's whole life (#4957).
//
// `PyreonWebView` composes a new WebView under `key(state.generation)` after a
// renderer crash, and `AndroidView.onRelease` (which calls `chrome.release()`)
// runs for the old one, while the `PyreonWebChrome` is remembered OUTSIDE that
// key and survives. A DownloadManager job outlives the renderer, so watching
// its end must stop only when the whole composable leaves: `chrome.dispose()`
// from a `DisposableEffect(chrome)`, never in `release()`. The receiver is
// registered on the application context (an enqueue still in flight when the
// host leaves must not hold the Activity), and the DownloadManager query runs
// off the main thread. The bookkeeping itself runs in PyreonWebChromePolicyTest.kt.

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const dir = new URL('../../native/kotlin-webview-host/com/pyreon/runtime/', import.meta.url)

/** The source with comments removed: comments name the calls they forbid. */
const code = (file: string): string =>
  readFileSync(new URL(file, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')

/** The body of `fun <name>(…) {` up to its matching brace. */
function body(src: string, name: string): string {
  const start = src.indexOf(`fun ${name}(`)
  expect(start, `fun ${name} exists`).toBeGreaterThanOrEqual(0)
  const open = src.indexOf('{', start)
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++
    else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1)
  }
  throw new Error(`unbalanced fun ${name}`)
}

const chrome = code('PyreonWebChromeAndroid.kt')
const host = code('PyreonWebView.kt')

describe('queued Android downloads survive a renderer swap', () => {
  it('release() (also a renderer swap) does not stop watching them', () => {
    expect(body(chrome, 'release')).not.toMatch(/stopWatchingDownloads|queuedDownloads/)
  })

  it('only dispose() stops, and the host calls it when the composable leaves', () => {
    expect(body(chrome, 'dispose')).toMatch(/queuedDownloads\.dispose\(\)[\s\S]*stopWatchingDownloads\(\)/)
    expect(host).toMatch(/DisposableEffect\(chrome\)\s*\{\s*onDispose\s*\{\s*chrome\.dispose\(\)\s*\}\s*\}/)
  })

  it('registers and unregisters on the application context', () => {
    const watch = body(chrome, 'watchQueuedDownload')
    expect(watch).toMatch(/ContextCompat\.registerReceiver\(\s*appContext,/)
    expect(body(chrome, 'stopWatchingDownloads')).toMatch(/appContext\.unregisterReceiver\(/)
    expect(chrome).toMatch(/private val appContext: Context get\(\) = context\.applicationContext/)
  })

  it('queries DownloadManager off the main thread', () => {
    const watch = body(chrome, 'watchQueuedDownload')
    const query = watch.indexOf('manager.query(')
    const thread = watch.lastIndexOf('Thread {', query)
    expect(query).toBeGreaterThan(0)
    expect(thread).toBeGreaterThan(0)
    expect(watch.slice(thread, query)).not.toMatch(/\}\.start\(\)/)
  })
})
