/** What a handler gets. The expected values come from runs of React 19. */
import { fire, stage, write } from '@pyreon/test-utils/compat'
import { createRoot } from '../dom'
import * as react from '../index'
import type { ChangeEvent, MouseEvent, SyntheticEvent } from '../index'

const { act, createElement: h } = react

describe('the event a handler gets', () => {
  const { page } = stage({ ...react, h, root: createRoot })
  const at = (selector: string) => page.el.querySelector<HTMLElement>(selector)!
  const show = (view: react.ReactNode) => act(() => createRoot(page.el).render(view))

  it('has the data of the browser as fields of its own, and the event of the browser', async () => {
    let event!: MouseEvent<HTMLButtonElement>
    await show(h('button', { onClick: (e: MouseEvent<HTMLButtonElement>) => (event = e) }, h('b', null, 'x')))
    const native = new globalThis.MouseEvent('click', { bubbles: true, cancelable: true, clientX: 7, shiftKey: true })
    at('b').dispatchEvent(native)

    expect(event.nativeEvent).toBe(native)
    expect(event).not.toBeInstanceOf(Event)
    expect({ ...event }).toMatchObject({ type: 'click', clientX: 7, shiftKey: true, bubbles: true })
    expect([event.target, event.currentTarget]).toEqual([at('b'), at('button')])
    expect(event.composedPath()[0]).toBe(at('b'))
    expect(event.offsetX).toBe(native.offsetX)
    // The browser has to compute the layout for this one, so it is read only for who asks.
    expect(Object.getOwnPropertyDescriptor(event, 'offsetX')?.get).toBeTypeOf('function')
    expect(event.persist()).toBeUndefined()
  })

  it('is the same one for every handler of an event, with the element of each as currentTarget', async () => {
    const seen: [SyntheticEvent, EventTarget][] = []
    const onClick = (e: SyntheticEvent) => void seen.push([e, e.currentTarget])
    await show(h('p', { onClick }, h('i', { onClick })))
    at('i').click()
    at('i').click()
    const [i, p, again] = seen.map(([event]) => event)
    expect(seen.slice(0, 2).map(([, el]) => el)).toEqual([at('i'), at('p')])
    expect(p).toBe(i)
    expect(again).not.toBe(i)
  })

  it('says what was prevented and stopped, and does it', async () => {
    const answers = (e: SyntheticEvent) => [e.defaultPrevented, e.isDefaultPrevented(), e.isPropagationStopped()]
    const log: boolean[][] = []
    await show(
      h('p', { onClick: () => page.log.push('p') },
        h('i', {
          onClick: (e: SyntheticEvent) => {
            log.push(answers(e))
            e.preventDefault()
            e.stopPropagation()
            log.push(answers(e))
          },
        })),
    )
    const native = new Event('click', { bubbles: true, cancelable: true })
    at('i').dispatchEvent(native)
    expect(log).toEqual([[false, false, false], [true, true, true]])
    expect(native.defaultPrevented).toBe(true)
    expect(page.log).toEqual([])
  })

  it.each<[string, react.ReactNode, () => void, string]>([
    ['change', h('input', { onChange: log }), () => write(at('input'), 'b'), 'change'],
    ['change on a form', h('form', { onChange: log }, h('input')), () => write(at('input'), 'b'), 'change'],
    ['input', h('input', { onInput: log }), () => write(at('input'), 'b'), 'input'],
    ['focus', h('form', { onFocus: log }, h('input')), () => at('input').focus(), 'focus'],
    ['blur', h('form', { onBlur: log }, h('input')), () => fire(at('input'), 'focusout'), 'blur'],
    ['two clicks', h('i', { onDoubleClick: log }), () => fire(at('i'), 'dblclick'), 'dblclick'],
    ['two clicks, on the way down', h('p', { onDoubleClickCapture: log }, h('i')), () => fire(at('i'), 'dblclick'), 'dblclick'],
    ['on the way down', h('p', { onChangeCapture: log }, h('input')), () => write(at('input'), 'b'), 'change'],
  ])('has the type of React: %s', async (_what, view, use, type) => {
    await show(view)
    types = []
    use()
    expect(types).toEqual([type])
  })

  it('a controlled box gives them too', async () => {
    const seen: unknown[] = []
    const add = (e: SyntheticEvent) => void seen.push([e.type, e.nativeEvent.type, e.currentTarget])
    await show(h('input', { type: 'checkbox', checked: false, onChange: add, onClick: add }))
    await act(() => at('input').click())
    expect(seen).toEqual([['click', 'click', at('input')], ['change', 'input', at('input')]])
  })

  // The browser has changed the box already when the state says so too: a render between the click and `onChange`.
  it.each<[string, Record<string, unknown>]>([
    ['checkboxes', { type: 'checkbox' }],
    ['a radio group', { type: 'radio', name: 'letter' }],
  ])('%s go back to the last render, also when it found nothing to change', async (_what, props) => {
    let choose!: (id: string) => void
    const log: string[] = []
    const App = () => {
      const [chosen, set] = react.useState('a')
      choose = set

      return ['a', 'b'].map((id) =>
        h('input', { ...props, id, key: id, checked: chosen === id, onChange: () => void log.push(id) }),
      )
    }
    const boxes = () => ['#a', '#b'].map((id) => (at(id) as HTMLInputElement).checked)
    await show(h(App))
    for (const id of ['a', 'b']) (at(`#${id}`) as HTMLInputElement).checked = id === 'b'
    await act(() => choose('b'))
    expect(boxes()).toEqual([false, true])

    // Refused: the app does not change its state.
    await act(() => at('#a').click())
    expect(log).toEqual(['a'])
    expect(boxes()).toEqual([false, true])
  })

  it.each([
    [false, ['box', 'form']],
    [true, ['box']],
  ])('`onChange` of a box stops the event (%s) for the one of its form', async (stops, expected) => {
    const seen: string[] = []
    const onChange = (e: SyntheticEvent) => {
      seen.push('box')
      if (stops) e.stopPropagation()
    }
    await show(
      h('form', { onChange: () => void seen.push('form') }, h('input', { type: 'checkbox', checked: false, onChange })),
    )
    for (const _ of [1, 2]) await act(() => at('input').click())
    expect(seen).toEqual([...expected, ...expected])
  })

  // What a click of a person is: the microtasks run between its events. One from a script has none there.
  it.each([
    [false, ['box', 'form']],
    [true, ['box']],
  ])('the same with a click of a person (%s)', async (stops, expected) => {
    const seen: string[] = []
    const onChange = (e: SyntheticEvent) => {
      seen.push('box')
      if (stops) e.stopPropagation()
    }
    await show(
      h('form', { onChange: () => void seen.push('form') }, h('input', { type: 'checkbox', checked: false, onChange })),
    )
    for (const _ of [1, 2]) {
      ;(at('input') as HTMLInputElement).checked = true
      for (const type of ['click', 'input', 'change']) {
        fire(at('input'), type)
        await act(() => {})
      }
    }
    expect(seen).toEqual([...expected, ...expected])
  })

  it('`onInput` and `onChange` of one field get one each', async () => {
    const seen: string[] = []
    const add = (e: ChangeEvent<HTMLInputElement>) => void seen.push(`${e.type} ${e.target.value}`)
    await show(h('input', { onChange: add, onInput: add }))
    write(at('input'), 'b')
    expect(seen).toEqual(['input b', 'change b'])
  })
})

/** The expected values come from runs of React 19. */
describe('a field whose `onChange` does not take what was typed', () => {
  const { page } = stage({ ...react, h, root: createRoot })
  const show = (view: react.ReactNode) => act(() => createRoot(page.el).render(view))
  const field = <T extends Element = HTMLInputElement>() => page.el.querySelector<T>('input, textarea, select')!
  const settled = () => new Promise((resolve) => setTimeout(resolve, 5))

  /** Only digits. `up`: the handler sits on the form. */
  function Digits({ tag = 'input', up }: { tag?: 'input' | 'textarea'; up?: boolean }) {
    const [value, set] = react.useState('')
    const onChange = (e: ChangeEvent<HTMLInputElement>) => {
      if (/^\d*$/.test(e.target.value)) set(e.target.value)
    }

    return h('form', up ? { onChange } : null, h(tag, up ? { value } : { value, onChange }), h('b', null, value))
  }

  it.each<[string, react.ReactNode]>([
    ['an <input>', h(Digits)],
    ['a <textarea>', h(Digits, { tag: 'textarea' })],
    ['an <input> with the handler on its form', h(Digits, { up: true })],
  ])('%s shows the state again', async (_what, view) => {
    await show(view)
    const type = async (text: string) => {
      const el = field()
      const { set } = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!
      set!.call(el, text)
      fire(el, 'input')
      await settled()

      return `${el.value} ${page.el.querySelector('b')!.textContent}`
    }
    expect(await type('1')).toBe('1 1')
    expect(await type('1a')).toBe('1 1')
    expect(await type('12')).toBe('12 12')
  })

  it('a text that is taken is written once, so the text cursor stays', async () => {
    await show(h(Digits))
    const el = field()
    let text = '12'
    const write = vi.fn((value: string) => (text = value))
    Object.defineProperty(el, 'value', { get: () => text, set: write })
    fire(el, 'input')
    await settled()
    expect([page.el.querySelector('b')!.textContent, write.mock.calls]).toEqual(['12', []])
  })

  it('an <input> without a handler stays as it is', async () => {
    await show(h('input', { value: 'fixed', readOnly: true }))
    write(field(), 'fixed!')
    await settled()
    expect(field().value).toBe('fixed')
  })

  it('a value that comes later is put back too, and one that went is not', async () => {
    let set!: (value: string | undefined) => void
    const App = () => {
      const [value, setValue] = react.useState<string>()
      set = setValue

      return h('input', { value, onChange: () => {} })
    }
    await show(h(App))
    for (const [value, shown] of [
      [undefined, 'typed'],
      ['ann', 'ann'],
      [undefined, 'typed'],
      ['bob', 'bob'],
    ] as const) {
      await act(() => set(value))
      write(field(), 'typed')
      await settled()
      expect(field().value).toBe(shown)
    }
  })

  it('a <select> goes back to the state', async () => {
    const App = () => {
      const [value, set] = react.useState('a')
      const onChange = (e: ChangeEvent<HTMLSelectElement>) => {
        if (e.target.value !== 'b') set(e.target.value)
      }

      return h('select', { value, onChange }, ...['a', 'b', 'c'].map((name) => h('option', { key: name }, name)))
    }
    await show(h(App))
    for (const [choice, shown] of [
      ['b', 'a'],
      ['c', 'c'],
      ['b', 'c'],
    ] as const) {
      field<HTMLSelectElement>().value = choice
      fire(field(), 'input')
      await settled()
      expect(field<HTMLSelectElement>().value).toBe(shown)
    }
  })

  it('one with `defaultValue` is the user\'s', async () => {
    await show(h('input', { defaultValue: 'first', onChange: () => {} }))
    write(field(), 'typed')
    await settled()
    expect(field().value).toBe('typed')
  })
})

let types: string[] = []

function log(e: SyntheticEvent): void {
  types.push(e.type)
}
