/** Cells of one page share one state: the address and what was written since. */
import { computed, effect, effectScope, setCurrentScope, signal } from '@pyreon/reactivity'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUrlState } from '../index'
import { ownScope, tick } from './helpers'

const at = (path: string) => history.replaceState(null, '', path)

ownScope()
beforeEach(() => at('/'))

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('two cells of one parameter', () => {
  it.each([
    ['text', '', 'hello', {}],
    ['a list with commas', ['z'], ['x', 'y'], {}],
    ['a repeated parameter', ['z'], ['x', 'y'], { arrayFormat: 'repeat' }],
    ['a debounced write', '', 'hello', { debounceMs: 50 }],
  ] as const)('show the same at once: %s', (_name, fallback, value, options) => {
    const a = useUrlState<unknown>('k', fallback, options)
    const b = useUrlState<unknown>('k', fallback, options)
    a.set(value)
    expect(b()).toEqual(value)
    b.reset()
    expect(a()).toEqual(fallback)
    a.set(value)
    a.remove()
    expect(b()).toEqual(fallback)
  })

  it('another spelling of the same value is no change', () => {
    at('/?page=2')
    const onChange = vi.fn()
    const page = useUrlState('page', 1, { onChange })
    at('/?page=02')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(page()).toBe(2)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('only the other one hears of the write through `onChange`', () => {
    const own = vi.fn()
    const other = vi.fn()
    const unrelated = vi.fn()
    const writer = useUrlState<number>('page', 1, { onChange: own })
    useUrlState<number>('page', 1, { onChange: other })
    useUrlState('q', '', { onChange: unrelated })
    writer.set(4)
    expect(own).not.toHaveBeenCalled()
    expect(other.mock.calls).toEqual([[4]])
    expect(unrelated).not.toHaveBeenCalled()
  })

  it('a cell whose component is gone hears nothing more', async () => {
    const seen = vi.fn()
    const scope = effectScope()
    scope.runInScope(() => useUrlState<number>('page', 1, { onChange: seen }))
    const writer = useUrlState('page', 1)
    writer.set(2)
    scope.dispose()
    writer.set(3)
    await tick()
    expect(seen.mock.calls).toEqual([[2]])
  })
})

describe('a cell made in an effect', () => {
  const go = (path: string) => {
    at(path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }

  it.each([
    ['on its own', () => {}],
    ['in a component', undefined],
  ])('%s ends with the run that made it', (_, outside) => {
    if (outside) setCurrentScope(null)
    const seen = vi.fn()
    const again = signal(0)
    const running = effect(() => {
      again()
      useUrlState('z', 0, { onChange: seen })
    })
    for (let i = 1; i <= 20; i++) again.set(i)
    go('/?z=1')
    expect(seen.mock.calls).toEqual([[1]])
    running.dispose()
    go('/?z=2')
    expect(seen).toHaveBeenCalledTimes(1)
  })
})

describe('one tick, one history entry', () => {
  it.each([
    ['replaceState', true],
    ['pushState', false],
  ] as const)('%s runs once for any number of writes', async (method, replace) => {
    const spy = vi.spyOn(history, method)
    const { page, q } = useUrlState({ page: 1, q: '' }, { replace })
    const tags = useUrlState('tags', [] as string[], { arrayFormat: 'repeat' })
    page.set(2)
    q.set('hello')
    page.set(3)
    tags.set(['a', 'b'])
    expect(spy).not.toHaveBeenCalled()
    await tick()
    expect(spy).toHaveBeenCalledTimes(1)
    expect(location.search).toBe('?page=3&q=hello&tags=a&tags=b')
  })

  it('a write without a delay takes the delayed ones along', async () => {
    vi.useFakeTimers()
    const spy = vi.spyOn(history, 'replaceState')
    const q = useUrlState('q', '', { debounceMs: 100 })
    const page = useUrlState('page', 1)
    q.set('hello')
    page.set(2)
    await tick()
    expect(location.search).toBe('?q=hello&page=2')
    vi.advanceTimersByTime(200)
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('`reset` waits like a write; `remove` does not, and nothing follows it', async () => {
    vi.useFakeTimers()
    at('/?q=hat')
    const q = useUrlState('q', '', { debounceMs: 50 })
    q.reset()
    await vi.advanceTimersByTimeAsync(49)
    expect(location.search).toBe('?q=hat')
    await vi.advanceTimersByTimeAsync(1)
    expect(location.search).toBe('')

    q.set('cap')
    await vi.advanceTimersByTimeAsync(50)
    expect(location.search).toBe('?q=cap')
    q.set('cape')
    q.remove()
    await tick()
    expect([q(), location.search]).toEqual(['', ''])
    await vi.advanceTimersByTimeAsync(100)
    expect(location.search).toBe('')
  })

  it('Back restores what the entry had', async () => {
    const { page, q } = useUrlState({ page: 1, q: '' }, { replace: false })
    page.set(2)
    q.set('a')
    await tick()
    const popped = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }))
    history.back()
    await popped
    expect([page(), q()]).toEqual([1, ''])
  })
})

describe('`resets`', () => {
  it('removes the parameters in the same entry, and never the cell itself', async () => {
    at('/?page=5&tab=2')
    const spy = vi.spyOn(history, 'pushState')
    const { q, page } = useUrlState({ q: '', page: 1 }, { resets: ['page', 'tab'], replace: false })
    const seen: unknown[] = []
    effect(() => void seen.push([q(), page()]))
    q.set('x')
    expect([q(), page()]).toEqual(['x', 1])
    await tick()
    expect(location.search).toBe('?q=x')
    page.set(3)
    await tick()
    expect(location.search).toBe('?q=x&page=3')
    expect(spy).toHaveBeenCalledTimes(2)
    expect(seen).toEqual([['', 5], ['x', 1], ['x', 3]])
  })

  /** `/` at page 1, then page 2, then page 3. */
  const pages = () => {
    at('/?page=2')
    history.pushState(null, '', '/?page=3')

    return useUrlState({ q: '', page: 1 }, { resets: 'page', debounceMs: 300 })
  }
  const back = () => {
    at('/?page=2')
    window.dispatchEvent(new PopStateEvent('popstate'))
  }

  it('hold as long as the edit waits: Back before the delay ends still gives the first page', () => {
    vi.useFakeTimers()
    const { q, page } = pages()
    q.set('hi')
    expect(page()).toBe(1)
    back()
    expect([q(), page()]).toEqual(['hi', 1])
    vi.advanceTimersByTime(300)
    expect(location.search).toBe('?q=hi')
    expect([q(), page()]).toEqual(['hi', 1])
  })

  it('leave a page chosen after the edit alone', () => {
    vi.useFakeTimers()
    const { q, page } = pages()
    page.set(9)
    q.set('hi')
    expect(page()).toBe(1)
    page.set(4)
    expect([q(), page()]).toEqual(['hi', 4])
    vi.advanceTimersByTime(300)
    expect(location.search).toBe('?page=4&q=hi')
  })

  it('go with the edit when the address decides about it', () => {
    vi.useFakeTimers()
    const { q, page } = pages()
    q.set('hi')
    at('/?page=3&q=theirs')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect([q(), page()]).toEqual(['theirs', 3])
    vi.advanceTimersByTime(300)
    expect(location.search).toBe('?page=3&q=theirs')
  })

  it('a write that changes nothing resets nothing', async () => {
    at('/?q=x&page=5')
    const { q, page } = useUrlState({ q: '', page: 1 }, { resets: 'page' })
    q.set('x')
    await tick()
    expect(page()).toBe(5)
    expect(location.search).toBe('?q=x&page=5')
  })
})

describe('a cell is a signal', () => {
  it('has the whole contract: update, peek, subscribe, direct, `_v`, label', () => {
    const page = useUrlState('page', 1)
    const double = computed(() => page() * 2)
    const heard = vi.fn()
    const direct = vi.fn()
    page.subscribe(heard)
    page.direct(direct)
    page.update((n) => n + 1)
    expect([page.peek(), double(), (page as unknown as { _v: number })._v]).toEqual([2, 4, 2])
    expect(heard).toHaveBeenCalledTimes(1)
    expect(direct).toHaveBeenCalledTimes(1)
    page.label = 'page'
    expect(page.debug().name).toBe('page')
  })

  it('keeps the very value it was given', async () => {
    const value = { min: 1 }
    const f = useUrlState('f', { min: 0 })
    f.set(value)
    await tick()
    expect(f()).toBe(value)
  })

  it('wakes a reader of two cells once per batch of writes from outside', () => {
    const { page, q } = useUrlState({ page: 1, q: '' })
    let runs = 0
    const both = signal('')
    effect(() => {
      both.set(`${page()}${q()}`)
      runs++
    })
    at('/?page=2&q=x')
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(both()).toBe('2x')
    expect(runs).toBe(2)
  })
})

describe('`clearOnDefault: false`', () => {
  it.each([
    ['a number', 1, 5, {}, '?k=1'],
    ['a list with commas', ['a'], ['x'], {}, '?k=a'],
    ['a repeated parameter', ['a', 'b'], ['x'], { arrayFormat: 'repeat' }, '?k=a&k=b'],
  ] as const)('writes the default: %s', async (_name, fallback, value, options, search) => {
    const cell = useUrlState<unknown>('k', fallback, { ...options, clearOnDefault: false })
    cell.set(value)
    cell.set(fallback)
    await tick()
    expect(location.search).toBe(search)
    cell.set(value)
    cell.reset()
    await tick()
    expect(location.search).toBe(search)
    cell.remove()
    await tick()
    expect(location.search).toBe('')
  })
})
