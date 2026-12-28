/**
 * `reloadKey` on the web host: a CHANGED key makes the iframe navigate again by
 * re-setting `srcdoc` (html) or `src`, while `html` / `src` are read untracked,
 * so only the key drives the reload. happy-dom does not load frames, so these
 * pin the attribute writes and the bridge state; the real reload (a new
 * document, `onLoad` again) is in `webview.browser.test.tsx`.
 */
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WebView } from '../index'
import { webViewSrcdoc } from '../web-host-bridge'

const cleanups: Array<() => void> = []

afterEach(() => {
  while (cleanups.length) cleanups.pop()?.()
  vi.restoreAllMocks()
})

type Win = Window & { __pyreonData?: unknown }

/** Mount a WebView whose `reloadKey` (and optionally `data`) are live getters. */
function mountView(
  props: Record<string, unknown>,
  key: () => unknown,
  data?: () => unknown,
): { frame: HTMLIFrameElement; writes: Array<[string, string]>; unmount: () => void } {
  Object.defineProperty(props, 'reloadKey', { get: key, enumerable: true })
  if (data) Object.defineProperty(props, 'data', { get: data, enumerable: true })
  const container = document.createElement('div')
  document.body.appendChild(container)
  const unmount = mount(h(WebView, props as never), container)
  let done = false
  const dispose = (): void => {
    if (done) return
    done = true
    unmount()
    container.remove()
  }
  cleanups.push(dispose)
  const frame = container.firstElementChild as HTMLIFrameElement
  const writes: Array<[string, string]> = []
  const original = frame.setAttribute.bind(frame)
  vi.spyOn(frame, 'setAttribute').mockImplementation((name: string, value: string) => {
    writes.push([name, value])
    original(name, value)
  })

  return { frame, writes, unmount: dispose }
}

describe('<WebView> reloadKey (web host)', () => {
  it('a changed key re-sets srcdoc to the CURRENT html; the first run does not', () => {
    const attempt = signal(0)
    const { writes } = mountView({ html: '<p>a</p>' }, () => attempt())
    expect(writes).toEqual([])

    attempt.set(1)
    expect(writes).toEqual([['srcdoc', webViewSrcdoc('<p>a</p>')]])

    // Writing the same key again is not a change.
    attempt.set(1)
    expect(writes).toEqual([['srcdoc', webViewSrcdoc('<p>a</p>')]])

    attempt.set(2)
    expect(writes).toEqual([
      ['srcdoc', webViewSrcdoc('<p>a</p>')],
      ['srcdoc', webViewSrcdoc('<p>a</p>')],
    ])
  })

  it('a changed key re-sets src for a src frame (html absent)', () => {
    const attempt = signal('a')
    const { writes } = mountView({ src: 'https://example.test/page' }, () => attempt())
    attempt.set('b')
    expect(writes).toEqual([['src', 'https://example.test/page']])
  })

  it('a reload asks the same URL guard as the first load', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const attempt = signal(0)
    const { frame, writes } = mountView({ src: 'data:text/html,x' }, () => attempt())
    expect(frame.hasAttribute('src')).toBe(false)
    attempt.set(1)
    expect(writes).toEqual([])
    expect(frame.hasAttribute('src')).toBe(false)
  })

  it('html wins over src on a reload, as it does on the first load', () => {
    const attempt = signal(0)
    const { writes } = mountView({ html: '<p>h</p>', src: 'https://example.test/page' }, () => attempt())
    attempt.set(1)
    expect(writes).toEqual([['srcdoc', webViewSrcdoc('<p>h</p>')]])
  })

  it('a reload loads the html current at the time of the key change', () => {
    const attempt = signal(0)
    const html = signal('<p>one</p>')
    const props: Record<string, unknown> = {}
    Object.defineProperty(props, 'html', { get: () => html(), enumerable: true })
    const { writes } = mountView(props, () => attempt())
    html.set('<p>two</p>')
    const before = writes.length
    attempt.set(1)
    expect(writes.slice(before)).toEqual([['srcdoc', webViewSrcdoc('<p>two</p>')]])
  })

  it('a key on a view with neither html nor src reloads nothing', () => {
    const attempt = signal(0)
    const { writes } = mountView({}, () => attempt())
    attempt.set(1)
    expect(writes).toEqual([])
  })

  it('a reload marks the frame not loaded: data waits for the new document', () => {
    const attempt = signal(0)
    const data = signal<unknown>({ n: 1 })
    const { frame } = mountView({ html: '<p>a</p>' }, () => attempt(), () => data())
    frame.dispatchEvent(new Event('load'))
    const win = frame.contentWindow as Win
    expect(win.__pyreonData).toEqual({ n: 1 })

    attempt.set(1)
    data.set({ n: 2 })
    // Between the reload and the new document's load, nothing is pushed.
    expect(win.__pyreonData).toEqual({ n: 1 })

    frame.dispatchEvent(new Event('load'))
    expect(win.__pyreonData).toEqual({ n: 2 })
  })

  it('a key change after unmount writes nothing (the reload effect is gone)', () => {
    const attempt = signal(0)
    const { writes, unmount } = mountView({ html: '<p>a</p>' }, () => attempt())
    unmount()
    attempt.set(1)
    expect(writes).toEqual([])
  })
})
