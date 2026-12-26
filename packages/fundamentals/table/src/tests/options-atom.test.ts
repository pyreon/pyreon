// The atom of `table.options` on its own: table-core reads and writes it as it does any other atom.
import { effect } from '@pyreon/reactivity'
import { describe, expect, it } from 'vitest'
import { optionsAtom } from '../options-atom'

interface Options {
  a: number
  b?: number
}

describe('optionsAtom', () => {
  it('takes the next options as a value or as a function of the last ones', () => {
    const atom = optionsAtom<Options>({ a: 1 })
    atom.set({ a: 2 })
    expect(atom.get().a).toBe(2)
    atom.set((last) => ({ ...last, b: last.a + 1 }))
    expect({ ...atom.get() }).toEqual({ a: 2, b: 3 })
    expect(Object.hasOwn(atom.get(), 'b')).toBe(true)
    atom.set({ a: 2 })
    expect(Object.hasOwn(atom.get(), 'b')).toBe(false)
  })

  it('tells who has subscribed, by a function or by an observer, until they leave', () => {
    const atom = optionsAtom<Options>({ a: 1 })
    const seen: string[] = []
    const one = atom.subscribe((options) => seen.push(`one ${options.a}`))
    const two = atom.subscribe({ next: (options) => seen.push(`two ${options.a}`) })
    atom.set({ a: 2 })
    one.unsubscribe()
    atom.set({ a: 3 })
    two.unsubscribe()
    atom.set({ a: 4 })
    expect(seen).toEqual(['one 2', 'two 2', 'two 3'])
  })

  it('is silent when the options are the same', () => {
    const atom = optionsAtom<Options>({ a: 1 })
    const seen: string[] = []
    const { unsubscribe } = atom.subscribe(() => seen.push('told'))
    const reader = effect(() => {
      seen.push(`a ${atom.get().a}`)
    })
    atom.set((last) => last)
    expect(seen).toEqual(['a 1'])
    atom.set({ a: 1, b: 2 })
    expect(seen).toEqual(['a 1', 'told'])
    reader.dispose()
    unsubscribe()
  })

  it('refuses a write to frozen options, as the object itself does', () => {
    const options = optionsAtom<Options>(Object.freeze({ a: 1 })).get()
    expect(() => {
      options.a = 2
    }).toThrow(TypeError)
    expect(options.a).toBe(1)
  })
})
