/**
 * A `<select value>` whose tag is not in the JSX (`styled('select')`, rocketstyle,
 * `h('select')`, `tag="select"`) keeps its value like any other: options may come
 * later, and `form.reset()` goes back to it. Also runs under happy-dom.
 */
import { signal } from '@pyreon/reactivity'
import { flush, mountInBrowser } from '@pyreon/test-utils/browser'
import { describe, expect, it } from 'vitest'
import { Page, SELECTS } from './select-by-name.fixture'

describe.each(SELECTS)('%s', (_name, select) => {
  const mount = (initial: string[]) => {
    const value = signal('b')
    const options = signal(initial)
    const { container } = mountInBrowser(<Page select={select} value={value} options={options} />)

    return { value, options, element: container.querySelector('select')!, form: container.querySelector('form')! }
  }

  it('shows its value when the options come later', async () => {
    const { value, options, element } = mount([])
    options.set(['a', 'b', 'c'])
    await flush()
    expect([element.options.length, element.value]).toEqual([3, 'b'])

    value.set('d')
    await flush()
    options.set(['a', 'b', 'c', 'd'])
    await flush()
    expect(element.value).toBe('d')
  })

  it('goes back to its first value when the form is reset', async () => {
    const { element, form } = mount(['a', 'b', 'c'])
    await flush()
    expect(element.value).toBe('b')
    element.value = 'c'
    form.reset()
    expect(element.value).toBe('b')
  })
})
