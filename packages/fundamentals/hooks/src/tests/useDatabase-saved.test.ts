// `insert` and `delete` say whether the change is saved. What the storage does not take, because it is full or because the
// browser blocks it, can still be read until the page is reloaded, and the next change that leaves room for it saves it too.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDatabase, type PyreonRecord, type UseDatabaseOptions } from '../useDatabase'

const note = (id: string, text: string): PyreonRecord => ({ id, fields: { text } })
const texts = (records: readonly PyreonRecord[]) => records.map((r) => `${r.id}:${r.fields.text}`)

/** `full`: it can be read, and has no room. `blocked`: every call throws. */
let storage: 'works' | 'full' | 'blocked' = 'works'
/** The longest text that a storage which works takes. */
let limit = Infinity
let disk = new Map<string, string>()
let count = 0
let notes = ''

const realStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

const useStorage = (descriptor: PropertyDescriptor) =>
  Object.defineProperty(globalThis, 'localStorage', { ...descriptor, configurable: true })

/** Random numbers that are the same in every run. */
const mulberry32 = (seed: number) => {
  let state = seed

  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

const refuse = (name: string): never => {
  throw new DOMException(name, name)
}

/** What a reload, or another tab, finds. */
const saved = () => texts(JSON.parse(disk.get(`pyreon:db:${notes}`) ?? '[]') as PyreonRecord[])
const otherTabWrites = (...records: PyreonRecord[]) => disk.set(`pyreon:db:${notes}`, JSON.stringify(records))

beforeEach(() => {
  // What a page remembers outlives a test, so each has a collection of its own.
  notes = `saved-${++count}`
  storage = 'works'
  limit = Infinity
  disk = new Map()
  const fake: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
    getItem: (name) => (storage === 'blocked' ? refuse('SecurityError') : (disk.get(name) ?? null)),
    setItem: (name, value) => (storage === 'works' && value.length <= limit ? void disk.set(name, value) : refuse('QuotaExceededError')),
    removeItem: (name) => void disk.delete(name),
  }
  useStorage({ value: fake })
})

afterEach(() => {
  if (realStorage) Object.defineProperty(globalThis, 'localStorage', realStorage)
})

const HANDLES: readonly [string, UseDatabaseOptions][] = [
  ['the signed-in user', {}],
  ['the browser', { perUser: false }],
]

describe.each(HANDLES)('a full storage, records of %s', (_whose, options) => {
  it('says whether a change is saved', () => {
    const db = useDatabase(options)
    expect(db.insert(notes, note('1', 'one'))).toBe(true)

    storage = 'full'
    expect(db.insert(notes, note('2', 'two'))).toBe(false)
    expect(db.insert(notes, note('1', 'changed'))).toBe(false)
    expect(db.delete(notes, '1')).toBe(false)

    storage = 'works'
    expect(db.insert(notes, note('3', 'three'))).toBe(true)
    expect(db.delete(notes, '3')).toBe(true)
    // There is none any more.
    expect(db.delete(notes, '3')).toBe(false)
  })

  it('a new, a changed and a deleted record can be read back, through every handle of the page', () => {
    const db = useDatabase(options)
    for (const [id, text] of [['1', 'one'], ['2', 'two'], ['3', 'three']] as const) db.insert(notes, note(id, text))

    storage = 'full'
    db.insert(notes, note('4', 'four'))
    db.insert(notes, note('2', 'changed'))
    db.delete(notes, '3')

    for (const handle of [db, useDatabase(options)]) {
      expect(texts(handle.all(notes))).toEqual(['1:one', '2:changed', '4:four'])
      expect(handle.count(notes)).toBe(3)
      expect(handle.get(notes, '4')).toEqual(note('4', 'four'))
      expect(handle.get(notes, '3')).toBeNull()
      expect(texts(handle.find(notes, 'text', 'changed'))).toEqual(['2:changed'])
      expect(handle.find(notes, 'text', 'two')).toEqual([])
    }
    expect(saved()).toEqual(['1:one', '2:two', '3:three'])
  })

  it('the next change that can be saved saves the earlier ones', () => {
    const db = useDatabase(options)
    db.insert(notes, note('1', 'one'))
    db.insert(notes, note('2', 'two'))

    storage = 'full'
    db.insert(notes, note('3', 'three'))
    db.delete(notes, '1')

    storage = 'works'
    expect(db.insert(notes, note('2', 'changed'))).toBe(true)
    expect(saved()).toEqual(['2:changed', '3:three'])

    // From here on the storage decides again, also about what another tab deletes.
    otherTabWrites(note('2', 'changed'))
    expect(texts(db.all(notes))).toEqual(['2:changed'])
  })

  it('the same insert once more is the way to try again', () => {
    const db = useDatabase(options)
    storage = 'full'
    expect(db.insert(notes, note('1', 'one'))).toBe(false)
    expect(db.insert(notes, note('1', 'one'))).toBe(false)
    expect(texts(db.all(notes))).toEqual(['1:one'])

    storage = 'works'
    expect(db.insert(notes, note('1', 'one'))).toBe(true)
    expect(saved()).toEqual(['1:one'])
  })

  it('a delete that makes room saves what waited', () => {
    const db = useDatabase(options)
    db.insert(notes, note('1', 'one'))
    storage = 'full'
    db.insert(notes, note('2', 'two'))
    storage = 'works'
    expect(db.delete(notes, '1')).toBe(true)
    expect(saved()).toEqual(['2:two'])
  })

  describe('while a large record waits', () => {
    const large = 'x'.repeat(500)
    const length = () => disk.get(`pyreon:db:${notes}`)!.length

    /** One record of 100 characters and one of 20 are saved, and there is room for 20 more. */
    const almostFull = () => {
      const db = useDatabase(options)
      db.insert(notes, note('old', 'o'.repeat(100)))
      db.insert(notes, note('other', 'p'.repeat(20)))
      limit = length() + 20
      expect(db.insert(notes, note('large', large))).toBe(false)

      return db
    }

    it('a record can be deleted to make room', () => {
      const db = almostFull()
      expect(db.delete(notes, 'old')).toBe(true)
      expect(saved()).toEqual([`other:${'p'.repeat(20)}`])
      expect(db.all(notes).map((r) => r.id)).toEqual(['other', 'large'])
    })

    it('a record can get a smaller value', () => {
      const db = almostFull()
      expect(db.insert(notes, note('old', 'short'))).toBe(true)
      expect(saved()).toEqual(['old:short', `other:${'p'.repeat(20)}`])
      expect(db.get(notes, 'large')).toEqual(note('large', large))
    })

    it('a small one can be inserted once there is room', () => {
      const db = almostFull()
      expect(db.insert(notes, note('small', 'small'))).toBe(false)
      expect(db.delete(notes, 'other')).toBe(true)
      // It waited, and went along.
      expect(saved()).toEqual([`old:${'o'.repeat(100)}`, 'small:small'])
      expect(db.insert(notes, note('b', ''))).toBe(true)
      expect(db.all(notes).map((r) => r.id)).toEqual(['old', 'small', 'b', 'large'])
    })

    it('it is saved with the first change that leaves room for it', () => {
      const db = almostFull()
      db.delete(notes, 'old')
      limit = length() + 600
      expect(db.insert(notes, note('other', 'changed'))).toBe(true)
      expect(saved()).toEqual(['other:changed', `large:${large}`])
    })

    it('what another tab saved since stays', () => {
      const db = almostFull()
      otherTabWrites(note('old', 'o'.repeat(100)), note('theirs', 'from there'))
      expect(db.delete(notes, 'old')).toBe(true)
      expect(saved()).toEqual(['theirs:from there'])
    })

    it('one that is deleted before it was saved leaves nothing to look at', () => {
      const db = almostFull()
      for (let i = 0; i < 50; i++) {
        expect(db.insert(notes, note(`${i}`, large))).toBe(false)
        expect(db.delete(notes, `${i}`)).toBe(true)
      }
      const parse = vi.spyOn(JSON, 'parse')
      expect(db.count(notes)).toBe(3)
      // The collection and the large one.
      expect(parse).toHaveBeenCalledTimes(2)
      parse.mockRestore()
    })
  })

  it('any order of changes in a storage with little room', () => {
    const seen = new Set<string>()
    const mine = notes
    for (let seed = 1; seed <= 300; seed++) {
      notes = `${mine}-${seed}`
      limit = 400
      const next = mulberry32(seed)
      const db = useDatabase(options)
      const model = new Map<string, string>()
      const steps: string[] = []
      for (let step = 0; step < 15; step++) {
        const id = 'abcde'[Math.floor(next() * 5)]!
        const before = new Map((JSON.parse(disk.get(`pyreon:db:${notes}`) ?? '[]') as PyreonRecord[]).map((r) => [r.id, r.fields.text!]))
        const isDelete = next() < 0.35
        const text = isDelete ? undefined : 'x'.repeat(Math.floor(next() * 260))
        const answer = text === undefined ? db.delete(notes, id) : db.insert(notes, note(id, text))
        steps.push(`${id} ${text?.length ?? 'gone'}: ${answer}`)
        const after = new Map((JSON.parse(disk.get(`pyreon:db:${notes}`) ?? '[]') as PyreonRecord[]).map((r) => [r.id, r.fields.text!]))
        const why = steps.join(', ')
        if (isDelete && !model.has(id)) expect(answer, why).toBe(false)
        else {
          // `true` is said of what is in the storage, and only of that.
          expect(answer, why).toBe(after.get(id) === text)
          // What needs no more room than before is always saved.
          if (before.has(id) && (text ?? '').length <= before.get(id)!.length) expect(answer, why).toBe(true)
        }
        if (text === undefined) model.delete(id)
        else model.set(id, text)
        expect(new Map(db.all(notes).map((r) => [r.id, r.fields.text])), why).toEqual(model)
        for (const [other, value] of after) if (other !== id && before.get(other) !== value) expect(value, why).toBe(model.get(other))
      }
      seen.add(steps.join())
    }
    // Different ones, not only many.
    expect(seen.size).toBe(300)
  })

  it('keeps what another tab writes in between', () => {
    const db = useDatabase(options)
    db.insert(notes, note('1', 'one'))
    db.insert(notes, note('2', 'two'))

    storage = 'full'
    db.insert(notes, note('3', 'mine'))
    db.delete(notes, '2')
    otherTabWrites(note('1', 'theirs'), note('2', 'two'), note('4', 'four'))
    expect(texts(db.all(notes))).toEqual(['1:theirs', '4:four', '3:mine'])

    storage = 'works'
    expect(db.insert(notes, note('5', 'five'))).toBe(true)
    expect(saved()).toEqual(['1:theirs', '4:four', '3:mine', '5:five'])
  })

  it('a newer record that another tab saved counts, not the change that was refused', () => {
    const db = useDatabase(options)
    for (const [id, text] of [['1', 'one'], ['2', 'two'], ['3', 'three']] as const) db.insert(notes, note(id, text))

    storage = 'full'
    db.insert(notes, note('1', 'mine'))
    db.delete(notes, '2')
    db.insert(notes, note('3', 'mine'))
    db.insert(notes, note('4', 'mine'))
    expect(texts(db.all(notes))).toEqual(['1:mine', '3:mine', '4:mine'])

    // It saves 1, 2 and 4, and deletes 3.
    otherTabWrites(note('1', 'theirs'), note('2', 'theirs'), note('4', 'theirs'))
    expect(texts(db.all(notes))).toEqual(['1:theirs', '2:theirs', '4:theirs'])

    storage = 'works'
    expect(db.insert(notes, note('5', 'five'))).toBe(true)
    expect(saved()).toEqual(['1:theirs', '2:theirs', '4:theirs', '5:five'])
  })

  it('also when the next change comes before the next read, and when the storage has the first record again later', () => {
    const db = useDatabase(options)
    db.insert(notes, note('1', 'one'))
    storage = 'full'
    db.insert(notes, note('1', 'mine'))
    otherTabWrites(note('1', 'theirs'))
    expect(db.insert(notes, note('2', 'two'))).toBe(false)
    otherTabWrites(note('1', 'one'))
    expect(texts(db.all(notes))).toEqual(['1:one', '2:two'])

    // A change of the newer record is refused over that one.
    otherTabWrites(note('1', 'theirs'))
    db.insert(notes, note('1', 'mine again'))
    expect(texts(db.all(notes))).toEqual(['1:mine again', '2:two'])

    storage = 'works'
    expect(db.insert(notes, note('3', 'three'))).toBe(true)
    expect(saved()).toEqual(['1:mine again', '2:two', '3:three'])
  })

  it('has the same order as a storage with room', () => {
    const steps = (collection: string): string[] => {
      const db = useDatabase(options)
      db.insert(collection, note('3', 'three'))
      db.insert(collection, note('4', 'four'))
      // Deleted and inserted again: at the end, also the one that was saved before.
      db.delete(collection, '3')
      db.insert(collection, note('3', 'again'))
      db.delete(collection, '1')
      db.insert(collection, note('1', 'again'))
      db.insert(collection, note('4', 'changed'))

      return texts(db.all(collection))
    }
    const withRoom = `${notes}-room`
    for (const collection of [notes, withRoom]) {
      useDatabase(options).insert(collection, note('1', 'one'))
      useDatabase(options).insert(collection, note('2', 'two'))
    }
    const expected = steps(withRoom)
    expect(expected).toEqual(['2:two', '4:changed', '3:again', '1:again'])
    storage = 'full'
    expect(steps(notes)).toEqual(expected)
  })

  it('a record that is not saved is a copy, as one that is', () => {
    const db = useDatabase(options)
    storage = 'full'
    const draft = { id: '1', fields: { text: 'one' } }
    db.insert(notes, draft)
    draft.fields.text = 'typed later'
    expect(texts(db.all(notes))).toEqual(['1:one'])

    const read = db.get(notes, '1') as { fields: Record<string, string> }
    read.fields.text = 'changed by the reader'
    expect(texts(db.all(notes))).toEqual(['1:one'])
  })
})

describe('a storage that is blocked', () => {
  const BLOCKS: readonly [string, () => void][] = [
    ['every call throws', () => void (storage = 'blocked')],
    ['there is none', () => void useStorage({ value: undefined })],
    ['a WebView without storage has null', () => void useStorage({ value: null })],
    ['asking for it throws', () => void useStorage({ get: () => refuse('SecurityError') })],
  ]

  it.each(BLOCKS)('%s: nothing is saved, and what the page wrote can be read back', (_how, block) => {
    block()
    const db = useDatabase()
    expect(db.insert(notes, note('1', 'one'))).toBe(false)
    expect(db.insert(notes, note('2', 'two'))).toBe(false)
    expect(texts(db.all(notes))).toEqual(['1:one', '2:two'])
    expect(db.delete(notes, '1')).toBe(false)
    expect(texts(db.all(notes))).toEqual(['2:two'])
    // The list is the caller's own.
    db.all(notes).pop()
    expect(db.count(notes)).toBe(1)
  })

  it('what was saved before can still be read', () => {
    const db = useDatabase()
    db.insert(notes, note('1', 'one'))
    storage = 'blocked'
    db.insert(notes, note('2', 'two'))
    expect(texts(db.all(notes))).toEqual(['1:one', '2:two'])

    storage = 'works'
    expect(texts(db.all(notes))).toEqual(['1:one', '2:two'])
    expect(db.insert(notes, note('3', 'three'))).toBe(true)
    expect(saved()).toEqual(['1:one', '2:two', '3:three'])
  })

  it('a saved record that the page could not read counts, not the one inserted meanwhile', () => {
    otherTabWrites(note('1', 'one'), note('2', 'saved'))
    storage = 'blocked'
    const db = useDatabase()
    expect(db.get(notes, '2')).toBeNull()
    expect(db.insert(notes, note('2', 'default'))).toBe(false)
    expect(db.insert(notes, note('3', 'three'))).toBe(false)
    expect(texts(db.all(notes))).toEqual(['2:default', '3:three'])

    storage = 'works'
    expect(texts(db.all(notes))).toEqual(['1:one', '2:saved', '3:three'])
    expect(db.insert(notes, note('4', 'four'))).toBe(true)
    expect(saved()).toEqual(['1:one', '2:saved', '3:three', '4:four'])
    // Now it is known, and can be replaced.
    expect(db.insert(notes, note('2', 'changed'))).toBe(true)
    expect(saved()).toEqual(['1:one', '2:changed', '3:three', '4:four'])
  })

  it('what another tab saved meanwhile counts once it can be read again', () => {
    const db = useDatabase()
    db.insert(notes, note('1', 'one'))
    db.insert(notes, note('2', 'two'))
    storage = 'blocked'
    db.insert(notes, note('1', 'mine'))
    db.insert(notes, note('1', 'mine again'))
    db.insert(notes, note('2', 'mine'))
    otherTabWrites(note('1', 'theirs'), note('2', 'two'))
    expect(texts(db.all(notes))).toEqual(['1:mine again', '2:mine'])

    storage = 'works'
    expect(texts(db.all(notes))).toEqual(['1:theirs', '2:mine'])
  })
})

it('after a sign-out in another tab nothing is saved, and what waited is gone', () => {
  const cities = `${notes}-cities`
  const db = useDatabase()
  const shared = useDatabase({ perUser: false })
  db.insert(notes, note('1', 'one'))
  storage = 'full'
  expect(db.insert(notes, note('2', 'mine'))).toBe(false)
  expect(shared.insert(cities, note('1', 'Brno'))).toBe(false)

  storage = 'works'
  disk.set('pyreon:reset', 'another tab')
  expect(db.all(notes)).toEqual([])
  expect(db.insert(notes, note('3', 'late'))).toBe(false)
  expect(db.all(notes)).toEqual([])
  expect(saved()).toEqual(['1:one'])
  // What does not belong to the user stays.
  expect(texts(shared.all(cities))).toEqual(['1:Brno'])
})
