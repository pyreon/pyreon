/**
 * `render(content, props)` for content that is an element already (#5452): the rule of `withProps`, for a VNode, for
 * a compiled item (`_tpl`) and for compiled HTML (`_ssr`). `withAttributes` has the same rule for a ref and attributes,
 * so those tests run for both. What apps write is tested in `@pyreon/elements` (`props-for-an-element.test.ts`),
 * through the compiler.
 */
import { _rp, ErrorBoundary, Fragment, h, onMount } from '@pyreon/core'
import type { Props, VNode, VNodeChild } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { _tpl, hydrateRoot, mount } from '@pyreon/runtime-dom'
import { _ssr, renderToString } from '@pyreon/runtime-server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from '../index'
import { renderChild, renderPlain, withAttributes, withProps } from '../internal'

type Given = Record<string, unknown>

const stops: (() => void)[] = []

afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  document.body.innerHTML = ''
})

const show = (content: VNodeChild): HTMLElement => {
  const root = document.body.appendChild(document.createElement('div'))
  stops.push(mount(content, root))

  return root
}

const hNode = (props: Given = {}, ...children: VNodeChild[]) => h('b', props as Props, ...children)

/** What the compiler writes for `<b …>x</b>` as a value: the HTML, a function that binds what is live, and `1`. */
const item = (attributes = '', bind: (el: HTMLElement) => (() => void) | null = () => null) =>
  _tpl(`<b${attributes}>x</b>`, bind as never, 1) as unknown as VNodeChild

const first = (content: unknown, props: Given) => show(render(content as VNodeChild, props)).querySelector('b')!
const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

describe.each([
  ['withProps', withProps],
  ['withAttributes', withAttributes],
])('attributes and refs, %s', (_name, add) => {
  const el = (content: unknown, props: Given) => show(add(content, props)).querySelector('b')!

  it('adds what is missing, and leaves what is there', () => {
    const props = { title: 'added', id: 'added', 'aria-expanded': 'false', role: undefined }
    for (const one of [el(hNode({ id: 'own' }), props), el(item(' id="own"'), props)]) {
      expect(one.title).toBe('added')
      expect(one.id).toBe('own')
      expect(one.getAttribute('aria-expanded')).toBe('false')
      expect(one.hasAttribute('role')).toBe(false)
    }
  })

  it('a prop that is undefined counts as not set', () => {
    expect((add(hNode({ title: undefined }), { title: 'added' }) as VNode).props.title).toBe('added')
    expect((add(hNode({ title: 'own' }), { title: undefined }) as VNode).props.title).toBe('own')
  })

  it.each(['VNode', 'item'])('a live one stays live, comes and goes, %s', (form) => {
    const open = signal<string | boolean | undefined>('no')
    const props = { 'data-open': _rp(() => open()), 'aria-pressed': _rp(() => open()) }
    const one = el(form === 'item' ? item() : hNode(), props)
    expect(one.dataset.open).toBe('no')
    open.set('yes')
    expect(one.dataset.open).toBe('yes')
    open.set(false)
    expect(one.getAttribute('aria-pressed')).toBe('false')
    open.set(undefined)
    expect([one.hasAttribute('data-open'), one.hasAttribute('aria-pressed')]).toEqual([false, false])
  })

  it('no live value is read before the element is made', () => {
    let reads = 0
    const read = () => {
      reads++

      return 'a'
    }
    const added = Object.defineProperty({ id: _rp(read) } as Given, 'title', { get: read, enumerable: true })
    add(hNode({ class: _rp(read) }), added)
    add(item(), added)
    expect(reads).toBe(0)
  })

  it('a getter of the content stays live beside a live one of the parent', () => {
    const own = signal('one')
    const props = Object.defineProperty({}, 'title', { get: () => own(), enumerable: true, configurable: true })
    const Box = (given: Props) => h('b', { title: () => given.title, id: () => given.id } as Props)
    const one = el(h(Box, props), { id: _rp(() => `${own()}!`) })
    own.set('two')
    expect([one.title, one.id]).toEqual(['two', 'two!'])
  })

  it('leaves the content as it was, for a second use', () => {
    const own = hNode({ title: 'own' }, 'x')
    add(own, { title: 'added', id: 'a' })
    expect(own.props).toEqual({ title: 'own' })
    expect(own.children).toEqual(['x'])
  })

  it('a key of the parent is not for the content, and the content keeps its own', () => {
    const plain = add(hNode(), { key: 1, id: 'a' }) as VNode
    expect('key' in plain.props).toBe(false)
    expect((add(h('b', { key: 'own' }), { key: 1, id: 'a' }) as VNode).key).toBe('own')
  })

  it('both refs get the element and let go of it, whatever their form', () => {
    for (const make of [(ref: unknown) => hNode({ ref }), (ref: unknown) => withProps(item(), { ref })]) {
      for (const form of ['function', 'object'] as const) {
        const seen: unknown[] = []
        const own = { current: null as unknown }
        const root = document.body.appendChild(document.createElement('div'))
        const added = form === 'object' ? { current: null as unknown } : (one: unknown) => seen.push(one)
        const stop = mount(add(make(own), { ref: added }), root)
        const one = root.querySelector('b')
        expect(own.current).toBe(one)
        expect(typeof added === 'function' ? seen : [added.current]).toEqual([one])
        stop()
        expect(own.current).toBeNull()
        expect(typeof added === 'function' ? seen.at(-1) : added.current).toBeNull()
      }
    }
  })

  it('a ref that one of them does not have', () => {
    const makes = [
      (ref: unknown) => el(item(), { ref }),
      (ref: unknown) => el(hNode({ ref: undefined }), { ref }),
      (ref: unknown) => el(hNode({ ref }), { ref: null }),
      (ref: unknown) => el(hNode({ ref }), { id: 'a' }),
    ]
    for (const make of makes) {
      const ref = { current: null as unknown }
      const one = make(ref)
      expect(ref.current).toBe(one)
    }
    expect(el(item(), { ref: null, id: 'a' }).id).toBe('a')
  })

  it('an element that left the page is not followed any more', () => {
    const added = signal('one')
    const root = document.body.appendChild(document.createElement('div'))
    const stop = mount(add(item(), { title: _rp(() => added()) }), root)
    const one = root.querySelector('b')!
    stop()
    added.set('two')
    expect(one.title).toBe('one')
  })

  it('one item in two places: each element gets the attributes of its place', () => {
    const shared = item()
    const root = show(h(Fragment, null, add(shared, { title: 'near' }), add(shared, { title: 'far' }), shared))
    expect([...root.querySelectorAll('b')].map((one) => one.title)).toEqual(['near', 'far', ''])
  })

  it('returns what has no one element as it is', () => {
    for (const content of [h(Fragment, null, hNode()), [hNode()], 'text', 1, { data: 1 }]) {
      expect(add(content, { title: 'added' })).toBe(content)
    }
  })

  it('after hydration what the server wrote for the parent changes, and what the element sets itself stays', async () => {
    const open = signal(false)
    const added = { 'aria-expanded': _rp(() => open()), 'data-open': _rp(() => `${open()}`), title: _rp(() => `${open()}`) }
    const root = document.body.appendChild(document.createElement('div'))
    root.innerHTML = await renderToString(add(_ssr(['<b title="own">x</b>'] as never), added) as never)
    const one = root.querySelector('b')!
    stops.push(hydrateRoot(root, add(item(' title="own"'), added)))
    const look = () => [one.getAttribute('aria-expanded'), one.dataset.open, one.title]
    expect(look()).toEqual(['false', 'false', 'own'])
    open.set(true)
    expect(look()).toEqual(['true', 'true', 'own'])
    expect(root.querySelector('b')).toBe(one)
  })
})

describe('children of the parent', () => {
  it('do not replace the ones of the content', () => {
    expect(first(hNode({}, 'own'), { children: 'added' }).textContent).toBe('own')
    const Box = (props: Props) => h('b', null, props.children as VNodeChild)
    expect(first(h(Box, null, 'own'), { children: 'added' }).textContent).toBe('own')
    expect(first(h(Box, null), { children: 'added' }).textContent).toBe('added')
  })
})

describe('class', () => {
  it.each([
    [{ class: 'own' }, { class: 'added' }, 'own added'],
    [{ className: 'own' }, { class: ['added', { on: true, off: false }] }, 'own added on'],
    [{ class: () => 'own' }, { className: () => 'added' }, 'own added'],
    [{}, { className: 'added' }, 'added'],
    [{ class: 'own' }, { class: undefined }, 'own'],
  ])('%o and %o', (own, added, wanted) => {
    expect(first(hNode(own), added).className).toBe(wanted)
  })

  it('on an item: joined, changes and goes', async () => {
    const added = signal<unknown>('one two')
    const el = first(item(' class="own"'), { class: () => added() })
    expect(el.className).toBe('own one two')
    added.set(['two', 'three'])
    expect([...el.classList]).toEqual(['own', 'two', 'three'])
    added.set(null)
    expect(el.className).toBe('own')
  })

  it('an element that left the page is not followed any more', () => {
    const added = signal('added')
    const root = document.body.appendChild(document.createElement('div'))
    const stop = mount(render(item(), { class: () => added() }), root)
    const el = root.querySelector('b')!
    stop()
    added.set('other')
    expect(el.className).toBe('added')
  })
})

describe('style', () => {
  const styles: [own: unknown, added: unknown][] = [
    [{ color: 'blue', opacity: 0.5 }, { color: 'red', marginTop: 4 }],
    ['color: blue; opacity: 0.5', { color: 'red', marginTop: 4 }],
    [{ color: 'blue', opacity: 0.5 }, 'color: red; margin-top: 4px'],
    ['color: blue; opacity: 0.5;', 'color: red; margin-top: 4px;'],
    [() => ({ color: 'blue', opacity: 0.5 }), () => 'color: red; margin-top: 4px'],
  ]
  it.each(styles)('%o above %o', (own, added) => {
    const { style } = first(hNode({ style: own }), { style: added })
    expect([style.color, style.opacity, style.marginTop]).toEqual(['blue', '0.5', '4px'])
  })

  it('leaves out what an object has no value for, and keeps a custom property', () => {
    const { style } = first(hNode({ style: 'color: blue' }), { style: { '--gap': '1px', width: null, height: '', top: false } })
    expect(style.cssText.replace(/\s/g, '')).toBe('--gap:1px;color:blue;')
    expect(first(hNode({ style: 'color: blue' }), { style: undefined }).style.cssText).toContain('blue')
  })

  it('on an item: the own declaration wins, the added one changes and goes', () => {
    const added = signal<unknown>({ color: 'red', width: '1px' })
    const { style } = first(item(' style="color: blue"'), { style: () => added() })
    expect([style.color, style.width]).toEqual(['blue', '1px'])
    added.set('width: 2px !important; height: 3px')
    expect([style.width, style.getPropertyPriority('width'), style.height]).toEqual(['2px', 'important', '3px'])
    added.set(null)
    expect([style.color, style.width, style.height]).toEqual(['blue', '', ''])
  })
})

describe('style of an item, the edges', () => {
  it.each(['VNode', 'item'])('what both have is the own one, and it stays when the added one changes, %s', (form) => {
    const added = signal<Given>({ class: 'on', style: { color: 'red' } })
    const content = form === 'item' ? item(' class="on" style="color: red; width: 1px"') : hNode({ class: 'on', style: 'color: red; width: 1px' })
    const el = first(content, { class: () => added().class, style: () => added().style })
    added.set({ class: 'off', style: { color: 'green' } })
    expect([[...el.classList], el.style.color]).toEqual([['on', 'off'], 'red'])
    added.set({})
    expect([[...el.classList], el.style.color]).toEqual([['on'], 'red'])
  })

  it('a value with a var()', () => {
    const { style } = first(item(' style="color: blue"'), { style: 'width: var(--w); --own: 1px' })
    expect([style.color, style.width, style.getPropertyValue('--own')]).toEqual(['blue', 'var(--w)', '1px'])
  })

  it('children and a key of the parent do not reach the element', () => {
    const el = first(item(' class="own"'), { key: 1, children: 'added', class: 'added' })
    expect(el.outerHTML).toBe('<b class="own added">x</b>')
  })
})

describe('handlers', () => {
  it('both handlers run, the own one first, and its result counts', () => {
    const calls: string[] = []
    const both = (own: unknown, added: unknown) =>
      (render(hNode({ onClick: own }), { onClick: added }) as VNode).props.onClick as (event: string) => unknown
    const say = (name: string, result?: unknown) => (event: string) => {
      calls.push(`${name} ${event}`)

      return result
    }
    expect(both(say('own', 1), say('added', 2))('a')).toBe(1)
    expect(both(say('own'), say('added', 2))('b')).toBe(2)
    expect(both(undefined, say('added', 3))('c')).toBe(3)
    expect(calls).toEqual(['own a', 'added a', 'own b', 'added b', 'added c'])
  })

  it('on an item, with the handler that the template delegates and with one that it listens to', () => {
    const calls: string[] = []
    const say = (name: string) => () => void calls.push(name)
    const bind = (el: HTMLElement) => {
      ;(el as unknown as Given).__ev_click = say('own click')
      ;(el as unknown as Given).__ev_dblclick = say('own dblclick')
      el.addEventListener('mouseenter', say('own enter'))

      return null
    }
    const el = first(item('', bind), { onClick: say('click'), onDoubleClick: say('dblclick'), onMouseEnter: say('enter'), onFocus: undefined })
    for (const type of ['click', 'dblclick', 'mouseenter']) el.dispatchEvent(new MouseEvent(type, { bubbles: type !== 'mouseenter' }))
    expect(calls).toEqual(['own click', 'click', 'own dblclick', 'dblclick', 'own enter', 'enter'])
  })
})

describe('content', () => {
  it('an item that got props gets more', () => {
    const calls: string[] = []
    const once = render(item(' class="own"'), { class: 'near', title: 'near', onClick: () => calls.push('near') })
    const el = first(once, { class: 'far', title: 'far', id: 'far', onClick: () => calls.push('far') })
    expect([...el.classList].sort()).toEqual(['far', 'near', 'own'])
    expect([el.title, el.id]).toEqual(['near', 'far'])
    el.click()
    expect(calls).toEqual(['near', 'far'])
  })

  it('one item in two places: each element gets the props of its place, also when it is shown again', () => {
    const shared = item(' class="own"')
    const near = render(shared, { class: 'near', title: 'near' })
    const open = signal(true)
    const root = show(h(Fragment, null, near, render(shared, { class: 'far' }), () => (open() ? near : null), shared))
    const all = () => [...root.querySelectorAll('b')].map((el) => `${el.className} ${el.title}`.trim())
    expect(all()).toEqual(['own near near', 'own far', 'own near near', 'own'])
    open.set(false)
    open.set(true)
    expect(all()).toEqual(['own near near', 'own far', 'own near near', 'own'])
  })

  it('returns what has no one element as it is', () => {
    const props = { class: 'added' }
    for (const content of [h(Fragment, null, hNode()), [hNode()], 'text', 1, { data: 1 }]) {
      expect(render(content as VNodeChild, props)).toBe(content)
    }
  })

  it('on the server it is in the first tag of the HTML', async () => {
    const html = _ssr(['<b class="own" title="own" style="color: blue;"><i>x</i></b>'] as never) as unknown as VNodeChild
    const added = { class: 'added', title: 'added', id: 'a', style: { color: 'red', width: '1px' }, onClick: () => {}, ref: () => {} }
    expect(await renderToString(render(html, added) as never)).toBe(
      '<b class="own added" title="own" style="color: red; width: 1px; color: blue;" id="a"><i>x</i></b>',
    )
  })
})

describe('an element that the server has dressed', () => {
  /** The page of the server, taken over by the item of the browser. */
  const hydrated = async (tag: string, added: Given) => {
    const root = document.body.appendChild(document.createElement('div'))
    root.innerHTML = await renderToString(render(_ssr([`<b${tag}>x</b>`] as never) as unknown as VNodeChild, added) as never)
    const el = root.firstElementChild as HTMLElement
    stops.push(hydrateRoot(root, render(item(tag), added)))
    expect(root.firstElementChild).toBe(el)

    return el
  }

  it('what the server wrote for the parent changes and goes', async () => {
    const on = signal(true)
    const el = await hydrated(' class="own" style="height: 2px; width: 3px"', {
      class: () => (on() ? 'hot' : null),
      style: () => (on() ? { color: 'red', width: '1px' } : null),
      title: _rp(() => (on() ? 'yes' : undefined)),
      hidden: _rp(() => on()),
      'aria-pressed': _rp(() => on()),
    })
    const look = () => [el.className, el.style.color, el.style.height, el.style.width, el.getAttribute('title'), el.hidden, el.getAttribute('aria-pressed')]
    expect(look()).toEqual(['own hot', 'red', '2px', '3px', 'yes', true, 'true'])
    on.set(false)
    expect(look()).toEqual(['own', '', '2px', '3px', null, false, 'false'])
  })

  it('what the element sets itself stays', async () => {
    const title = signal('a')
    const el = await hydrated(' title="own" class="own"', { title: _rp(() => title()), class: 'added' })
    title.set('b')
    expect([el.title, el.className]).toEqual(['own', 'own added'])
  })
})

describe('renderChild', () => {
  const given = { attach: withProps, component: { class: 'component' }, element: { class: 'element' } }
  const each = { ...given, each: true }
  const Named = Object.assign((props: Props) => h('i', { class: props.class } as Props), { displayName: 'Named' })
  /** Without the comments that mark the place of a function. */
  const html = (content: unknown, to: Parameters<typeof renderChild>[1] = each) =>
    show(renderChild(content, to)).innerHTML.replace(/<!--.*?-->/g, '')

  it('an element, a component and a function get their own set', () => {
    expect(html(hNode())).toBe('<b class="element"></b>')
    expect(html(item())).toContain('<b class="element">x</b>')
    expect(html(h(Named, null))).toBe('<i class="component"></i>')
    expect(html(Named)).toBe('<i class="component"></i>')
    expect(html((props: Props) => h('u', props))).toBe('<u class="component"></u>')
    expect(html('text')).toBe('text')
    expect(renderChild(null, each)).toBeNull()
  })

  it('a function without parameters: what it returns gets them, and a function in there stays live', async () => {
    const yes = signal(true)
    expect(html(() => hNode())).toBe('<b class="element"></b>')
    expect(html(() => Named)).toBe('<i class="component"></i>')
    const root = show(renderChild(() => () => (yes() ? hNode() : h(Named, null)), each))
    expect(root.innerHTML).toContain('<b class="element"></b>')
    yes.set(false)
    await settled()
    expect(root.innerHTML).toContain('<i class="component"></i>')
  })

  it('a function without parameters follows its own signals, and its hooks run when it is a component', async () => {
    const yes = signal(true)
    const calls: string[] = []
    const root = document.body.appendChild(document.createElement('div'))
    const content = () => {
      onMount(() => {
        calls.push('here')
      })

      return yes() ? hNode() : null
    }
    const stop = mount(renderChild(content, each), root)
    expect(root.querySelector('b')!.className).toBe('element')
    expect(calls).toEqual(['here'])
    yes.set(false)
    await settled()
    expect(root.querySelector('b')).toBeNull()
    stop()
  })

  it.each([0, 1])('a function that throws in run %s: the boundary shows it, and what it had set up is over', async (failing) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const [clock, turn] = [signal(0), signal(0)]
    const log: number[] = []
    const content = () => {
      effect(() => {
        log.push(clock())
      })
      if (turn() === failing) throw new Error('broken')

      return hNode()
    }
    const root = show(h(ErrorBoundary, { fallback: (reason: unknown) => h('u', null, String(reason)) }, renderChild(content, each)))
    turn.set(failing)
    await settled()
    expect(root.textContent).toBe('Error: broken')
    log.length = 0
    clock.set(1)
    expect(log).toEqual([])
    error.mockRestore()
  })

  it('a function without parameters that writes a signal it has read gives the element for the new value', async () => {
    const step = signal(0)
    const root = show(
      renderChild(() => {
        if (step() === 0) step.set(1)

        return step() === 1 ? hNode() : null
      }, each),
    )
    expect(root.querySelector('b')!.className).toBe('element')
    step.set(0)
    await settled()
    expect(root.querySelectorAll('b')).toHaveLength(1)
  })

  it('a class with a `render` is a component, and is not called', () => {
    class Panel {
      render() {
        return null
      }
    }
    const made = renderChild(Panel, each) as VNode
    expect([made.type, made.props]).toEqual([Panel, { class: 'component' }])
  })

  it('a function without parameters can be an async component: what it gives gets no props', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const root = show(renderChild(async () => hNode(), each))
    await vi.waitFor(() => expect(root.querySelector('b')?.outerHTML).toBe('<b></b>'))
    warn.mockRestore()
  })

  it('a list and a fragment: each one, or none', () => {
    const list = [hNode(), 'text', h(Named, null)]
    for (const content of [list, h(Fragment, null, ...list), () => list]) {
      expect(html(content)).toBe('<b class="element"></b>text<i class="component"></i>')
      expect(html(content, given)).toBe('<b></b>text<i class=""></i>')
    }
  })

  it('a position of a React app, a fragment that mounts itself: what stands there gets them', () => {
    const position = (...children: VNodeChild[]) => Object.assign(h(Fragment, null, ...children), { _mount: () => () => {} })
    expect(html(position(hNode()), given)).toBe('<b class="element"></b>')
    const two = position(hNode(), hNode())
    expect(renderChild(two, given)).toBe(two)
  })
})

it('renderPlain gives props to a component and leaves an element alone', () => {
  const props = { key: 1, title: 'added' }
  for (const content of [hNode(), item(), 'text', [hNode()]]) expect(renderPlain(content, props)).toBe(content)
  expect(show(renderPlain((given: Props) => h('u', given), props)).innerHTML).toBe('<u title="added"></u>')
  expect(renderPlain(false, props)).toBeNull()
})
