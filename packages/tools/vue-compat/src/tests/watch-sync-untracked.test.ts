// Vue parity (#5213): a watcher tracks only its source. With `flush: 'sync'`
// the callback runs inside the watcher's effect, so a value it read used to
// subscribe the watcher, and every write to that value called it again.
import { ref, watch } from '../index'

describe("watch — flush: 'sync' tracks only the source", () => {
  test('a ref the callback reads does not call it again', () => {
    const src = ref(0)
    const other = ref(0)
    const calls: number[] = []
    const stop = watch(
      src,
      (n) => {
        calls.push(n)
        void other.value
      },
      { flush: 'sync' },
    )
    src.value = 1
    other.value = 1
    other.value = 2
    expect(calls).toEqual([1])
    src.value = 2
    expect(calls).toEqual([1, 2])
    stop()
  })

  test('the same holds for an array of sources', () => {
    const a = ref(0)
    const other = ref(0)
    const calls: unknown[] = []
    const stop = watch(
      [a],
      (n) => {
        calls.push(n)
        void other.value
      },
      { flush: 'sync' },
    )
    a.value = 1
    other.value = 1
    expect(calls).toEqual([[1]])
    stop()
  })
})
