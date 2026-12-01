// Contract test for `connectWebHost` — the guest end of the `<WebView>`
// bridge. Asserts it matches the host end EXACTLY (WebView.tsx): the host
// pushes by setting `window.__pyreonData` + dispatching a `pyreondata`
// event, and receives by defining `window.pyreonPostMessage`. If these
// drift, a webview-hosted chart/editor silently stops updating — so the
// two ends are pinned to one contract here.

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  connectWebHost,
  parseWebHostGroupMessage,
  webHostDocument,
  webViewSrcdoc,
  WEB_HOST_FRAME_BRIDGE_PROP,
  WEB_HOST_PENDING_MAX,
  WEB_HOST_READY_EVENT,
} from '../web-host-bridge'

type HostWindow = typeof window & {
  __pyreonData?: unknown
  pyreonPostMessage?: (message: string) => void
}

const w = window as HostWindow

afterEach(() => {
  delete w.__pyreonData
  delete w.pyreonPostMessage
})

describe('connectWebHost — guest end of the WebView bridge', () => {
  it('data() reads the host-pushed window.__pyreonData', () => {
    w.__pyreonData = { rows: [1, 2, 3] }
    const host = connectWebHost<{ rows: number[] }>()
    expect(host.data()).toEqual({ rows: [1, 2, 3] })
  })

  it('data() is undefined before the first push', () => {
    expect(connectWebHost().data()).toBeUndefined()
  })

  it('onData fires on the host push (matches WebView.tsx: set __pyreonData + dispatch pyreondata)', () => {
    const host = connectWebHost<{ n: number }>()
    const seen: Array<{ n: number } | undefined> = []
    host.onData((d) => seen.push(d))
    // Exactly what the host's `push()` does.
    w.__pyreonData = { n: 1 }
    w.dispatchEvent(new Event('pyreondata'))
    w.__pyreonData = { n: 2 }
    w.dispatchEvent(new Event('pyreondata'))
    expect(seen).toEqual([{ n: 1 }, { n: 2 }])
  })

  it('onData unsubscribe stops further callbacks', () => {
    const host = connectWebHost()
    const cb = vi.fn()
    const off = host.onData(cb)
    w.dispatchEvent(new Event('pyreondata'))
    off()
    w.dispatchEvent(new Event('pyreondata'))
    expect(cb).toHaveBeenCalledTimes(1)
  })

  it('emit() calls the host-defined window.pyreonPostMessage (reverse bridge)', () => {
    const received: string[] = []
    w.pyreonPostMessage = (m) => received.push(m)
    connectWebHost().emit('bar-3')
    expect(received).toEqual(['bar-3'])
  })

  it('emit() before the host defined pyreonPostMessage does not throw, and is kept for it', () => {
    const host = connectWebHost()
    expect(() => host.emit('x')).not.toThrow()
    const received: string[] = []
    w.pyreonPostMessage = (m) => received.push(m)
    w.dispatchEvent(new Event('pyreonready'))
    expect(received).toEqual(['x'])
  })
})

describe('webHostDocument — self-contained page shell for <WebView html>', () => {
  it('builds a doctype page with the mount root + inlined script', () => {
    const html = webHostDocument({ script: 'window.x=1' })
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toContain('<div id="root"></div>')
    expect(html).toContain('<script>window.x=1</script>')
  })

  it('inlines css + custom rootId + title, omits absent optionals', () => {
    const html = webHostDocument({ script: 's()', css: '.a{color:red}', rootId: 'app', title: 'Chart' })
    expect(html).toContain('<style>.a{color:red}</style>')
    expect(html).toContain('<div id="app"></div>')
    expect(html).toContain('<title>Chart</title>')
    const bare = webHostDocument({ script: 's()' })
    expect(bare).not.toContain('<style>')
    expect(bare).not.toContain('<title>')
  })

  it('is fully self-contained — no external script/link (WKWebView / srcdoc safe)', () => {
    const html = webHostDocument({ script: 'x', css: 'y' })
    expect(html).not.toMatch(/<script[^>]+src=/)
    expect(html).not.toMatch(/<link/)
  })
})

describe('host groups — the guest half + the reserved protocol', () => {
  it('parseWebHostGroupMessage recognises exactly the three reserved shapes and nothing else', () => {
    expect(parseWebHostGroupMessage('clicked:A')).toBeNull()
    expect(parseWebHostGroupMessage('{"name":"A"}')).toBeNull()
    expect(parseWebHostGroupMessage('{"__pyreonWebViewGroup":2,"join":"g"}')).toBeNull()
    expect(parseWebHostGroupMessage('{"__pyreonWebViewGroup":1,"join":""}')).toBeNull()
    expect(parseWebHostGroupMessage('{"__pyreonWebViewGroup":1')).toBeNull()
    expect(parseWebHostGroupMessage('{"__pyreonWebViewGroup":1,"join":"g"}')).toEqual({ __pyreonWebViewGroup: 1, join: 'g' })
    expect(parseWebHostGroupMessage('{"__pyreonWebViewGroup":1,"leave":true}')).toEqual({ __pyreonWebViewGroup: 1, leave: true })
    expect(parseWebHostGroupMessage('{"__pyreonWebViewGroup":1,"group":"g","message":"{\\"type\\":\\"hideTip\\"}"}')).toEqual({
      __pyreonWebViewGroup: 1,
      group: 'g',
      message: '{"type":"hideTip"}',
    })
    // A relay without a group, or a non-string message, is not a relay.
    expect(parseWebHostGroupMessage('{"__pyreonWebViewGroup":1,"message":"x"}')).toBeNull()
    expect(parseWebHostGroupMessage('{"__pyreonWebViewGroup":1,"group":"g","message":1}')).toBeNull()
  })

  it('joinGroup / leaveGroup / relay post the reserved messages through pyreonPostMessage', () => {
    const posted: string[] = []
    w.pyreonPostMessage = (m: string) => posted.push(m)
    const host = connectWebHost()
    host.relay('early') // not in a group yet → nothing
    host.joinGroup('dash')
    host.joinGroup('dash') // idempotent
    host.relay('{"type":"hideTip"}')
    host.joinGroup('other') // moving groups = one join (the host leaves the old one itself)
    host.leaveGroup()
    host.leaveGroup() // idempotent
    host.relay('late') // left → nothing
    expect(posted.map((m) => JSON.parse(m))).toEqual([
      { __pyreonWebViewGroup: 1, join: 'dash' },
      { __pyreonWebViewGroup: 1, group: 'dash', message: '{"type":"hideTip"}' },
      { __pyreonWebViewGroup: 1, join: 'other' },
      { __pyreonWebViewGroup: 1, leave: true },
    ])
  })

  it('onRelay installs ONE page-level entry point and fans a host-delivered relay to every subscriber', () => {
    const host = connectWebHost()
    const seen: string[] = []
    const offA = host.onRelay((m) => seen.push('a:' + m))
    host.onRelay((m) => seen.push('b:' + m))
    const entry = (w as unknown as { __pyreonWebViewGroupMessage?: (m: string) => void }).__pyreonWebViewGroupMessage
    expect(typeof entry).toBe('function')
    entry!('one')
    offA()
    entry!('two')
    expect(seen).toEqual(['a:one', 'b:one', 'b:two'])
  })
})

// #4958: the readiness contract. A host defines window.pyreonPostMessage before
// the page's first script where it can, and otherwise dispatches `pyreonready`
// when it does; the guest helper must not lose what it emitted meanwhile.
describe('readiness contract — pyreonready and the emit queue', () => {
  const define = (received: string[]): void => {
    w.pyreonPostMessage = (m) => received.push(m)
    w.dispatchEvent(new Event(WEB_HOST_READY_EVENT))
  }

  it('the event name is the one every host dispatches', () => {
    expect(WEB_HOST_READY_EVENT).toBe('pyreonready')
  })

  it('emit() before the bridge exists is queued and sent in order on pyreonready', () => {
    const host = connectWebHost()
    host.emit('first')
    host.joinGroup('g')
    host.emit('second')
    const received: string[] = []
    define(received)
    expect(received).toEqual(['first', '{"__pyreonWebViewGroup":1,"join":"g"}', 'second'])
    host.emit('third')
    expect(received).toHaveLength(4)
    // A later pyreonready (another document) sends nothing twice.
    w.dispatchEvent(new Event(WEB_HOST_READY_EVENT))
    expect(received).toHaveLength(4)
  })

  it('a pyreonready without a bridge (a forged event) keeps the queue', () => {
    const host = connectWebHost()
    host.emit('kept')
    w.dispatchEvent(new Event(WEB_HOST_READY_EVENT))
    const received: string[] = []
    define(received)
    expect(received).toEqual(['kept'])
  })

  it('onReady runs at once when the bridge exists, else after the queue went out', () => {
    const received: string[] = []
    const host = connectWebHost()
    const order: string[] = []
    host.onReady(() => {
      order.push('ready')
      host.emit('from-ready')
    })
    host.emit('queued')
    define(received)
    expect(received).toEqual(['queued', 'from-ready'])
    expect(order).toEqual(['ready'])
    const now = vi.fn()
    host.onReady(now)
    expect(now).toHaveBeenCalledTimes(1)
  })

  it('onReady unsubscribe drops the callback', () => {
    const host = connectWebHost()
    const cb = vi.fn()
    const off = host.onReady(cb)
    off()
    define([])
    expect(cb).not.toHaveBeenCalled()
  })

  it('the queue is bounded: the oldest are dropped, and the host gets one dev warning saying how many', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const host = connectWebHost()
    for (let i = 0; i < WEB_HOST_PENDING_MAX + 2; i++) host.emit(String(i))
    // No host yet: nothing to report.
    expect(warn).not.toHaveBeenCalled()
    const received: string[] = []
    define(received)
    expect(received).toHaveLength(WEB_HOST_PENDING_MAX)
    expect(received[0]).toBe('2')
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain('[Pyreon] connectWebHost: 2 message(s)')
    warn.mockRestore()
  })
})

// A page built with this helper often runs in a host from BEFORE pyreonready
// (an app binary or web host not yet updated, while the page deploys on its own):
// the bridge appears, unannounced, in onPageStarted / onPageFinished or on the
// iframe's load. Nothing queued may be lost there, and order must hold.
describe('readiness contract — a host that predates pyreonready', () => {
  const defineSilently = (received: string[]): void => {
    w.pyreonPostMessage = (m) => received.push(m)
  }

  it('the next emit after the bridge appeared sends the queue first, in order, and fires onReady', () => {
    const host = connectWebHost()
    const ready = vi.fn()
    host.onReady(ready)
    host.emit('a')
    host.emit('b')
    const received: string[] = []
    defineSilently(received)
    host.emit('c')
    expect(received).toEqual(['a', 'b', 'c'])
    expect(ready).toHaveBeenCalledTimes(1)
  })

  it('DOMContentLoaded or load picks the bridge up without another emit', () => {
    const host = connectWebHost()
    const ready = vi.fn()
    host.onReady(ready)
    host.emit('early')
    const received: string[] = []
    defineSilently(received)
    w.dispatchEvent(new Event('DOMContentLoaded'))
    expect(received).toEqual(['early'])
    expect(ready).toHaveBeenCalledTimes(1)
  })

  it("a web host that defines it in the parent's iframe load handler (after this window's load) is caught a task later", async () => {
    const host = connectWebHost()
    const ready = vi.fn()
    host.onReady(ready)
    host.emit('early')
    w.dispatchEvent(new Event('load'))
    expect(ready).not.toHaveBeenCalled()
    const received: string[] = []
    defineSilently(received) // what the parent's onLoad does next
    await new Promise((r) => setTimeout(r, 0))
    expect(received).toEqual(['early'])
    expect(ready).toHaveBeenCalledTimes(1)
  })

  it('onReady called after the bridge appeared unannounced still sends the queue before it runs', () => {
    const host = connectWebHost()
    host.emit('queued')
    const received: string[] = []
    defineSilently(received)
    const order: string[] = []
    host.onReady(() => order.push(`ready after ${received.length}`))
    expect(received).toEqual(['queued'])
    expect(order).toEqual(['ready after 1'])
  })
})

describe('readiness contract — no host at all (a plain browser tab)', () => {
  it('stays quiet and bounded, and never calls onReady', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const host = connectWebHost()
    const ready = vi.fn()
    host.onReady(ready)
    for (let i = 0; i < WEB_HOST_PENDING_MAX * 2; i++) host.emit(String(i))
    w.dispatchEvent(new Event('DOMContentLoaded'))
    w.dispatchEvent(new Event('load'))
    await new Promise((r) => setTimeout(r, 0))
    expect(ready).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
    // Bounded: a host that shows up after all gets the last WEB_HOST_PENDING_MAX only.
    const received: string[] = []
    w.pyreonPostMessage = (m) => received.push(m)
    w.dispatchEvent(new Event(WEB_HOST_READY_EVENT))
    expect(received).toHaveLength(WEB_HOST_PENDING_MAX)
    warn.mockRestore()
  })
})

describe('webViewSrcdoc — the web host defines the bridge at document start', () => {
  it('puts the prelude after the doctype (a doctype after a script is ignored)', () => {
    const doc = webViewSrcdoc('<!DOCTYPE html><p>x</p>')
    expect(doc.startsWith('<!DOCTYPE html><script>')).toBe(true)
    expect(doc.endsWith('</script><p>x</p>')).toBe(true)
  })

  it('prepends it to a page without a doctype', () => {
    expect(webViewSrcdoc('<p>x</p>').startsWith('<script>')).toBe(true)
    expect(webViewSrcdoc('<p>x</p>').endsWith('</script><p>x</p>')).toBe(true)
  })

  it("the prelude installs the iframe's bridge function and announces it", () => {
    const script = /<script>([\s\S]*)<\/script>/.exec(webViewSrcdoc(''))?.[1] ?? ''
    const host = vi.fn()
    // Run it as the frame's first script would: window.frameElement is the host's iframe.
    const frame = { [WEB_HOST_FRAME_BRIDGE_PROP]: host }
    const ready = vi.fn()
    w.addEventListener(WEB_HOST_READY_EVENT, ready)
    const original = Object.getOwnPropertyDescriptor(window, 'frameElement')
    Object.defineProperty(window, 'frameElement', { value: frame, configurable: true })
    try {
      new Function(script)()
    } finally {
      if (original) Object.defineProperty(window, 'frameElement', original)
      else delete (window as { frameElement?: unknown }).frameElement
      w.removeEventListener(WEB_HOST_READY_EVENT, ready)
    }
    expect(w.pyreonPostMessage).toBe(host)
    expect(ready).toHaveBeenCalledTimes(1)
  })

  it('the prelude does nothing without a same-origin host frame', () => {
    const script = /<script>([\s\S]*)<\/script>/.exec(webViewSrcdoc(''))?.[1] ?? ''
    new Function(script)()
    expect(w.pyreonPostMessage).toBeUndefined()
  })
})
