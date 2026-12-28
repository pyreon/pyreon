/**
 * `resetScope('user')` and shared documents: the connections end, the document
 * starts over empty, and that is not an edit any peer sees.
 */
import { resetScope } from '@pyreon/reactivity'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'
import { PyreonCrdtDoc } from '../crdt/pyreon-adapter'
import { connectPyreonSync, type SyncChannel } from '../crdt/pyreon-sync-transport'
import { syncedAwareness } from '../crdt/yjs-awareness'
import { createYjsDoc } from '../crdt/yjs-adapter'
import { syncedList } from '../crdt/yjs-list'
import { persistViaIndexedDB } from '../crdt/yjs-persistence'
import { syncedText } from '../crdt/yjs-text'
import { connectViaBroadcastChannel, connectYDocs } from '../crdt/yjs-transport'
import { connectViaWebSocket } from '../crdt/yjs-ws-transport'
import { syncedSignal } from '../synced-signal'

/** Another person's document, which stays: it is not this browser's user's. */
const peerDoc = () => createYjsDoc(undefined, { perUser: false })

afterEach(async () => {
  vi.unstubAllGlobals()
  await resetScope('test')
})

describe('a document of the user who signs out', () => {
  it('is empty for the next one, and its signals, text, list and presence go on working', async () => {
    const doc = createYjsDoc()
    const title = syncedSignal({ doc, key: 'title', initial: 'Untitled' })
    const body = syncedText(doc, 'body')
    const tags = syncedList<string>(doc, 'tags')
    const here = syncedAwareness<{ name?: string }>(doc, { name: 'Ada' })
    title.set("Ada's plan")
    body.insert(0, 'secret')
    tags.push('private')
    await resetScope('user')
    expect([title(), body(), tags(), here.local(), here.others()]).toEqual(['Untitled', '', [], {}, []])
    expect(doc.yDoc.toJSON()).not.toMatchObject({ pyreon: { title: "Ada's plan" } })

    title.set("Bob's plan")
    body.insert(0, 'hello')
    tags.push('open')
    here.setLocalField('name', 'Bob')
    expect([title(), body(), tags(), here.local()]).toEqual(["Bob's plan", 'hello', ['open'], { name: 'Bob' }])
    expect(doc.yDoc.getMap('pyreon').get('title')).toBe("Bob's plan")
  })

  it('is cleared also when the app kept only a map or a text of it', async () => {
    const { map, body } = (() => {
      const doc = createYjsDoc()

      return { map: doc.getMap('notes'), body: syncedText(doc, 'body') }
    })()
    map.set('title', "Ada's plan")
    body.insert(0, 'secret')
    await new Promise((resolve) => setTimeout(resolve))
    globalThis.gc!()
    await resetScope('user')
    expect([map.keys(), body()]).toEqual([[], ''])
  })

  it('is ended also when the app gave only its `yDoc` to something, such as an editor', async () => {
    const { yDoc } = createYjsDoc()
    yDoc.getMap('notes').set('title', "Ada's plan")
    const ended = vi.fn()
    yDoc.on('destroy', ended)
    await new Promise((resolve) => setTimeout(resolve))
    globalThis.gc!()
    await resetScope('user')
    expect(ended).toHaveBeenCalledOnce()
  })

  it('stays where it was at every peer, and the next user brings nothing of the last one along', async () => {
    const doc = createYjsDoc()
    const title = syncedSignal({ doc, key: 'title', initial: '' })
    const team = peerDoc()
    connectYDocs(doc, team)
    title.set('Ada was here')
    await resetScope('user')
    expect(team.getMap('pyreon').get('title')).toBe('Ada was here')
    team.transact(() => team.getMap('pyreon').set('title', 'later'))
    expect(title()).toBe('')

    const other = peerDoc()
    connectYDocs(doc, other)
    expect(other.getMap('pyreon').keys()).toEqual([])
  })

  it('stays as it is when it was made with perUser: false', async () => {
    const doc = createYjsDoc(new Y.Doc(), { perUser: false })
    const title = syncedSignal({ doc, key: 'title', initial: '' })
    const copy = peerDoc()
    connectYDocs(doc, copy)
    title.set('Shared board')
    await resetScope('user')
    title.set('Still shared')
    expect(copy.getMap('pyreon').get('title')).toBe('Still shared')
    await resetScope('test')
    expect(title()).toBe('')
  })

  it('disposed signals are not bound again', async () => {
    const doc = createYjsDoc()
    const body = syncedText(doc, 'body')
    body.insert(0, 'a')
    body.dispose()
    await resetScope('user')
    doc.yDoc.getText('body').insert(0, 'b')
    expect(body()).toBe('a')
  })

  it('works for the engine without Yjs too: the channel closes, the clock goes on', async () => {
    const doc = new PyreonCrdtDoc('me')
    const sent: string[] = []
    const channel: SyncChannel = { send: (data) => void sent.push(data), onMessage: () => {}, onOpen: (cb) => cb(), close: vi.fn() }
    connectPyreonSync(doc, channel)
    const title = syncedSignal({ doc, key: 'title', initial: '' })
    title.set('Ada')
    await resetScope('user')
    expect(title()).toBe('')
    expect(channel.close).toHaveBeenCalledTimes(1)
    const before = sent.length
    title.set('Bob')
    expect(sent).toHaveLength(before)
    expect(doc.encodeState().find((op) => op.value === 'Bob')!.clock).toBeGreaterThan(2)
  })
})

describe('connections', () => {
  it('a WebSocket is closed and not opened again, and whoever waits for it goes on', async () => {
    const opened: { close: ReturnType<typeof vi.fn>; onclose?: (e: unknown) => void }[] = []
    class Socket {
      readyState = 0
      close = vi.fn()

      constructor() {
        opened.push(this)
      }
    }
    const doc = createYjsDoc()
    const link = connectViaWebSocket(doc, 'wss://x', { WebSocketImpl: Socket as never })
    const synced = link.whenSynced().catch((err: Error) => err.message)
    await resetScope('user')
    expect(opened[0]!.close).toHaveBeenCalledTimes(1)
    expect(await synced).toContain('[Pyreon]')
    opened[0]!.onclose?.({ code: 1006 })
    await new Promise((r) => setTimeout(r, 250))
    expect(opened).toHaveLength(1)
  })

  it('a tab that still shows the last user does not reach the next one', async () => {
    const names: string[] = []
    vi.stubGlobal(
      'BroadcastChannel',
      class {
        constructor(name: string) {
          names.push(name)
        }

        postMessage() {}
        close() {}
      },
    )
    await resetScope('user')
    connectViaBroadcastChannel(createYjsDoc(), 'board')
    await resetScope('user')
    connectViaBroadcastChannel(createYjsDoc(), 'board')
    connectViaBroadcastChannel(peerDoc(), 'board')
    expect(new Set(names).size).toBe(3)
    expect(names[2]).toBe('board')
  })
})

describe('persistence', () => {
  it('stores nothing, and says so, after another tab signed the user out', async () => {
    await resetScope('user')
    localStorage.setItem('pyreon:reset', 'another tab')
    const persist = persistViaIndexedDB(createYjsDoc(), 'notes')
    await expect(persist.whenSynced).rejects.toThrow('[Pyreon] persistViaIndexedDB("notes")')
    await persist.dispose()
    localStorage.clear()
  })
})
