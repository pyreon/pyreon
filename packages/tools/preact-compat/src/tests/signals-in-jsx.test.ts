/**
 * A signal in JSX, as in `@preact/signals` 2.8: a child or an attribute shows
 * its value, and a new value updates only that text or attribute, without a new
 * render of the component (#5437). Every case ran against `@preact/signals` too.
 */
import { nativeCompat, type VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { renderToString } from '@pyreon/runtime-server'
import { useMemo, useState } from '../hooks'
import { Fragment, jsx } from '../jsx-runtime'
import { batch, computed, effect, Signal, signal, useSignal } from '../signals'

const later = () => new Promise<void>((resolve) => setTimeout(resolve, 2))
const plain = (html: string) => html.replace(/<!--.*?-->/g, '')

/** Mounts a component with this body. `html` is what the page shows after the pending updates. */
function mounted(body: () => VNodeChild) {
  const host = document.createElement('div')
  const page = { host, renders: 0, html: async () => (await later(), plain(host.innerHTML)), remove: () => {} }
  const Page = () => {
    page.renders++

    return body()
  }
  page.remove = mount(jsx(Page, {}), host)

  return page
}

describe('a signal as a JSX child', () => {
  it('shows its value and changes only its text', async () => {
    const count = signal<number | string>(1)
    const page = mounted(() => jsx('button', { children: ['n ', count] }))
    const button = page.host.firstElementChild

    expect(await page.html()).toBe('<button>n 1</button>')
    count.value = 2
    expect(await page.html()).toBe('<button>n 2</button>')
    count.value = 'x'
    expect(await page.html()).toBe('<button>n x</button>')
    expect(page.host.firstElementChild).toBe(button)
    expect(page.renders).toBe(1)
  })

  it.each<[string, (count: Signal<number>) => VNodeChild, string, string]>([
    ['a computed', (count) => jsx('p', { children: useMemo(() => computed(() => count.value * 2), []) }), '<p>2</p>', '<p>4</p>'],
    ['the result of a component', (count) => count, '1', '2'],
    ['in a fragment', (count) => jsx(Fragment, { children: [count, jsx('i', { children: count })] }), '1<i>1</i>', '2<i>2</i>'],
    ['in a list', (count) => jsx('p', { children: [count, '-', count] }), '<p>1-1</p>', '<p>2-2</p>'],
    [
      'as the children of a component',
      (count) => jsx((props: { children?: VNodeChild }) => jsx('b', { children: props.children }), { children: count }),
      '<b>1</b>',
      '<b>2</b>',
    ],
  ])('works as %s', async (_name, body, first, second) => {
    const count = signal(1)
    const page = mounted(() => body(count))

    expect(await page.html()).toBe(first)
    count.value++
    expect(await page.html()).toBe(second)
    expect(page.renders).toBe(1)
  })

  it('shows nothing for null, undefined and booleans, and an element for an element', async () => {
    const value = signal<VNodeChild>(null)
    const page = mounted(() => jsx('p', { children: ['[', value, ']'] }))
    const shown: string[] = []
    for (const next of [null, 0, false, undefined, jsx('b', { children: 'x' }), 'text']) {
      value.value = next
      shown.push(await page.html())
    }

    expect(shown).toEqual(['<p>[]</p>', '<p>[0]</p>', '<p>[]</p>', '<p>[]</p>', '<p>[<b>x</b>]</p>', '<p>[text]</p>'])
  })

  it('stops following when the component is removed', async () => {
    const count = signal(1)
    const read = vi.fn(() => count.value)
    const doubled = computed(read)
    const page = mounted(() => jsx('p', { children: doubled }))
    await later()
    page.remove()
    read.mockClear()
    count.value++
    await later()

    expect(read).not.toHaveBeenCalled()
  })

  it('is in the answer of a server, escaped', async () => {
    const text = signal('a<b')
    const html = await renderToString(jsx(() => jsx('p', { title: text, children: text }), {}))

    expect(plain(html)).toBe('<p title="a&lt;b">a&lt;b</p>')
  })
})

describe('a signal as an attribute', () => {
  it("'' switches a boolean attribute off, also after a render", async () => {
    const error = signal('')
    let again = (_n: number): void => {}
    const page = mounted(() => {
      const [n, set] = useState(0)
      again = set

      return jsx('button', { disabled: error, title: `${n}` })
    })
    expect(await page.html()).toBe('<button title="0"></button>')
    error.value = 'missing'
    expect(await page.html()).toContain('disabled')
    error.value = ''
    again(1)
    expect(await page.html()).toBe('<button title="1"></button>')
    expect(await renderToString(jsx('button', { disabled: error }))).toBe('<button></button>')
    expect(await renderToString(jsx('button', { disabled: signal(0) }))).toBe('<button></button>')
    expect(await renderToString(jsx('x-box', { open: error }))).toBe('<x-box open=""></x-box>')
  })

  it('changes only that attribute', async () => {
    const name = signal<string | null>('a')
    const off = signal(true)
    const page = mounted(() => jsx('button', { className: name, 'data-x': name, disabled: off }))
    const button = page.host.firstElementChild as HTMLButtonElement
    const state = async () => (await later(), [button.className, button.getAttribute('data-x'), button.disabled])

    expect(await state()).toEqual(['a', 'a', true])
    name.value = 'b'
    off.value = false
    expect(await state()).toEqual(['b', 'b', false])
    name.value = null
    expect((await state())[1]).toBeNull()
    expect(page.renders).toBe(1)
  })

  it('writes the value of an input', async () => {
    const text = signal('a')
    const page = mounted(() => jsx('input', { value: text }))
    const input = page.host.firstElementChild as HTMLInputElement
    await later()

    expect(input.value).toBe('a')
    text.value = 'b'
    await later()
    expect(input.value).toBe('b')
  })

  it('reaches a component as the signal itself', async () => {
    const count = signal(1)
    const Child = (props: { n: Signal<number> }) => jsx('i', { children: [typeof props.n.value, ' ', props.n] })
    const page = mounted(() => jsx(Child, { n: count }))

    expect(await page.html()).toBe('<i>number 1</i>')
  })

  it('reaches a component of Pyreon as the signal itself, and as a child it is shown', async () => {
    const [count, other] = [signal(1), signal(5)]
    const Child = nativeCompat((props: { n: Signal<number>; children?: VNodeChild }): VNodeChild => [
      () => props.n.value,
      ' ',
      props.children,
    ])
    let swap = () => {}
    const page = mounted(() => {
      const [shown, show] = useState(count)
      swap = () => show(other)

      return jsx(Child, { n: shown, children: shown })
    })

    expect(await page.html()).toBe('1 1')
    count.value = 2
    expect(await page.html()).toBe('2 2')
    expect(page.renders).toBe(1)
    swap()
    expect(await page.html()).toBe('5 5')
    count.value = 3
    other.value = 6
    expect(await page.html()).toBe('6 6')
  })

  it('is not written again by a new render, and another signal takes its place', async () => {
    const [name, other] = [signal('a'), signal('b')]
    let render: (next: Signal<string>) => void = () => {}
    const page = mounted(() => {
      const [shown, show] = useState(name)
      const [, again] = useState(0)
      render = (next) => (show(next), again((n) => n + 1))

      return jsx('i', { 'data-x': shown })
    })
    const element = page.host.firstElementChild as HTMLElement
    const seen = async () => (await later(), element.dataset.x)

    expect(await seen()).toBe('a')
    const write = vi.spyOn(element, 'setAttribute')
    render(name)
    expect(await seen()).toBe('a')
    expect(page.renders).toBe(2)
    expect(write).not.toHaveBeenCalled()
    render(other)
    name.value = 'x'
    expect(await seen()).toBe('b')
    other.value = 'c'
    expect(await seen()).toBe('c')
    expect(page.renders).toBe(3)
  })
})

describe('the signal object', () => {
  it('converts to its value', () => {
    const count = signal(3)

    expect([String(count), `${count}`, Number(count) + 1, JSON.stringify({ count })]).toEqual(['3', '3', 4, '{"count":3}'])
    expect(count.toJSON()).toBe(3)
    expect(signal().value).toBeUndefined()
  })

  it('is an instance of Signal, a computed too, and a computed cannot be written', () => {
    const count = signal(1)
    const doubled = computed(() => count.value * 2)

    expect([count instanceof Signal, doubled instanceof Signal]).toEqual([true, true])
    expect(() => {
      ;(doubled as { value: number }).value = 1
    }).toThrow(TypeError)
  })

  it('subscribe() gives every value and does not track what the function reads', () => {
    const count = signal(1)
    const other = signal(1)
    const seen: string[] = []
    const stop = count.subscribe((value) => void seen.push(`${value}:${other.value}`))
    other.value = 2
    count.value = 2
    stop()
    count.value = 3

    expect(seen).toEqual(['1:1', '2:2'])
  })

  it('batch() returns what its function returns', () => {
    const count = signal(1)
    const seen: number[] = []
    effect(() => void seen.push(count.value))

    expect(
      batch(() => {
        count.value = 2
        count.value = 3

        return 'done'
      }),
    ).toBe('done')
    expect(seen).toEqual([1, 3])
  })

  it('a computed whose function throws throws that error when it is read, and recovers', () => {
    const count = signal(0)
    const share = computed(() => {
      if (count.value === 0) throw new Error('zero')

      return 10 / count.value
    })

    expect(() => share.value).toThrow('zero')
    expect(() => share.peek()).toThrow('zero')
    count.value = 5
    expect(share.value).toBe(2)
  })

  it('useSignal() keeps its signal, and its text follows it', async () => {
    let count!: Signal<number>
    const page = mounted(() => {
      count = useSignal(1)

      return jsx('p', { children: count })
    })
    count.value = 7

    expect(await page.html()).toBe('<p>7</p>')
    expect(page.renders).toBe(1)
  })
})
