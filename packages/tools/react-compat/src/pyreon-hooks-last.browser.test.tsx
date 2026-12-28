/**
 * Hooks of Pyreon in a React component that runs again while a person is in the middle of something: a submit, a drag, a move by
 * keyboard, a scroll. What each hook makes is checked in `tests/pyreon-hooks-last.test.ts`; here the browser decides.
 */
import type { VNodeChild } from '@pyreon/core'
import { useDraggable, useDroppable, useSortable } from '@pyreon/dnd'
import { useForm } from '@pyreon/form'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { useVirtualizer } from '@pyreon/virtual'
import { afterEach, describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { useRef, useState } from './index'
import { jsx as typedJsx } from './jsx-runtime'

const jsx = typedJsx as (type: unknown, props: Record<string, unknown>, key?: string | number) => VNodeChild
const wait = (ms = 30): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const find = <T extends Element = HTMLElement>(selector: string): T => document.querySelector<T>(selector)!

let unmount = (): void => {}

const show = async (component: () => VNodeChild): Promise<void> => {
  ;({ unmount } = mountInBrowser(jsx(component, {})))
  await wait()
}

afterEach(() => unmount())

function drag(target: Element, type: string, dataTransfer: DataTransfer): void {
  const { left, top, width, height } = target.getBoundingClientRect()
  target.dispatchEvent(
    new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, clientX: left + width / 2, clientY: top + height / 2 }),
  )
}

describe('hooks of Pyreon in a component that runs again', () => {
  it('useForm: a submit that fails leaves the text, the focus and the element', async () => {
    let fail = (): void => {}
    const NewPost = (): VNodeChild => {
      const form = useForm({
        initialValues: { title: '' },
        onSubmit: () =>
          new Promise<void>((_, reject) => {
            fail = () => reject(new Error('the server says no'))
          }),
      })

      return jsx('form', {
        onSubmit: (event: Event) => form.handleSubmit(event),
        children: [
          jsx('input', { ...form.register('title') }),
          jsx('button', { type: 'submit', disabled: form.pending(), children: 'Create' }),
          jsx('p', { id: 'error', children: form.error() instanceof Error ? (form.error() as Error).message : '' }),
        ],
      })
    }
    await show(NewPost)
    const input = find<HTMLInputElement>('input')
    await userEvent.type(input, 'my text')
    await userEvent.keyboard('{Enter}')
    await wait()
    expect([find<HTMLButtonElement>('button').disabled, input.value]).toEqual([true, 'my text'])
    fail()
    await wait()
    expect([find<HTMLButtonElement>('button').disabled, find('#error').textContent]).toEqual([false, 'the server says no'])
    expect([find('input') === input, input.value, document.activeElement === input]).toEqual([true, 'my text', true])
    await userEvent.keyboard(', and more')
    expect(input.value).toBe('my text, and more')
  })

  it('useDraggable and useDroppable: the drag goes on over the runs it causes', async () => {
    const log: string[] = []
    const Board = (): VNodeChild => {
      const [drops, setDrops] = useState(0)
      const card = useDraggable({ data: { id: 'card' }, onDragEnd: () => log.push(`end ${drops}`) })
      const column = useDroppable({
        onDrop: () => {
          log.push(`drop ${drops}`)
          setDrops(drops + 1)
        },
      })

      return jsx('div', {
        children: [
          jsx('div', { id: 'card', ref: card.ref, style: { width: '80px', height: '30px' }, children: card.isDragging() ? 'moves' : 'rests' }),
          jsx('div', { id: 'column', ref: column.ref, style: { width: '80px', height: '80px' }, children: `${drops} ${column.isOver()}` }),
        ],
      })
    }
    await show(Board)
    for (const drops of [0, 1]) {
      const data = new DataTransfer()
      drag(find('#card'), 'dragstart', data)
      await wait()
      expect(find('#card').textContent).toBe('moves')
      drag(find('#column'), 'dragenter', data)
      drag(find('#column'), 'dragover', data)
      await wait()
      expect(find('#column').textContent).toBe(`${drops} true`)
      drag(find('#column'), 'drop', data)
      await wait()
      expect([find('#card').textContent, find('#column').textContent]).toEqual(['rests', `${drops + 1} false`])
    }
    expect(log.filter((line) => line.startsWith('drop'))).toEqual(['drop 0', 'drop 1'])
    expect(log.filter((line) => line.startsWith('end'))).toHaveLength(2)
  })

  it('useSortable: a picked item is moved twice and dropped with the keyboard', async () => {
    const Names = (): VNodeChild => {
      const [names, setNames] = useState(['a', 'b', 'c'])
      const list = useSortable({ items: () => names, by: (name) => name, onReorder: setNames })

      return jsx('ul', {
        ref: list.containerRef,
        children: names.map((name) => jsx('li', { id: name, ref: list.itemRef(name), children: list.isActive(name) ? `${name} picked` : name }, name)),
      })
    }
    await show(Names)
    const text = (): (string | null)[] => [...document.querySelectorAll('li')].map((item) => item.textContent)
    find('#a').focus()
    await userEvent.keyboard('[Space]')
    await wait()
    expect(text()).toEqual(['a picked', 'b', 'c'])
    await userEvent.keyboard('{ArrowDown}')
    await wait(60)
    await userEvent.keyboard('{ArrowDown}')
    await wait(60)
    expect(text()).toEqual(['b', 'c', 'a picked'])
    expect(document.activeElement).toBe(find('#a'))
    await userEvent.keyboard('[Space]')
    await wait()
    expect(text()).toEqual(['b', 'c', 'a'])
  })

  it('useVirtualizer: the list keeps its place when the component runs again', async () => {
    let more = (): void => {}
    const List = (): VNodeChild => {
      const [count, setCount] = useState(1000)
      more = () => setCount(count + 1)
      const box = useRef<HTMLDivElement | null>(null)
      const list = useVirtualizer(() => ({ count, getScrollElement: () => box.current, estimateSize: () => 20, overscan: 0 }))

      return jsx('div', {
        id: 'box',
        ref: box,
        style: { height: '100px', overflow: 'auto' },
        children: jsx('div', {
          style: { height: `${list.totalSize()}px`, position: 'relative' },
          children: list.virtualItems().map((item) =>
            jsx('p', { class: 'row', style: { position: 'absolute', top: `${item.start}px`, margin: 0, height: '20px' }, children: `row ${item.index}` }, item.index),
          ),
        }),
      })
    }
    await show(List)
    const rows = (): string[] => [...document.querySelectorAll('.row')].map((row) => row.textContent ?? '')
    await expect.poll(rows).toContain('row 0')
    find('#box').scrollTop = 4000
    await expect.poll(rows).toContain('row 200')
    more()
    await wait()
    expect(rows()).toContain('row 200')
    expect([find('#box').scrollTop, find('#box').scrollHeight]).toEqual([4000, 20_020])
  })
})
