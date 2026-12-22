// @vitest-environment node
/**
 * Data written by `persistViaIndexedDB` is read by y-indexeddb (the Yjs
 * IndexedDB provider it replaced) and the other way round, so an app that
 * upgrades keeps its users' offline state with no migration. y-indexeddb is a
 * devDependency used only here, as the oracle for the storage layout.
 */
import 'fake-indexeddb/auto'
import { IndexeddbPersistence } from 'y-indexeddb'
import * as Y from 'yjs'
import { describe, expect, it } from 'vitest'
import { createYjsDoc } from '../crdt/yjs-adapter'
import { persistViaIndexedDB } from '../crdt/yjs-persistence'

let seq = 0
const freshName = (): string => `compat-${++seq}`

async function writeOurs(name: string, edit: (doc: Y.Doc) => void): Promise<void> {
  const doc = createYjsDoc()
  const persist = persistViaIndexedDB(doc, name)
  await persist.whenSynced
  edit(doc.yDoc)
  await persist.destroy()
  // Let the appended writes commit before the next reader opens.
  await new Promise((r) => setTimeout(r, 30))
  doc.destroy()
}

async function readOurs(name: string): Promise<Y.Doc> {
  const doc = createYjsDoc()
  const persist = persistViaIndexedDB(doc, name)
  await persist.whenSynced
  await persist.destroy()

  return doc.yDoc
}

async function writeTheirs(name: string, edit: (doc: Y.Doc) => void): Promise<void> {
  const doc = new Y.Doc()
  const provider = new IndexeddbPersistence(name, doc)
  await provider.whenSynced
  edit(doc)
  await new Promise((r) => setTimeout(r, 30))
  await provider.destroy()
  doc.destroy()
}

async function readTheirs(name: string): Promise<Y.Doc> {
  const doc = new Y.Doc()
  const provider = new IndexeddbPersistence(name, doc)
  await provider.whenSynced
  await provider.destroy()

  return doc
}

function editMany(doc: Y.Doc, from: number, count: number): void {
  const list = doc.getArray<number>('list')
  for (let i = from; i < from + count; i++) {
    list.push([i])
  }
  doc.getMap('m').set(`k${from}`, from)
  doc.getText('t').insert(0, `${from};`)
}

const snapshot = (doc: Y.Doc): unknown => ({
  list: doc.getArray('list').toJSON(),
  m: doc.getMap('m').toJSON(),
  t: doc.getText('t').toString(),
})

describe('persistViaIndexedDB ⇄ y-indexeddb', () => {
  it('y-indexeddb reads what persistViaIndexedDB stored, and the reverse', async () => {
    const name = freshName()
    const reference = new Y.Doc()

    await writeOurs(name, (doc) => editMany(doc, 0, 5))
    editMany(reference, 0, 5)
    expect(snapshot(await readTheirs(name))).toEqual(snapshot(reference))

    await writeTheirs(name, (doc) => editMany(doc, 100, 5))
    // The edit lands on a doc that already holds the first batch.
    const expected = await readTheirs(name)
    expect(snapshot(await readOurs(name))).toEqual(snapshot(expected))
    expect(expected.getArray('list').length).toBe(10)
  })

  it('a database y-indexeddb created first is read and extended by persistViaIndexedDB', async () => {
    const name = freshName()
    await writeTheirs(name, (doc) => editMany(doc, 0, 3))
    await writeOurs(name, (doc) => editMany(doc, 50, 3))
    const ours = await readOurs(name)
    const theirs = await readTheirs(name)
    expect(snapshot(ours)).toEqual(snapshot(theirs))
    expect(ours.getArray('list').toJSON()).toEqual([0, 1, 2, 50, 51, 52])
  })

  it('compacted state written by either side is read by the other', async () => {
    const name = freshName()
    // One update per push: well past the 500-entry threshold.
    await writeOurs(name, (doc) => {
      const list = doc.getArray<number>('list')
      for (let i = 0; i < 520; i++) {
        list.push([i])
      }
    })
    // persistViaIndexedDB merges a store past the threshold when it loads it.
    await readOurs(name)
    const theirs = await readTheirs(name)
    expect(theirs.getArray('list').length).toBe(520)

    await writeTheirs(name, (doc) => {
      const list = doc.getArray<number>('list')
      for (let i = 0; i < 30; i++) {
        list.push([1000 + i])
      }
    })
    const ours = await readOurs(name)
    expect(ours.getArray('list').length).toBe(550)
    expect(snapshot(ours)).toEqual(snapshot(await readTheirs(name)))
  })
})
