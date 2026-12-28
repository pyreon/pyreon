import { useUrlState } from '../index'
import { inferSerializer } from '../serializers'
import { ownScope, tick } from './helpers'

ownScope()

/** Helper: set window.location.search. */
function setSearch(search: string) {
  const url = new URL(window.location.href)
  url.search = search
  history.replaceState(null, '', url.toString())
}

beforeEach(() => {
  setSearch('')
})

afterEach(() => {
  setSearch('')
})

// ─── Signal update changes URL ──────────────────────────────────────────────

describe('signal update changes URL', () => {
  it('string value updates URL correctly', async () => {
    const name = useUrlState('name', '')
    name.set('alice')
    await tick()
    expect(new URLSearchParams(window.location.search).get('name')).toBe('alice')
  })

  it('number value updates URL correctly', async () => {
    const count = useUrlState('count', 0)
    count.set(42)
    await tick()
    expect(new URLSearchParams(window.location.search).get('count')).toBe('42')
  })

  it('boolean value updates URL correctly', async () => {
    const active = useUrlState('active', false)
    active.set(true)
    await tick()
    expect(new URLSearchParams(window.location.search).get('active')).toBe('true')
  })

  it('array value updates URL correctly (comma format)', async () => {
    const tags = useUrlState('tags', [] as string[])
    tags.set(['a', 'b', 'c'])
    await tick()
    expect(new URLSearchParams(window.location.search).get('tags')).toBe('a,b,c')
  })

  it('array value updates URL correctly (repeat format)', async () => {
    const tags = useUrlState('tags', [] as string[], { arrayFormat: 'repeat' })
    tags.set(['x', 'y'])
    await tick()
    expect(new URLSearchParams(window.location.search).getAll('tags')).toEqual(['x', 'y'])
  })

  it('object value updates URL as JSON', async () => {
    const filter = useUrlState('filter', { min: 0, max: 100 })
    filter.set({ min: 5, max: 50 })
    await tick()
    const raw = new URLSearchParams(window.location.search).get('filter')
    expect(JSON.parse(raw!)).toEqual({ min: 5, max: 50 })
  })
})

// ─── inferSerializer unit tests ─────────────────────────────────────────────

describe('inferSerializer', () => {
  it('infers number serializer', () => {
    const { serialize, deserialize } = inferSerializer(0)
    expect(serialize(42)).toBe('42')
    expect(deserialize('42')).toBe(42)
  })

  it('infers boolean serializer', () => {
    const { serialize, deserialize } = inferSerializer(false)
    expect(serialize(true)).toBe('true')
    expect(deserialize('true')).toBe(true)
    expect(deserialize('false')).toBe(false)
  })

  it('infers string serializer', () => {
    const { serialize, deserialize } = inferSerializer('')
    expect(serialize('hello')).toBe('hello')
    expect(deserialize('hello')).toBe('hello')
  })

  it('infers array serializer with comma format', () => {
    const { serialize, deserialize } = inferSerializer([] as string[])
    expect(serialize(['a', 'b'])).toBe('a,b')
    expect(deserialize('a,b')).toEqual(['a', 'b'])
    expect(deserialize('')).toEqual([])
  })

  it('infers object serializer via JSON', () => {
    const { serialize, deserialize } = inferSerializer({ a: 1 })
    expect(serialize({ a: 2 })).toBe(JSON.stringify({ a: 2 }))
    expect(deserialize('{"a":3}')).toEqual({ a: 3 })
  })

  it('falls back to string for unknown types', () => {
    const { serialize, deserialize } = inferSerializer(Symbol() as any)
    expect(typeof serialize(Symbol())).toBe('string')
    expect(typeof deserialize('test')).toBe('string')
  })

  it('handles NaN for number deserializer', () => {
    const { deserialize } = inferSerializer(42)
    expect(deserialize('not-a-number')).toBe(42) // falls back to default
  })
})
