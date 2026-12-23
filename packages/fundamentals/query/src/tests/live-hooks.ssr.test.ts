// @vitest-environment node
import { h } from '@pyreon/core'
import { renderToStream, renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as query from '../index'
import type { StreamSourceContext } from '../use-stream'
import { livePage, type LivePageOptions, SERVER_HTML, SERVER_HTML_DISABLED } from './live-hooks.fixture'

/** Connections made during a render. */
const opened: string[] = []

/** Node has no `EventSource`, and not every version has `WebSocket`. */
class Connection {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 2
  readyState = 0

  constructor(url: string) {
    opened.push(url)
  }

  addEventListener(): void {}
  removeEventListener(): void {}
  close(): void {}
}

async function read(stream: ReadableStream<string>): Promise<string> {
  let html = ''
  for await (const chunk of stream as unknown as AsyncIterable<string>) html += chunk
  return html
}

const RENDER = {
  string: (options?: LivePageOptions) =>
    renderToString(livePage(query, new query.QueryClient(), options)),
  stream: (options?: LivePageOptions) =>
    read(renderToStream(livePage(query, new query.QueryClient(), options))),
}

/** Like `fetch`: opens nothing once the signal is aborted, and an abort is an error. */
async function connect(signal: AbortSignal): Promise<string> {
  signal.throwIfAborted()
  opened.push('stream')
  await new Promise((_, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason as Error)),
  )

  return 'an event'
}

beforeEach(() => {
  opened.length = 0
  vi.stubGlobal('WebSocket', Connection)
  vi.stubGlobal('EventSource', Connection)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe.each(['string', 'stream'] as const)('the live hooks on a server (%s)', (mode) => {
  const render = (options?: LivePageOptions) => runWithRequestContext(() => RENDER[mode](options))

  it('open nothing, and render the status the browser starts with', async () => {
    const source = async function* ({ signal }: StreamSourceContext) {
      yield await connect(signal)
    }
    expect(await render({ source })).toBe(SERVER_HTML)
    expect(opened).toEqual([])
  })

  it('render the status of a page that has them disabled', async () => {
    expect(await render({ enabled: false })).toBe(SERVER_HTML_DISABLED)
  })

  it('render the same in a runtime that has neither API', async () => {
    vi.stubGlobal('WebSocket', undefined)
    vi.stubGlobal('EventSource', undefined)
    expect(await render()).toBe(SERVER_HTML)
  })

  it('render `idle` for a stream whose source is not ready', async () => {
    const html = await render({ source: () => undefined })
    expect(html).toBe(SERVER_HTML.replace(/connecting<\/p>/, 'idle</p>'))
  })

  it('stop a stream source that starts at once, and take its error', async () => {
    const uncaught: unknown[] = []
    const note = (error: unknown) => uncaught.push(error)
    process.on('unhandledRejection', note)
    try {
      let signal: AbortSignal | undefined
      const source = (ctx: StreamSourceContext) => {
        signal = ctx.signal
        const event = connect(ctx.signal)
        return (async function* () {
          yield await event
        })()
      }
      expect(await render({ source })).toBe(SERVER_HTML)
      expect(signal?.aborted).toBe(true)
      await new Promise((resolve) => setTimeout(resolve, 5))
      expect(uncaught).toEqual([])
    } finally {
      process.off('unhandledRejection', note)
    }
  })
})

it('useSSE can be closed during a server render', async () => {
  vi.stubGlobal('EventSource', undefined)
  const Page = () => {
    const events = query.useSSE({ url: '/events' })
    events.close()

    return h('p', null, () => `${events.status()} ${events.readyState()}`)
  }
  const page = h(query.QueryClientProvider, { client: new query.QueryClient() }, h(Page, null))
  expect(await renderToString(page)).toBe('<p>disconnected 2</p>')
})
