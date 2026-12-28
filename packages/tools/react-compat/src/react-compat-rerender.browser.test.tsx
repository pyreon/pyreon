/**
 * What a re-render keeps, in a real browser: the nodes, and with them all that
 * only a browser holds. The same cases without a browser, against React's own
 * results, are in `tests/instances.test.ts`.
 */
import type { VNodeChild } from '@pyreon/core'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createRoot, hydrateRoot } from './dom'
import { useLayoutEffect, useRef, useState } from './index'
import { jsx, jsxs } from './jsx-runtime'

let end = (): void => {}
afterEach(() => end())

function show(node: VNodeChild): HTMLElement {
  const { container, unmount } = mountInBrowser(node)
  end = unmount

  return container
}

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
const get = <T extends Element>(root: ParentNode, selector: string) => root.querySelector<T>(selector)!

describe('a re-render in a real browser', () => {
  it('changes the text and keeps every node', async () => {
    const Counter = () => {
      const [count, setCount] = useState(0)

      return jsx('button', { onClick: () => setCount((n) => n + 1), children: `count: ${count}` })
    }
    const button = get<HTMLButtonElement>(show(jsx(Counter, {})), 'button')

    await userEvent.click(button)
    await userEvent.click(button)
    expect(button.isConnected).toBe(true)
    expect(button.textContent).toBe('count: 2')
  })

  it('keeps the focus and the caret while a person types in the middle', async () => {
    const Field = () => {
      const [text, setText] = useState('ac')

      return jsxs('label', {
        children: [
          text.length > 2 && jsx('b', { children: 'long' }),
          jsx('input', {
            value: text,
            onChange: (e: Event) => setText((e.target as HTMLInputElement).value),
          }),
          jsx('i', { children: text }),
        ],
      })
    }
    const root = show(jsx(Field, {}))
    const input = get<HTMLInputElement>(root, 'input')

    input.focus()
    input.setSelectionRange(1, 1)
    await userEvent.keyboard('bb')
    expect(get(root, 'i').textContent).toBe('abbc')
    expect(get(root, 'b').textContent).toBe('long')
    expect(document.activeElement).toBe(input)
    expect(input.selectionStart).toBe(3)
  })

  it('keeps what a child holds while its parent renders: text, scroll, an open <details>', async () => {
    const Child = () =>
      jsxs('section', {
        children: [
          jsx('input', {}),
          jsx('div', {
            style: { height: '40px', overflow: 'auto' },
            children: jsx('p', { style: { height: '400px' } }),
          }),
          jsx('details', { children: jsx('summary', { children: 'more' }) }),
        ],
      })
    const Parent = () => {
      const [count, setCount] = useState(0)

      return jsxs('main', {
        children: [jsx('button', { onClick: () => setCount(count + 1), children: count }), jsx(Child, {})],
      })
    }
    const root = show(jsx(Parent, {}))

    await userEvent.type(get(root, 'input'), 'typed')
    get<HTMLElement>(root, 'div').scrollTop = 120
    await userEvent.click(get(root, 'summary'))
    await userEvent.click(get(root, 'button'))
    expect(get(root, 'button').textContent).toBe('1')
    expect(get<HTMLInputElement>(root, 'input').value).toBe('typed')
    expect(get<HTMLElement>(root, 'div').scrollTop).toBe(120)
    expect(get<HTMLDetailsElement>(root, 'details').open).toBe(true)
  })

  it('moves keyed rows with what was typed into them', async () => {
    const Row = (props: { id: string }) => jsx('li', { id: props.id, children: jsx('input', {}) })
    const List = () => {
      const [ids, setIds] = useState(['a', 'b', 'c'])

      return jsxs('main', {
        children: [
          jsx('button', { onClick: () => setIds([...ids].reverse()), children: 'turn' }),
          jsx('ul', { children: ids.map((id) => jsx(Row, { id }, id)) }),
        ],
      })
    }
    const root = show(jsx(List, {}))

    await userEvent.type(get(root, '#a input'), 'first')
    await userEvent.click(get(root, 'button'))
    expect([...root.querySelectorAll('li')].map((li) => li.id)).toEqual(['c', 'b', 'a'])
    expect(get<HTMLInputElement>(root, '#a input').value).toBe('first')
  })

  it('a layout effect measures the new DOM, and its state is there before the next paint', async () => {
    const Box = () => {
      const [lines, setLines] = useState(1)
      const [height, setHeight] = useState(0)
      const box = useRef<HTMLDivElement>(null)
      useLayoutEffect(() => setHeight(box.current!.offsetHeight), [lines])

      return jsxs('main', {
        children: [
          jsx('div', { ref: box, style: { height: `${lines * 20}px` } }),
          jsx('button', { onClick: () => setLines(lines + 1), children: height }),
        ],
      })
    }
    const button = get<HTMLButtonElement>(show(jsx(Box, {})), 'button')

    await frame()
    expect(button.textContent).toBe('20')
    button.click()
    await frame()
    expect(button.textContent).toBe('40')
  })

  it('a shape that a later render adds to an <svg> is drawn', async () => {
    const Chart = () => {
      const [more, setMore] = useState(false)

      return jsxs('svg', {
        onClick: () => setMore(true),
        width: 50,
        height: 50,
        children: [
          jsx('rect', { width: 10, height: 10 }),
          more && jsx('g', { children: jsx('rect', { id: 'late', width: 30, height: 20 }) }),
        ],
      })
    }
    const root = show(jsx(Chart, {}))

    await userEvent.click(get(root, 'svg'))
    const { width, height } = get(root, '#late').getBoundingClientRect()
    expect([width, height]).toEqual([30, 20])
  })
})

describe('hydration in a real browser', () => {
  it('takes over the server nodes and keeps what was typed before', async () => {
    const App = () => {
      const [count, setCount] = useState(0)

      return jsxs('main', {
        children: [jsx('input', {}), jsx('button', { onClick: () => setCount(count + 1), children: count })],
      })
    }
    const el = document.body.appendChild(document.createElement('div'))
    el.innerHTML = '<main><input><button>0</button></main>'
    const input = get<HTMLInputElement>(el, 'input')
    const button = get<HTMLButtonElement>(el, 'button')
    await userEvent.type(input, 'early')

    const root = hydrateRoot(el, jsx(App, {}))
    end = () => {
      root.unmount()
      el.remove()
    }
    await userEvent.click(button)
    expect(button.isConnected).toBe(true)
    expect(button.textContent).toBe('1')
    expect(get<HTMLInputElement>(el, 'input')).toBe(input)
    expect(input.value).toBe('early')
  })

  it('root.render with the same tree keeps the nodes and the state', async () => {
    const App = (props: { name: string }) => {
      const [count, setCount] = useState(0)

      return jsx('button', { onClick: () => setCount(count + 1), children: `${props.name} ${count}` })
    }
    const el = document.body.appendChild(document.createElement('div'))
    const root = createRoot(el)
    end = () => {
      root.unmount()
      el.remove()
    }
    root.render(jsx(App, { name: 'one' }))
    const button = get<HTMLButtonElement>(el, 'button')
    await userEvent.click(button)
    root.render(jsx(App, { name: 'two' }))
    await frame()
    expect(get(el, 'button')).toBe(button)
    expect(button.textContent).toBe('two 1')
  })
})
