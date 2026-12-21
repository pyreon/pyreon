/**
 * The page side of the Android `<WebView>` bridge's timing (#4958).
 *
 * `window.pyreonPostMessage` used to be defined by `evaluateJavascript` from
 * `onPageStarted`, which races the new document's scripts: a page checking for
 * it while it starts often found nothing. The host now registers the scripts
 * with androidx.webkit's `addDocumentStartJavaScript`, wrapped in a guard that
 * keeps them to the main frame of the expected origin, and the bridge announces
 * itself with `pyreonready` for the fallback path where it appears late.
 *
 * Both scripts live in the Kotlin runtime (`PyreonWebChromePolicy.kt`, raw
 * strings); this suite lifts them out of that file and runs them against fake
 * windows, so what is asserted is the exact text the device runs. The Kotlin
 * side of the same contract (rules, wrapping, held messages) is
 * `native/tests/PyreonWebChromePolicyTest.kt`; the device proof is
 * `PyreonWebViewDocumentStartTest` in examples/native-tasks.
 */
import policy from '../../native/kotlin-webview-host/com/pyreon/runtime/PyreonWebChromePolicy.kt?raw'

function script(name: string): string {
  const match = new RegExp(`const val ${name} = """([\\s\\S]*?)"""`).exec(policy)
  if (!match?.[1]) throw new Error(`${name} not found in PyreonWebChromePolicy.kt`)
  return match[1]
}

type Fn = (...args: unknown[]) => void
const evaluate = (source: string): Fn => new Function(`return ${source}`)() as Fn

const GUARD = evaluate(script('PYREON_WEBVIEW_DOCUMENT_START_JS'))
const BRIDGE = evaluate(script('PYREON_WEBVIEW_BRIDGE_JS'))

interface FakeWindow extends EventTarget {
  top: FakeWindow
  location: { protocol: string; host: string }
  pyreonPostMessage?: (m: unknown) => void
  __pyreonBridge?: number
}

function fakeWindow(href: string, top?: FakeWindow): FakeWindow {
  const w = new EventTarget() as FakeWindow
  const url = new URL(href)
  w.location = { protocol: url.protocol, host: url.host }
  w.top = top ?? w

  return w
}

function fakeNative(): { posted: unknown[][]; postMessage: (...a: unknown[]) => void } {
  const posted: unknown[][] = []
  return { posted, postMessage: (...a: unknown[]) => void posted.push(a) }
}

describe('document-start guard', () => {
  const ran = (w: FakeWindow, origin: string): boolean => {
    let hit = false
    GUARD(w, origin, [() => (hit = true)])
    return hit
  }

  it('runs its parts in the top frame of the expected origin', () => {
    expect(ran(fakeWindow('https://a.test/page'), 'https://a.test')).toBe(true)
    expect(ran(fakeWindow('http://127.0.0.1:8791/webview/main'), 'http://127.0.0.1:8791')).toBe(true)
    // `html` / bundled pages: the asset base URL is file://
    expect(ran(fakeWindow('file:///android_asset/'), 'file://')).toBe(true)
  })

  it('computes the origin the way the host does (default port dropped, lower case)', () => {
    expect(ran(fakeWindow('https://A.Test:443/x'), 'https://a.test')).toBe(true)
    expect(ran(fakeWindow('https://a.test:8443/x'), 'https://a.test')).toBe(false)
  })

  it('never runs in a sub-frame, whatever its origin', () => {
    const top = fakeWindow('https://a.test/')
    expect(ran(fakeWindow('https://a.test/frame', top), 'https://a.test')).toBe(false)
    expect(ran(fakeWindow('https://ads.test/frame', top), 'https://a.test')).toBe(false)
  })

  it('never runs on another origin or an opaque one', () => {
    expect(ran(fakeWindow('https://evil.test/'), 'https://a.test')).toBe(false)
    expect(ran(fakeWindow('http://a.test/'), 'https://a.test')).toBe(false)
    expect(ran(fakeWindow('data:text/html,x'), 'file://')).toBe(false)
    expect(ran(fakeWindow('file:///android_asset/'), 'https://a.test')).toBe(false)
  })

  it('a throwing part does not stop the next', () => {
    const order: string[] = []
    GUARD(fakeWindow('https://a.test/'), 'https://a.test', [
      () => {
        order.push('a')
        throw new Error('x')
      },
      () => order.push('b'),
    ])
    expect(order).toEqual(['a', 'b'])
  })
})

describe('bridge', () => {
  it('defines window.pyreonPostMessage synchronously, forwarding token, load id and String(m)', () => {
    const w = fakeWindow('https://a.test/')
    const native = fakeNative()
    BRIDGE(w, native, 'tok', '3')
    expect(typeof w.pyreonPostMessage).toBe('function')
    w.pyreonPostMessage!(42)
    expect(native.posted).toEqual([['tok', '3', '42']])
  })

  it('a page script running right after document start finds it (the #4958 repro)', () => {
    const w = fakeWindow('file:///android_asset/')
    const native = fakeNative()
    // What the host registers: the guard around the bridge part.
    GUARD(w, 'file://', [() => BRIDGE(w, native, 'tok', '1')])
    // The page's first inline script.
    if (typeof w.pyreonPostMessage === 'function') w.pyreonPostMessage('seen at startup')
    expect(native.posted).toEqual([['tok', '1', 'seen at startup']])
  })

  it('announces itself once with pyreonready; a second evaluation changes nothing', () => {
    const w = fakeWindow('https://a.test/')
    const first = fakeNative()
    const ready = vi.fn()
    w.addEventListener('pyreonready', ready)
    BRIDGE(w, first, 'tok', '1')
    expect(ready).toHaveBeenCalledTimes(1)
    const defined = w.pyreonPostMessage
    // The onPageFinished fallback after document start already ran.
    BRIDGE(w, fakeNative(), 'other', '2')
    expect(ready).toHaveBeenCalledTimes(1)
    expect(w.pyreonPostMessage).toBe(defined)
    w.pyreonPostMessage!('m')
    expect(first.posted).toEqual([['tok', '1', 'm']])
  })

  it('a page waiting by the contract (function, else pyreonready) gets the bridge on the late path', () => {
    const w = fakeWindow('https://a.test/')
    const native = fakeNative()
    const send = (): void => w.pyreonPostMessage!('hello')
    // Page startup: no bridge yet (the fallback path, no document-start support).
    if (typeof w.pyreonPostMessage === 'function') send()
    else w.addEventListener('pyreonready', send, { once: true })
    expect(native.posted).toEqual([])
    BRIDGE(w, native, 'tok', '1')
    expect(native.posted).toEqual([['tok', '1', 'hello']])
  })

  it('falls back to window.__pyreonNative when the interface was not there yet', () => {
    const w = fakeWindow('https://a.test/') as FakeWindow & { __pyreonNative?: unknown }
    BRIDGE(w, undefined, 'tok', '1')
    const native = fakeNative()
    w.__pyreonNative = native
    w.pyreonPostMessage!('late')
    expect(native.posted).toEqual([['tok', '1', 'late']])
  })
})
