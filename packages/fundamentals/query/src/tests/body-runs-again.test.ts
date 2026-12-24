/**
 * The body of a React or Preact component runs again with every state change, and calls `useSubscription()` and `useSSE()` again,
 * with new options for the same connection. That one stays open, and its messages go to the callbacks of the last run.
 */
import { h, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { useState, wrapComponent } from '@pyreon/runtime-dom/compat'
import { QueryClient } from '@tanstack/query-core'
import { QueryClientProvider } from '../query-client'
import { useSSE } from '../use-sse'
import { useSubscription } from '../use-subscription'

const wait = (ms = 10): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** A connection as both APIs have it: it opens at once, and says hello. */
class Connection {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 2
  static all: Connection[] = []
  readyState = Connection.CONNECTING
  onopen: ((event: Event) => void) | null = null
  onmessage: ((event: MessageEvent) => void) | null = null
  onclose: ((event: Event) => void) | null = null
  onerror: ((event: Event) => void) | null = null

  constructor(readonly url: string) {
    Connection.all.push(this)
    setTimeout(() => {
      this.readyState = Connection.OPEN
      this.onopen?.(new Event('open'))
      this.say('hello')
    })
  }

  say(data: string): void {
    this.onmessage?.(new MessageEvent('message', { data }))
  }

  close(): void {
    this.readyState = Connection.CLOSED
  }
}

const urls = (): string[] => Connection.all.map(({ url, readyState }) => `${url} ${readyState === Connection.CLOSED ? 'closed' : 'open'}`)

type Options = { url: string | (() => string); enabled?: boolean; onMessage: (text: string) => void }

const hooks = {
  useSubscription: ({ onMessage, ...options }: Options) => useSubscription({ ...options, onMessage: (event) => onMessage(String(event.data)) }).status(),
  useSSE: (options: Options) => useSSE(options).status(),
}

describe.each(Object.entries(hooks))('%s in a body that runs again', (_, use) => {
  let change = (): void => {}
  let runs = 0
  let heard: string[] = []
  let root: HTMLElement

  function start(options: (n: number) => Omit<Options, 'onMessage'>): () => void {
    const Page = (): VNodeChild => {
      if (++runs > 50) throw new Error('the body runs without an end')
      const [n, set] = useState(0)
      change = () => set((last) => last + 1)
      const [last, setLast] = useState('')
      const status = use({
        ...options(n),
        onMessage: (text) => {
          heard.push(`${text} in ${n}`)
          setLast(text)
        },
      })

      return `${n} ${status} ${last}`
    }

    return mount(h(QueryClientProvider, { client: new QueryClient() }, h(wrapComponent(Page), null)), root)
  }

  beforeEach(() => {
    vi.stubGlobal('WebSocket', Connection)
    vi.stubGlobal('EventSource', Connection)
    Connection.all = []
    runs = 0
    heard = []
    root = document.createElement('div')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps its connection, and calls the callback of the last run', async () => {
    const stop = start(() => ({ url: 'wss://one' }))
    await wait(30)
    expect(root.textContent).toBe('0 connected hello')
    for (let i = 0; i < 3; i++) {
      change()
      await wait()
    }
    Connection.all[0]!.say('later')
    await wait()
    expect(root.textContent).toBe('3 connected later')
    expect(heard).toEqual(['hello in 0', 'later in 3'])
    expect(urls()).toEqual(['wss://one open'])
    const settled = runs
    await wait(30)
    expect(runs).toBe(settled)
    stop()
    expect(urls()).toEqual(['wss://one closed'])
  })

  it('connects anew when a run gives another address, and stops when one turns it off', async () => {
    const stop = start((n) => ({ url: n < 2 ? 'wss://one' : 'wss://two', enabled: n < 4 }))
    await wait()
    for (const expected of [
      ['wss://one open'],
      ['wss://one closed', 'wss://two open'],
      ['wss://one closed', 'wss://two open'],
      ['wss://one closed', 'wss://two closed'],
    ]) {
      change()
      await wait(20)
      expect(urls()).toEqual(expected)
    }
    expect(root.textContent).toBe('4 disconnected hello')
    stop()
  })

  it('follows a signal in its address between two runs', async () => {
    const room = signal('one')
    const stop = start(() => ({ url: () => `wss://${room()}` }))
    await wait()
    change()
    await wait()
    room.set('two')
    await wait()
    expect(urls()).toEqual(['wss://one closed', 'wss://two open'])
    stop()
    expect(urls()).toEqual(['wss://one closed', 'wss://two closed'])
  })
})
