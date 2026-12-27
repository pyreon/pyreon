import { query, queryOptional } from '@pyreon/test-utils'
import { clearAnnouncements } from '@pyreon/a11y'
import { For } from '@pyreon/core'
import type { VNode, VNodeChild } from '@pyreon/core'
import { batch, signal } from '@pyreon/reactivity'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import type { UseSortableOptions, UseSortableResult } from './types'
import { useSortable } from './use-sortable'

// Real-Chromium a11y coverage for `useSortable`'s screen-reader wiring:
// the `@pyreon/a11y` live region actually receives the announcement text
// (VALUE-asserted — `hasAttribute`/existence checks can't catch a broken
// message), and the aria-describedby keyboard-instructions node exists
// with the right text. The unit suite (`tests/audit-gaps.test.ts`) mocks
// `announce()`; this locks the real `aria-live` region end-to-end,
// including the rAF-deferred write inside `announce()`.

const liveRegion = () =>
  queryOptional<HTMLElement>(document, '[data-pyreon-announcer="polite"]')

/** Wait until the polite live region carries `expected` (announce writes on rAF). */
async function waitForAnnouncement(expected: string) {
  await expect
    .poll(() => liveRegion()?.textContent ?? '', { timeout: 2000 })
    .toBe(expected)
}

afterEach(() => {
  clearAnnouncements()
})

describe('useSortable — screen-reader announcements (real live region)', () => {
  it('keyboard reorder announces "Moved <label> to position X of N" into the aria-live region', async () => {
    const items = signal([
      { id: '1', name: 'Alice' },
      { id: '2', name: 'Bob' },
      { id: '3', name: 'Charlie' },
    ])
    const { containerRef, itemRef } = useSortable({
      items,
      by: (i) => i.id,
      label: (i) => i.name,
      onReorder: (next) => items.set(next),
    })

    const ul = document.createElement('ul')
    document.body.appendChild(ul)
    containerRef(ul)
    const lis = items().map((it) => {
      const li = document.createElement('li')
      itemRef(it.id)(li)
      ul.appendChild(li)
      return li
    })

    lis[0]!.focus()
    ul.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true }),
    )
    expect(items().map((i) => i.id)).toEqual(['2', '1', '3'])

    // VALUE assertion on the live region — the load-bearing check.
    await waitForAnnouncement('Moved Alice to position 2 of 3')

    ul.remove()
  })

  it('drag start announces "Picked up <label>" via the real pdnd dragstart path', async () => {
    const items = signal([
      { id: '1', name: 'Alice' },
      { id: '2', name: 'Bob' },
    ])
    const { containerRef, itemRef } = useSortable({
      items,
      by: (i) => i.id,
      label: (i) => i.name,
      onReorder: (next) => items.set(next),
    })

    const ul = document.createElement('ul')
    document.body.appendChild(ul)
    containerRef(ul)
    const lis = items().map((it) => {
      const li = document.createElement('li')
      li.textContent = it.name
      li.style.cssText = 'display:block;width:200px;height:30px'
      itemRef(it.id)(li)
      ul.appendChild(li)
      return li
    })

    const dataTransfer = new DataTransfer()
    lis[0]!.dispatchEvent(
      new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer }),
    )

    await waitForAnnouncement('Picked up Alice')

    // Finish the drag so global pdnd state doesn't leak into other specs.
    lis[0]!.dispatchEvent(
      new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer }),
    )
    ul.remove()
  })

  it('creates the keyboard-instructions node OUTSIDE the list and links items via aria-describedby', () => {
    const items = signal([{ id: '1', name: 'Alice' }])
    const { containerRef, itemRef } = useSortable({
      items,
      by: (i) => i.id,
      onReorder: (next) => items.set(next),
    })

    const ul = document.createElement('ul')
    document.body.appendChild(ul)
    containerRef(ul)

    // Not a child of the <ul> — a <div> there is invalid list content and
    // breaks <For>'s owns-parent bulk clear.
    expect(queryOptional<HTMLElement>(ul, '[data-pyreon-sortable-instructions]')).toBeNull()

    const li = document.createElement('li')
    itemRef('1')(li)
    ul.appendChild(li)
    const instructions = document.getElementById(li.getAttribute('aria-describedby')!)
    expect(instructions).not.toBeNull()
    // VALUE assertions — text + linkage, not mere existence.
    expect(instructions!.hasAttribute('data-pyreon-sortable-instructions')).toBe(true)
    expect(instructions!.textContent).toMatch(/^To reorder, press Space or Enter to pick up/)

    // Visually hidden (the shared host clips it), but exposed to AT (no
    // display:none / aria-hidden anywhere up the chain).
    const host = instructions!.parentElement!
    const style = getComputedStyle(host)
    expect(style.position).toBe('absolute')
    expect(style.width).toBe('1px')
    expect(style.display).not.toBe('none')
    expect(host.getAttribute('aria-hidden')).toBeNull()
    expect(instructions!.getAttribute('aria-hidden')).toBeNull()

    containerRef(null)
    expect(document.getElementById(instructions!.id)).toBeNull()
    ul.remove()
  })

  it('keyboard pickup mode announces pick-up, move, and drop into the live region', async () => {
    const items = signal([
      { id: '1', name: 'Alice' },
      { id: '2', name: 'Bob' },
      { id: '3', name: 'Charlie' },
    ])
    const { containerRef, itemRef, activeId } = useSortable({
      items,
      by: (i) => i.id,
      label: (i) => i.name,
      onReorder: (next) => items.set(next),
    })
    const ul = document.createElement('ul')
    document.body.appendChild(ul)
    containerRef(ul)
    const lis = items().map((it) => {
      const li = document.createElement('li')
      li.textContent = it.name
      itemRef(it.id)(li)
      ul.appendChild(li)
      return li
    })
    const press = (key: string) =>
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))

    lis[0]!.focus()
    press(' ')
    expect(activeId()).toBe('1')
    await waitForAnnouncement(
      'Picked up Alice. Current position 1 of 3. Use the arrow keys to move, Space or Enter to drop, Escape to cancel.',
    )
    press('ArrowDown')
    expect(items().map((i) => i.id)).toEqual(['2', '1', '3'])
    await waitForAnnouncement('Moved Alice to position 2 of 3')
    press('Enter')
    expect(activeId()).toBeNull()
    await waitForAnnouncement('Dropped Alice at position 2 of 3')

    containerRef(null)
    ul.remove()
  })
})

interface Row {
  id: string | number
  name: string
}

const ABC: Row[] = [
  { id: 'a', name: 'Alice' },
  { id: 'b', name: 'Bob' },
  { id: 'c', name: 'Cleo' },
]

/** Long enough for a frame that the hook waits for. */
const settled = async () => {
  for (let i = 0; i < 3; i++) await new Promise((done) => requestAnimationFrame(done))
}

let unmounts: (() => void)[] = []

/** A mounted list between a button and an input, and what it said and reordered. */
function mountList(
  start: Row[],
  options: Partial<UseSortableOptions<Row>> = {},
  rows: (items: () => Row[], row: (item: Row) => VNode) => VNodeChild = (items, row) => (
    <For each={items} by={(item: Row) => item.id}>
      {row}
    </For>
  ),
) {
  const items = signal(start)
  const said: string[] = []
  const orders: string[] = []
  const clicked: string[] = []
  let hook!: UseSortableResult
  const List = () => {
    hook = useSortable<Row>({
      items,
      by: (item) => item.id,
      label: (item) => item.name,
      onReorder: (next) => {
        orders.push(next.map((item) => item.id).join(''))
        items.set(next)
      },
      messages: {
        pickedUp: ({ label, position, total, via }) => (said.push(`picked ${label} ${position}/${total} ${via}`), 'picked'),
        moved: ({ label, position, total }) => (said.push(`moved ${label} ${position}/${total}`), 'moved'),
        dropped: ({ label, position, total }) => (said.push(`dropped ${label} ${position}/${total}`), 'dropped'),
        cancelled: ({ label, position, total }) => (said.push(`cancelled ${label} ${position}/${total}`), 'cancelled'),
      },
      ...options,
    })
    const row = (item: Row) => (
      <li ref={hook.itemRef(item.id)} data-row={item.id} style="display:block;height:30px;width:200px">
        {item.name} <span data-text>text</span>
        <button type="button" tabindex={-1} onClick={() => clicked.push(item.name)}>
          open
        </button>
      </li>
    ) as VNode

    return (
      <div>
        <button type="button">before</button>
        <ul ref={hook.containerRef} style="margin:0;padding:0">
          {rows(items, row)}
        </ul>
        <input aria-label="after" />
        <p style="height:30px">text</p>
      </div>
    )
  }
  const { container, unmount } = mountInBrowser(<List />)
  unmounts.push(unmount)
  const find = (selector: string) => query<HTMLElement>(container, selector)

  return {
    items,
    said,
    orders,
    clicked,
    hook,
    unmount,
    find,
    ul: find('ul'),
    row: (id: string | number) => find(`[data-row="${id}"]`),
    order: () => items().map((item) => item.id).join(''),
    shown: () => [...container.querySelectorAll<HTMLElement>('[data-row]')].map((el) => el.dataset.row).join(''),
    /** Focus the row, pick it up with the Space bar, then press each key. */
    pickUp: async (id: string | number, ...keys: string[]) => {
      find(`[data-row="${id}"]`).focus()
      await userEvent.keyboard('[Space]')
      expect(hook.activeId()).toBe(id)
      for (const key of keys) await userEvent.keyboard(`{${key}}`)
    },
  }
}

/** A browser that has no `moveBefore`: a move takes the row out of the document, and its focus with it. */
const withoutMoveBefore = (ul: HTMLElement) => Object.defineProperty(ul, 'moveBefore', { value: undefined })

describe.each([
  ['a move keeps the focus', () => {}],
  ['a move loses the focus', withoutMoveBefore],
])('useSortable: a pickup by keyboard ends when the focus leaves the item (%s)', (_name, prepare) => {
  afterEach(() => {
    for (const unmount of unmounts) unmount()
    unmounts = []
  })

  it.each([
    {
      what: 'Tab to the next item',
      id: 'b',
      keys: ['ArrowUp'],
      leave: () => userEvent.tab(),
      focus: '[data-row="a"]',
      said: ['picked Bob 2/3 keyboard', 'moved Bob 1/3', 'cancelled Bob 2/3'],
    },
    {
      what: 'Shift+Tab to the item before',
      id: 'b',
      keys: ['ArrowDown'],
      leave: () => userEvent.tab({ shift: true }),
      focus: '[data-row="c"]',
      said: ['picked Bob 2/3 keyboard', 'moved Bob 3/3', 'cancelled Bob 2/3'],
    },
    {
      what: 'Tab out of the list, after several moves',
      id: 'a',
      keys: ['ArrowDown', 'ArrowDown'],
      leave: () => userEvent.tab(),
      focus: 'input',
      said: ['picked Alice 1/3 keyboard', 'moved Alice 2/3', 'moved Alice 3/3', 'cancelled Alice 1/3'],
    },
    {
      what: 'Shift+Tab out of the list',
      id: 'c',
      keys: ['ArrowUp', 'ArrowUp'],
      leave: () => userEvent.tab({ shift: true }),
      focus: 'button',
      said: ['picked Cleo 3/3 keyboard', 'moved Cleo 2/3', 'moved Cleo 1/3', 'cancelled Cleo 3/3'],
    },
  ])('$what', async ({ id, keys, leave, focus, said }) => {
    const list = mountList(ABC)
    prepare(list.ul)
    await list.pickUp(id, ...keys)
    await settled()
    await leave()

    expect(list.said).toEqual(said)
    expect(list.order()).toBe('abc')
    expect(list.shown()).toBe('abc')
    expect(list.hook.activeId()).toBeNull()
    expect(document.activeElement).toBe(list.find(focus))
    // The focus is not taken back, and arrows move nothing.
    await settled()
    expect(document.activeElement).toBe(list.find(focus))
    await userEvent.keyboard('{ArrowDown}')
    await userEvent.keyboard('{ArrowUp}')
    expect(list.order()).toBe('abc')
    expect(list.said).toEqual(said)
  })

  it('a click on an input outside of the list', async () => {
    const list = mountList(ABC)
    prepare(list.ul)
    await list.pickUp('a', 'ArrowDown')
    await userEvent.click(list.find('input'))
    await settled()
    expect(document.activeElement).toBe(list.find('input'))
    expect(list.shown()).toBe('abc')
    expect(list.hook.activeId()).toBeNull()
    expect(list.said).toEqual(['picked Alice 1/3 keyboard', 'moved Alice 2/3', 'cancelled Alice 1/3'])
  })

  it('a click where nothing takes the focus', async () => {
    const list = mountList(ABC)
    prepare(list.ul)
    await list.pickUp('a', 'ArrowDown')
    await settled()
    await userEvent.click(list.find('p'))
    await settled()
    expect(document.activeElement).toBe(document.body)
    expect(list.shown()).toBe('abc')
    expect(list.hook.activeId()).toBeNull()
    expect(list.said).toEqual(['picked Alice 1/3 keyboard', 'moved Alice 2/3', 'cancelled Alice 1/3'])
  })

  it('a button in the picked item: it is pressed, and the item is not picked up any more', async () => {
    const list = mountList(ABC)
    prepare(list.ul)
    await list.pickUp('b')
    await userEvent.click(list.find('[data-row="b"] button'))
    expect(list.clicked).toEqual(['Bob'])
    expect(list.orders).toEqual([])
    expect(list.said).toEqual(['picked Bob 2/3 keyboard', 'cancelled Bob 2/3'])

    // After a move the item goes back, with the button that has the focus in it.
    await list.pickUp('b', 'ArrowDown')
    list.find('[data-row="b"] button').focus()
    await settled()
    expect(list.shown()).toBe('abc')
    expect(document.activeElement).toBe(list.find('[data-row="b"] button'))
    expect(list.said.at(-1)).toBe('cancelled Bob 2/3')
  })

  it('a move by itself does not end it, however many there are', async () => {
    const list = mountList(ABC)
    prepare(list.ul)
    await list.pickUp('a', 'ArrowDown', 'ArrowDown', 'ArrowUp')
    await settled()
    expect(list.hook.activeId()).toBe('a')
    expect(document.activeElement).toBe(list.row('a'))
    await userEvent.keyboard('{Enter}')
    expect(list.shown()).toBe('bac')
    expect(document.activeElement).toBe(list.row('a'))
    expect(list.said).toEqual(['picked Alice 1/3 keyboard', 'moved Alice 2/3', 'moved Alice 3/3', 'moved Alice 2/3', 'dropped Alice 2/3'])
  })

  it('Escape: back to the start, the focus on the item, one message', async () => {
    const list = mountList(ABC)
    prepare(list.ul)
    await list.pickUp('a', 'ArrowDown', 'ArrowDown', 'Escape')
    await settled()
    expect(list.shown()).toBe('abc')
    expect(document.activeElement).toBe(list.row('a'))
    expect(list.said).toEqual(['picked Alice 1/3 keyboard', 'moved Alice 2/3', 'moved Alice 3/3', 'cancelled Alice 1/3'])
  })

  it('the focus goes on before the frame in which a move gives it back', async () => {
    const list = mountList(ABC)
    prepare(list.ul)
    await list.pickUp('a')
    const press = (key: string, altKey = false) =>
      list.row('a').dispatchEvent(new KeyboardEvent('keydown', { key, altKey, bubbles: true, cancelable: true }))
    press('ArrowDown')
    list.find('input').focus()
    await settled()
    expect(document.activeElement).toBe(list.find('input'))
    expect(list.shown()).toBe('abc')
    expect(list.said.at(-1)).toBe('cancelled Alice 1/3')

    // The same for a direct move, which has nothing to cancel.
    list.row('a').focus()
    press('ArrowDown', true)
    list.find('input').focus()
    await settled()
    expect(document.activeElement).toBe(list.find('input'))
    expect(list.shown()).toBe('bac')
  })

  it('an order that is saved first and shown later', async () => {
    let show = () => {}
    const list = mountList(ABC, { onReorder: (next) => void (show = () => list.items.set(next)) })
    prepare(list.ul)
    await list.pickUp('a', 'ArrowDown')
    await settled()
    show()
    await settled()
    expect(list.shown()).toBe('bac')
    expect(list.hook.activeId()).toBe('a')
    expect(document.activeElement).toBe(list.row('a'))
  })
})

describe('useSortable: the other ways a pickup by keyboard ends, or does not', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    for (const unmount of unmounts) unmount()
    unmounts = []
  })

  it('another window or tab does not end it', async () => {
    const list = mountList(ABC)
    await list.pickUp('a', 'ArrowDown')
    // What a browser does then: the event comes, and the item stays `document.activeElement`.
    list.row('a').dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }))
    await settled()
    expect(list.hook.activeId()).toBe('a')
    await userEvent.keyboard('{ArrowDown}')
    expect(list.shown()).toBe('bca')
    expect(list.said.at(-1)).toBe('moved Alice 3/3')

    // Or the page has no focus at all.
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    list.row('a').blur()
    await settled()
    expect(list.hook.activeId()).toBe('a')
    hasFocus.mockRestore()
    list.row('a').focus()
    await userEvent.keyboard('{Enter}')
    expect(list.shown()).toBe('bca')
    expect(list.said.at(-1)).toBe('dropped Alice 3/3')
  })

  it('the item is removed from the data: over, without a move and without a message', async () => {
    const list = mountList(ABC)
    await list.pickUp('a', 'ArrowDown')
    list.items.set(list.items().filter((item) => item.id !== 'a'))
    expect(list.hook.activeId()).toBeNull()
    await settled()
    expect(list.shown()).toBe('bc')
    expect(list.orders).toEqual(['bac'])
    expect(list.said).toEqual(['picked Alice 1/3 keyboard', 'moved Alice 2/3'])
    // Nothing of it is left when the item comes back.
    list.items.set(ABC)
    list.row('b').focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(list.shown()).toBe('abc')
    expect(list.hook.activeId()).toBeNull()
  })

  it('others are removed: it goes on, and a cancel names a place that is there', async () => {
    const list = mountList(ABC)
    await list.pickUp('c', 'ArrowUp')
    list.items.set(list.items().filter((item) => item.id !== 'a'))
    await settled()
    expect(list.hook.activeId()).toBe('c')
    await userEvent.keyboard('{Escape}')
    expect(list.shown()).toBe('bc')
    expect(list.said.at(-1)).toBe('cancelled Cleo 2/2')
  })

  it('the row leaves the page while the data keeps the item', async () => {
    const visible = signal(true)
    const list = mountList(ABC, {}, (items, row) => (
      <For each={() => items().filter((item) => visible() || item.id !== 'a')} by={(item: Row) => item.id}>
        {row}
      </For>
    ))
    await list.pickUp('a', 'ArrowDown')
    visible.set(false)
    await settled()
    expect(list.hook.activeId()).toBeNull()
    expect(list.order()).toBe('abc')
    expect(list.said.at(-1)).toBe('cancelled Alice 1/3')
  })

  it('rows that each update makes anew', async () => {
    const list = mountList(ABC, {}, (items, row) => () => items().map((item) => row(item)))
    await list.pickUp('b', 'ArrowDown')
    await settled()
    expect(list.hook.activeId()).toBe('b')
    expect(document.activeElement).toBe(list.row('b'))
    await userEvent.tab({ shift: true })
    await settled()
    expect(list.shown()).toBe('abc')
    expect(list.said).toEqual(['picked Bob 2/3 keyboard', 'moved Bob 3/3', 'cancelled Bob 2/3'])
    expect(document.activeElement).toBe(list.row('c'))
  })

  it('numbers as keys, and a second list that has the same ones', async () => {
    const rows = [1, 2, 3].map((id) => ({ id, name: `No ${id}` }))
    const [first, second] = [mountList(rows), mountList(rows)]
    await first.pickUp(1, 'ArrowDown')
    second.row(1).focus()
    expect(first.shown()).toBe('123')
    expect(first.hook.isActive(1)).toBe(false)
    expect(first.said).toEqual(['picked No 1 1/3 keyboard', 'moved No 1 2/3', 'cancelled No 1 1/3'])
    await userEvent.keyboard('[Space]')
    await userEvent.keyboard('{ArrowDown}')
    await userEvent.keyboard('[Space]')
    expect(second.shown()).toBe('213')
    expect(first.shown()).toBe('123')
  })

  it('a horizontal list', async () => {
    const list = mountList(ABC, { axis: 'horizontal' })
    await list.pickUp('c', 'ArrowLeft', 'ArrowLeft')
    expect(list.shown()).toBe('cab')
    await userEvent.tab()
    await settled()
    expect(list.shown()).toBe('abc')
    expect(document.activeElement).toBe(list.row('a'))
    expect(list.said.at(-1)).toBe('cancelled Cleo 3/3')
  })

  it('a drag with the mouse cancels it first', async () => {
    const list = mountList(ABC)
    await list.pickUp('a', 'ArrowDown')
    await settled()
    // The picked item keeps the focus here: only the drag itself can tell.
    await userEvent.dragAndDrop(list.find('[data-row="a"] [data-text]'), list.row('c'), { targetPosition: { x: 20, y: 28 } })
    await settled()
    expect(list.said).toEqual([
      'picked Alice 1/3 keyboard',
      'moved Alice 2/3',
      'cancelled Alice 1/3',
      'picked Alice 1/3 pointer',
      'dropped Alice 3/3',
    ])
    expect(list.shown()).toBe('bca')
    expect(list.hook.activeId()).toBeNull()
    // The arrows are free again.
    list.row('a').focus()
    await userEvent.keyboard('{ArrowUp}')
    expect(list.shown()).toBe('bca')
  })

  it('so does a drag in another list, by touch too, where no focus moves', async () => {
    const [first, second] = [mountList(ABC, { groupId: 'board' }), mountList([{ id: 'd', name: 'Dan' }], { groupId: 'board' })]
    await first.pickUp('a', 'ArrowDown')
    const dataTransfer = new DataTransfer()
    second.row('d').dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer }))
    await settled()
    expect(document.activeElement).toBe(first.row('a'))
    expect(first.shown()).toBe('abc')
    expect(first.hook.activeId()).toBeNull()
    expect(first.said.at(-1)).toBe('cancelled Alice 1/3')
    expect(second.said).toEqual(['picked Dan 1/1 pointer'])
    second.row('d').dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer }))
  })

  it('a pickup in another list ends one that lost its focus while the page had none', async () => {
    const [first, second] = [mountList(ABC), mountList(ABC)]
    await first.pickUp('a', 'ArrowDown')
    await settled()
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    first.row('a').blur()
    await settled()
    expect(first.hook.activeId()).toBe('a')
    hasFocus.mockRestore()
    await second.pickUp('b')
    expect(first.hook.activeId()).toBeNull()
    expect(first.shown()).toBe('abc')
    expect(first.said.at(-1)).toBe('cancelled Alice 1/3')
    await userEvent.keyboard('{Enter}')
    expect(second.said).toEqual(['picked Bob 2/3 keyboard', 'dropped Bob 2/3'])
  })

  it('`onReorder` takes the item out of the list: over, and the move is not announced', async () => {
    const list = mountList(ABC, { onReorder: (next) => list.items.set(next.filter((item) => item.id !== 'a')) })
    await list.pickUp('a', 'ArrowDown')
    expect(list.shown()).toBe('bc')
    expect(list.hook.activeId()).toBeNull()
    expect(list.said).toEqual(['picked Alice 1/3 keyboard'])
  })

  it.each([
    ['moves the focus', (list: ReturnType<typeof mountList>) => list.find('input').focus()],
    [
      'drops it',
      (list: ReturnType<typeof mountList>) =>
        list.row('a').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })),
    ],
  ])('the item is removed in the update that %s: nothing is announced about it', async (_what, end) => {
    const list = mountList(ABC)
    await list.pickUp('a', 'ArrowDown')
    batch(() => {
      list.items.set(ABC.slice(1))
      end(list)
    })
    await settled()
    expect(list.shown()).toBe('bc')
    expect(list.hook.activeId()).toBeNull()
    expect(list.orders).toEqual(['bac'])
    expect(list.said).toEqual(['picked Alice 1/3 keyboard', 'moved Alice 2/3'])
  })

  it.each([
    ['leaves the page', false],
    ['is made anew', true],
  ])('the row %s in a browser that does not tell about the focus then', async (_what, isMadeAnew) => {
    const stop = (e: Event) => e.stopImmediatePropagation()
    window.addEventListener('focusout', stop, true)
    try {
      const look = signal(0)
      const list = mountList(ABC, {}, (items, row) => () => items().flatMap((item) => (look() === 0 || isMadeAnew || item.id !== 'a' ? [row(item)] : [])))
      await list.pickUp('a', 'ArrowDown')
      await settled()
      look.set(1)
      await settled()
      expect(list.hook.activeId()).toBe(isMadeAnew ? 'a' : null)
      expect(list.order()).toBe(isMadeAnew ? 'bac' : 'abc')
      expect(document.activeElement).toBe(isMadeAnew ? list.row('a') : document.body)
    } finally {
      window.removeEventListener('focusout', stop, true)
    }
  })

  it('a list in an item of a list: each has its own pickup, with equal keys too', async () => {
    const inner = signal(['1', '2'])
    const outer = signal(['1', '2'])
    let hooks!: UseSortableResult[]
    const Nested = () => {
      const by = (id: string) => id
      const columns = useSortable<string>({ items: outer, by, onReorder: (next) => outer.set(next) })
      const cards = useSortable<string>({ items: inner, by, onReorder: (next) => inner.set(next) })
      hooks = [columns, cards]

      return (
        <ul ref={columns.containerRef}>
          <For each={outer} by={by}>
            {(column) => (
              <li ref={columns.itemRef(column)} data-column={column}>
                {column === '1' ? (
                  <ul ref={cards.containerRef}>
                    <For each={inner} by={by}>
                      {(card) => (
                        <li ref={cards.itemRef(card)} data-card={card}>
                          {card}
                        </li>
                      )}
                    </For>
                  </ul>
                ) : null}
              </li>
            )}
          </For>
        </ul>
      )
    }
    const { container, unmount } = mountInBrowser(<Nested />)
    unmounts.push(unmount)
    const active = () => hooks.map((hook) => hook.activeId())
    container.querySelector<HTMLElement>('[data-card="1"]')!.focus()
    await userEvent.keyboard('[Space]')
    expect(active()).toEqual([null, '1'])
    await userEvent.keyboard('{ArrowDown}')
    await userEvent.keyboard('[Space]')
    expect([outer(), inner()]).toEqual([['1', '2'], ['2', '1']])

    container.querySelector<HTMLElement>('[data-column="1"]')!.focus()
    await userEvent.keyboard('[Space]')
    expect(active()).toEqual(['1', null])
    await userEvent.keyboard('{ArrowDown}')
    container.querySelector<HTMLElement>('[data-card="2"]')!.focus()
    await settled()
    expect(active()).toEqual([null, null])
    expect(outer()).toEqual(['1', '2'])
  })

  it('unmounting ends it without a move and a message, and leaves no listener', async () => {
    const add = vi.spyOn(HTMLUListElement.prototype, 'addEventListener')
    const remove = vi.spyOn(HTMLUListElement.prototype, 'removeEventListener')
    const list = mountList(ABC)
    await list.pickUp('a', 'ArrowDown')
    list.unmount()
    unmounts = []
    await settled()
    expect(list.hook.activeId()).toBeNull()
    expect(list.orders).toEqual(['bac'])
    expect(list.said).toEqual(['picked Alice 1/3 keyboard', 'moved Alice 2/3'])
    const own = (calls: unknown[][]) => calls.map(([type]) => String(type)).filter((type) => /^(key|focus)/.test(type)).sort()
    expect(own(add.mock.calls)).toContain('focusout')
    expect(own(remove.mock.calls)).toEqual(own(add.mock.calls))
  })
})
