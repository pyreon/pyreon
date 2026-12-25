/** `splitProps` returns one object for each list of names, then the rest (#5451). */
import { splitProps } from '../index'

describe('splitProps', () => {
  it('gives each list its own object', () => {
    const [a, bc, rest] = splitProps({ a: 1, b: '2', c: true, d: null }, ['a'], ['b', 'c'])
    const one: number = a.a
    // @ts-expect-error — `b` is in the second object
    expect(a.b).toBeUndefined()
    expect([one, a, bc, rest]).toEqual([1, { a: 1 }, { b: '2', c: true }, { d: null }])
  })

  it('a name in two lists goes to the first, and one that is missing to none', () => {
    const props: { a: number; b?: number } = { a: 1 }
    expect(splitProps(props, ['a', 'b'], ['a'])).toEqual([{ a: 1 }, {}, {}])
  })

  it('keeps live props live in every part', () => {
    let n = 1
    const props = {
      get a() {
        return n
      },
      get b() {
        return n
      },
    }
    const [a, rest] = splitProps(props, ['a'])
    n = 2
    expect([a.a, rest.b]).toEqual([2, 2])
  })

  it('says what it takes when names come without a list', () => {
    // @ts-expect-error — a list is needed
    expect(() => splitProps({ ab: 1 }, 'ab')).toThrow("splitProps(props, ['a', 'b'])")
  })
})
