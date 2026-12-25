/** Elements: React's names for attributes and events, and what code reads from an element. */
import { nativeCompat, type VNode, type VNodeChild } from '@pyreon/core'
import { _isVNode } from '@pyreon/core/internal'
import { renderToStream, renderToString } from '@pyreon/runtime-server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { CompatLayer } from './layer'
import { areSame, type Setter, stage } from './stage'

type Handler = (...args: unknown[]) => unknown
type ElementProps = Record<string, unknown> & { children?: VNodeChild }

/** Fires an event of the browser that bubbles. */
export function fire(el: Element | null, type: string): void {
  el!.dispatchEvent(new Event(type, { bubbles: true }))
}

/** A person writes `value` into the field: past a setter that React puts on it. */
export function write(el: Element | null, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
  fire(el, 'input')
}

/** The `asChild` pattern of component libraries: the child gets what the parent has. */
function slotOf(layer: CompatLayer) {
  return ({ children: child, ...slot }: ElementProps): VNode => {
    const own = (child as VNode).props as ElementProps
    const merged: ElementProps = { ...slot, ...own }
    for (const key in slot) {
      const [a, b] = [own[key], slot[key]]
      if (typeof a === 'function' && typeof b === 'function') {
        merged[key] = (...args: unknown[]) => [(a as Handler)(...args), (b as Handler)(...args)]
      }
    }
    merged.className = [slot.className, own.className].filter(Boolean).join(' ')

    return layer.cloneElement(child as VNode, merged)
  }
}

/** A renderer shows an object as text unless it has the mark of an element. */
function markCases(layer: CompatLayer): void {
  const { act, cloneElement, h, hydrate, root } = layer
  const { page, html } = stage(layer)
  const Own = (): VNode => h('b', null, 'x')
  const OfPyreon = nativeCompat((props: ElementProps): VNodeChild => props.children)

  describe('what the layer makes is an element, not a text', () => {
    it.each<[string, () => VNode]>([
      ['an element', () => h('b', null, 'x')],
      ['a component', () => h(Own)],
      ['a clone', () => cloneElement(h('b', null, 'y'), null, 'x')],
      ['a component of Pyreon', () => h(OfPyreon, null, h(Own))],
    ])('%s', async (_what, view) => {
      expect(_isVNode(view())).toBe(true)
      await act(() => root(page.el).render(view()))
      expect(html()).toBe('<b>x</b>')

      page.el.innerHTML = await renderToString(view())
      const element = page.el.querySelector('b')
      await act(() => void hydrate(page.el, view()))
      expect(html()).toBe('<b>x</b>')
      expect(page.el.querySelector('b')).toBe(element)
    })
  })
}

function attributeCases(layer: CompatLayer): void {
  const { act, h, hydrate, root } = layer
  const { page, html } = stage(layer)

  describe('the attributes of an element', () => {
    const list: [string, () => VNode, string][] = [
      ['class and for', () => h('label', { className: 'a', htmlFor: 'b' }), '<label class="a" for="b"></label>'],
      [
        'SVG names with dashes, and those without',
        () => h('svg', { viewBox: '0 0 1 1' }, h('path', { strokeWidth: 2, strokeLinecap: 'round' })),
        '<svg viewBox="0 0 1 1"><path stroke-width="2" stroke-linecap="round"></path></svg>',
      ],
      ['names with a namespace', () => h('svg', null, h('use', { xlinkHref: '#a' })), '<svg><use xlink:href="#a"></use></svg>'],
      [
        'true and false in data and aria attributes',
        () => h('p', { 'data-on': true, 'data-off': false, 'aria-busy': true, 'aria-hidden': false }),
        '<p data-on="true" data-off="false" aria-busy="true" aria-hidden="false"></p>',
      ],
      [
        'props that are only for the layer',
        () => h('p', { suppressHydrationWarning: true, suppressContentEditableWarning: true }, 'x'),
        '<p>x</p>',
      ],
    ]

    it.each(list)('%s', async (_what, view, expected) => {
      await act(() => root(page.el).render(view()))
      expect(html()).toBe(expected)
    })

    it.each(list)('%s, on a server', async (_what, view, expected) => {
      page.el.innerHTML = await renderToString(view())
      expect(html()).toBe(expected)
      expect(await new Response(renderToStream(view())).text()).toBe(await renderToString(view()))
      const nodes = [...page.el.querySelectorAll('*')]
      await act(() => void hydrate(page.el, view()))
      expect(html()).toBe(expected)
      expect(areSame(page.el.querySelectorAll('*'), nodes)).toBe(true)
    })
  })

  it('autoFocus takes the focus, also in something that opens later', async () => {
    const tree = root(page.el)
    await act(() => tree.render(h('form', null, null)))
    await act(() => tree.render(h('form', null, h('p', null, h('input', { autoFocus: true })))))
    expect(document.activeElement).toBe(page.el.querySelector('input'))
  })

  describe('defaultValue of a select', () => {
    const view = (title: string, defaultValue = 'b'): VNode =>
      h('select', { defaultValue, title }, ...['a', 'b', 'c'].map((value) => h('option', { key: value, value }, value)))
    const select = () => page.el.querySelector('select')!

    it('is the first choice, and a render leaves the choice alone', async () => {
      const tree = root(page.el)
      await act(() => tree.render(view('one')))
      expect(select().value).toBe('b')
      expect(select().getAttributeNames()).toEqual(['title'])
      select().value = 'c'
      await act(() => tree.render(view('two', 'a')))
      expect([select().title, select().value]).toEqual(['two', 'c'])
      expect(select().getAttributeNames()).toEqual(['title'])
    })

    it('is chosen in the page of a server', async () => {
      page.el.innerHTML = await renderToString(view('one'))
      expect(select().value).toBe('b')
      expect(select().getAttributeNames()).toEqual(['title'])
    })
  })
}

function emptyBooleanCases(layer: CompatLayer): void {
  const { act, h, hydrate, root } = layer
  const { page, html } = stage(layer)

  describe('an empty value on a boolean attribute is false: `disabled={error}` without an error', () => {
    const names: [tag: string, name: string][] = [
      ['button', 'disabled'],
      ['button', 'formNoValidate'],
      ['details', 'open'],
      ['div', 'hidden'],
      ['div', 'inert'],
      ['form', 'noValidate'],
      ['iframe', 'allowFullScreen'],
      ['input', 'checked'],
      ['input', 'defaultChecked'],
      ['input', 'readOnly'],
      ['input', 'required'],
      ['ol', 'reversed'],
      ['option', 'selected'],
      ['script', 'async'],
      ['script', 'defer'],
      ['select', 'multiple'],
      ['video', 'autoPlay'],
      ['video', 'controls'],
      ['video', 'loop'],
      ['video', 'muted'],
      ['video', 'playsInline'],
    ]
    /** What the browser makes of it, where the test DOM has the property. */
    const isOn = (name: string): unknown => (page.el.firstElementChild as unknown as Record<string, unknown>)[name] ?? false

    const cases = ['', 0, Number.NaN].flatMap((blank) => names.map(([tag, name]) => ({ tag, name, blank })))

    it.each(cases)('<$tag $name> with "$blank"', async ({ tag, name, blank }) => {
      const view = (value: unknown): VNode => h(tag, { [name]: value, ...(tag === 'input' && { type: 'checkbox' }) })
      const tree = root(page.el)
      await act(() => tree.render(view(false)))
      const off = html()
      await act(() => tree.render(view(blank)))
      expect([html(), isOn(name)]).toEqual([off, false])
      await act(() => tree.unmount())

      const again = root(page.el)
      await act(() => again.render(view(blank)))
      expect([html(), isOn(name)]).toEqual([off, false])
      await act(() => again.unmount())

      const sent = await renderToString(view(blank))
      expect(sent).toBe(await renderToString(view(false)))
      page.el.innerHTML = sent
      await act(() => void hydrate(page.el, view(blank)))
      expect(isOn(name)).toBe(false)
    })

    it.each([undefined, null])('a box with checked={%s} stays as the user left it', async (none) => {
      const view = (title: string): VNode => h('input', { type: 'checkbox', checked: none, title })
      const tree = root(page.el)
      await act(() => tree.render(view('a')))
      const box = page.el.firstElementChild as HTMLInputElement
      await act(() => box.click())
      await act(() => tree.render(view('b')))
      expect([box.title, box.checked]).toEqual(['b', true])
    })

    it.each([
      ['a', 'download'],
      ['div', 'data-open'],
      ['input', 'readonly'],
      ['p', 'title'],
      ['x-box', 'open'],
    ])('stays on <%s %s>', async (tag, name) => {
      const view = (): VNode => h(tag, { [name]: '' })
      await act(() => root(page.el).render(view()))
      expect(page.el.firstElementChild!.getAttribute(name)).toBe('')
      page.el.innerHTML = await renderToString(view())
      expect(page.el.firstElementChild!.getAttribute(name)).toBe('')
    })
  })
}

function customElementCases(layer: CompatLayer): void {
  /** Two of its properties have the name of a style. */
  class Chart extends HTMLElement {
    fontSize = 0
    zIndex = 0
    barCount = 0
  }

  const { act, h, hydrate, root } = layer
  const { page } = stage(layer)
  const view = (size: number): VNode => h('x-chart', { fontSize: size, zIndex: 3, barCount: 4 })
  const chart = () => page.el.querySelector<Chart>('x-chart')!
  const values = () => [chart().fontSize, chart().zIndex, chart().barCount]

  describe('a custom element', () => {
    beforeAll(() => customElements.define('x-chart', Chart))

    it('gets its properties under the names it gave them', async () => {
      const tree = root(page.el)
      await act(() => tree.render(view(12)))
      expect(values()).toEqual([12, 3, 4])
      expect(chart().getAttributeNames()).toEqual([])
      await act(() => tree.render(view(14)))
      expect(values()).toEqual([14, 3, 4])
    })

    it('gets them in the page of a server too', async () => {
      page.el.innerHTML = await renderToString(view(12))
      const el = chart()
      await act(() => void hydrate(page.el, view(12)))
      expect(chart()).toBe(el)
      expect(values()).toEqual([12, 3, 4])
    })
  })
}

function listCases(layer: CompatLayer): void {
  const { act, h, hydrate, root } = layer
  const { page } = stage(layer)

  describe('a list as the value of a <select multiple>', () => {
    const view = (props: ElementProps): VNode =>
      h('select', { multiple: true, ...props }, ...[1, 2, 3].map((value) => h('option', { key: value, value }, `no ${value}`)))
    const chosen = () => [...page.el.querySelectorAll('option')].filter((o) => o.selected).map((o) => o.value)

    it.each(['value', 'defaultValue'])('%s chooses every option in it, also on a server', async (key) => {
      const props = { [key]: [1, '3'] }
      await act(() => root(page.el).render(view(props)))
      expect(chosen()).toEqual(['1', '3'])

      page.el.innerHTML = await renderToString(view(props))
      expect(chosen()).toEqual(['1', '3'])
      expect(await new Response(renderToStream(view(props))).text()).toBe(await renderToString(view(props)))
      const nodes = [...page.el.querySelectorAll('*')]
      await act(() => void hydrate(page.el, view(props)))
      expect(chosen()).toEqual(['1', '3'])
      expect(areSame(page.el.querySelectorAll('*'), nodes)).toBe(true)
    })

    it('is a text for a field that takes one value, written once', async () => {
      const tree = root(page.el)
      const one = (props: ElementProps = {}) => h('input', { type: 'email', multiple: true, value: ['a', 'b'], ...props })
      await act(() => tree.render(one()))
      const el = page.el.querySelector('input')!
      expect(el.value).toBe('a,b')
      const written = vi.fn()
      Object.defineProperty(el, 'value', { get: () => 'a,b', set: written })
      await act(() => tree.render(one({ title: 'again' })))
      expect([el.title, written.mock.calls]).toEqual(['again', []])
    })

    it('is shown again by the next render, also when the first choice is still the same', async () => {
      const tree = root(page.el)
      for (const title of ['one', 'two']) {
        await act(() => tree.render(view({ value: [1], title })))
        expect(chosen()).toEqual(['1'])
        page.el.querySelectorAll('option')[2]!.selected = true
        expect(chosen()).toEqual(['1', '3'])
      }
    })

    it('follows the renders', async () => {
      const tree = root(page.el)
      for (const value of [[1], [1, 2], [], [3]]) {
        await act(() => tree.render(view({ value })))
        expect(chosen()).toEqual(value.map(String))
      }
    })
  })
}

function fieldCases(layer: CompatLayer): void {
  const { act, h, root } = layer
  const { page } = stage(layer)
  const field = () => page.el.querySelector<HTMLInputElement>('input, textarea')!

  describe('a field with a value', () => {
    it('keeps `1.0` in a number field whose value is 1', async () => {
      const tree = root(page.el)
      const view = (value: number) => h('input', { type: 'number', value })
      await act(() => tree.render(view(0)))
      for (const [typed, value, shown] of [
        ['1.0', 1, '1.0'],
        ['1.05', 1.05, '1.05'],
        ['1.05', 2, '2'],
        ['', 0, '0'],
      ] as const) {
        field().value = typed
        await act(() => tree.render(view(value)))
        expect(field().value).toBe(shown)
      }
    })

    it.each([
      ['5', '5.00'],
      ['0', ''],
    ])('a number field with %o in it takes the text %o', async (typed, value) => {
      const tree = root(page.el)
      const view = (text: string) => h('input', { type: 'number', value: text })
      await act(() => tree.render(view('')))
      field().value = typed
      await act(() => tree.render(view(value)))
      expect(field().value).toBe(value)
    })

    it.each<[string, unknown, string]>([
      ['a number', 5, '5.0'],
      ['the same text', '5', '5'],
    ])('a number field that shows %s is not written again', async (_what, value, typed) => {
      const tree = root(page.el)
      const view = (title: string) => h('input', { type: 'number', value, title })
      await act(() => tree.render(view('one')))
      const written = vi.fn()
      Object.defineProperty(field(), 'value', { get: () => typed, set: written })
      await act(() => tree.render(view('two')))
      expect([field().title, written.mock.calls]).toEqual(['two', []])
    })

    it.each(['input', 'textarea'])('an <%s> shows the last render after a reset of its form', async (tag) => {
      const tree = root(page.el)
      for (const value of ['one', 'two']) await act(() => tree.render(h('form', null, h(tag, { value }))))
      page.el.querySelector('form')!.reset()
      expect(field().value).toBe('two')
    })
  })
}

function readingCases(layer: CompatLayer): void {
  const { act, cloneElement, h, root } = layer
  const { page, html } = stage(layer)
  const Slot = slotOf(layer)

  describe('an element has its props as written', () => {
    it('with their names and children', () => {
      const onChange = () => {}
      expect(h('input', { className: 'a', htmlFor: 'b', onChange }).props).toMatchObject({ className: 'a', htmlFor: 'b', onChange })
      expect((h('p', null, 'text').props as ElementProps).children).toBe('text')
      expect((cloneElement(h('p', { className: 'a' }, 'text'), { id: 'b' }) as VNode).props).toMatchObject({
        className: 'a',
        id: 'b',
        children: 'text',
      })
    })

    it('so a parent can merge the class names', async () => {
      await act(() => root(page.el).render(h(Slot, { className: 'slot' }, h('b', { className: 'own' }, 'x'))))
      expect(html()).toBe('<b class="slot own">x</b>')
    })

    it.each<[string, string, () => VNode, () => void]>([
      ['onClick', 'button', () => h('button', { onClick: () => page.log.push('own') }), () => page.el.querySelector('button')!.click()],
      [
        'onChange',
        'input',
        () => h('input', { onChange: () => page.log.push('own') }),
        () => write(page.el.querySelector('input'), 'b'),
      ],
    ])('and both %s handlers run', async (key, _tag, child, use) => {
      await act(() => root(page.el).render(h(Slot, { [key]: () => page.log.push('slot') }, child())))
      await act(use)
      expect(page.log).toEqual(['own', 'slot'])
    })
  })
}

function errorCases(layer: CompatLayer): void {
  const { act, h, root } = layer
  const { page } = stage(layer)
  const at = (selector: string) => page.el.querySelector<HTMLElement>(selector)
  const logs = (...what: string[]) => () => void page.log.push(...what)

  describe('an error in a handler of an element', () => {
    it.each([true, false])('is reported (%s: with `reportError`), and the handlers further up run', async (has) => {
      const reported = vi.fn()
      vi.stubGlobal('reportError', has ? reported : undefined)
      const log = vi.spyOn(console, 'error').mockImplementation(has ? () => {} : reported)
      const error = new Error('in a handler')
      const onClick = () => {
        throw error
      }
      await act(() => root(page.el).render(h('p', { onClick: logs('p') }, h('i', { onClick }))))
      at('i')!.click()
      vi.unstubAllGlobals()
      log.mockRestore()
      expect(page.log).toEqual(['p'])
      expect(reported.mock.calls).toEqual([[error]])
    })

    it('of `onInput` does not keep `onChange` of the field from running', async () => {
      const reported = vi.fn()
      vi.stubGlobal('reportError', reported)
      const error = new Error('in onInput')
      const onInput = () => {
        throw error
      }
      await act(() => root(page.el).render(h('input', { onInput, onChange: logs('change') })))
      fire(at('input'), 'input')
      vi.unstubAllGlobals()
      expect([page.log, reported.mock.calls]).toEqual([['change'], [[error]]])
    })
  })
}

function eventCases(layer: CompatLayer): void {
  const { act, h, root, useState } = layer
  const { page, div } = stage(layer)
  const at = (selector: string) => page.el.querySelector<HTMLElement>(selector)
  const logs = (...what: string[]) => () => void page.log.push(...what)

  describe('events under their name in React', () => {
    it.each<[string, () => VNode, () => void, string[]]>([
      ['onDoubleClick', () => h('i', { onDoubleClick: logs('twice') }), () => fire(at('i'), 'dblclick'), ['twice']],
      [
        'onFocus and onBlur of what is inside',
        () => h('form', { onFocus: logs('focus'), onBlur: logs('blur') }, h('input')),
        () => {
          at('input')!.focus()
          at('input')!.blur()
        },
        ['focus', 'blur'],
      ],
      [
        'onChange of what is inside, with every letter',
        () => h('form', { onChange: logs('change') }, h('input')),
        () => write(at('input'), 'b'),
        ['change'],
      ],
      [
        'onChange and onInput of one field',
        () => h('input', { onChange: logs('change'), onInput: logs('input') }),
        () => write(at('input'), 'b'),
        ['input', 'change'],
      ],
      [
        'the same in the other order',
        () => h('input', { onInput: logs('input'), onChange: logs('change') }),
        () => write(at('input'), 'b'),
        ['input', 'change'],
      ],
      [
        'onChange beside an onInput that is undefined',
        () => h('input', { onChange: logs('change'), onInput: undefined }),
        () => write(at('input'), 'b'),
        ['change'],
      ],
      [
        'a capture handler before the others',
        () =>
          h(
            'section',
            { onClick: logs('section'), onClickCapture: logs('section first') },
            h('i', { onClickCapture: logs('i first'), onClick: logs('i') }),
          ),
        () => at('i')!.click(),
        ['section first', 'i first', 'i', 'section'],
      ],
      [
        'a capture handler of an event with another name',
        () => h('form', { onFocusCapture: logs('first'), onFocus: logs('then') }, h('input')),
        () => at('input')!.focus(),
        ['first', 'then'],
      ],
      [
        'onLostPointerCapture, which is no capture handler',
        () => h('i', { onLostPointerCapture: logs('lost') }),
        () => fire(at('i'), 'lostpointercapture'),
        ['lost'],
      ],
      [
        'the change a custom element reports',
        () => h('x-field', { onChange: logs('change') }),
        () => fire(at('x-field'), 'change'),
        ['change'],
      ],
    ])('%s', async (_what, view, use, expected) => {
      await act(() => root(page.el).render(view()))
      await act(use)
      expect(page.log).toEqual(expected)
    })

    it('the handler of the last render runs, also one that came later, and none after it went', async () => {
      let set!: Setter<number>
      const App = () => {
        const [n, setN] = useState(0)
        set = setN
        const on = n > 0 && n < 3 ? { onClickCapture: logs(`first ${n}`), onClick: logs(`then ${n}`) } : {}

        return div(h('b', on))
      }
      await act(() => root(page.el).render(h(App)))
      for (const n of [1, 2, 3]) {
        await act(() => set(n))
        await act(() => at('b')!.click())
      }
      expect(page.log).toEqual(['first 1', 'then 1', 'first 2', 'then 2'])
    })
  })
}

export function elementCases(layer: CompatLayer): void {
  markCases(layer)
  attributeCases(layer)
  emptyBooleanCases(layer)
  customElementCases(layer)
  listCases(layer)
  fieldCases(layer)
  readingCases(layer)
  eventCases(layer)
  errorCases(layer)
}
