---
title: "Drag and drop that works with a keyboard, a screen reader and touch"
description: "Build sortable lists and kanban boards people can reorder without a mouse: keyboard pickup, announcements, and the non-drag alternative WCAG 2.5.7 needs."
date: 2027-01-10
slug: accessible-drag-and-drop-keyboard-touch
tags: [accessibility, javascript, draganddrop, webdev]
cover: /blog/covers/accessible-drag-and-drop-keyboard-touch.png
---

Drag and drop is usable by everyone only when it has three ways in: a pointer drag for mouse and touch, a keyboard mode (focus an item, pick it up, move it with the arrow keys, drop or cancel), and a plain single-click alternative such as "Move up" buttons or a "Move to" menu. Every move is announced to screen readers with the item's name and its new position. The third way is not optional polish: WCAG 2.2 success criterion 2.5.7 (Dragging Movements, level AA) requires that anything done by dragging can also be done with a single pointer without dragging, for people who cannot hold a press while moving. This post builds a sortable list and a kanban board with `@pyreon/dnd`, which provides the first two ways, and adds the third.

## What does each input method need?

| Input | What the user does | Who provides it here |
| --- | --- | --- |
| Mouse | Press, drag, release; the list scrolls near its edges | `useSortable` (pointer drag, auto-scroll, closest-edge drop) |
| Keyboard | Tab to an item, Space or Enter to pick up, arrows to move, Space or Enter to drop, Escape to cancel | `useSortable` |
| Keyboard, direct | Alt+ArrowUp / Alt+ArrowDown moves the focused item one place | `useSortable` |
| Screen reader | Hears "Picked up…", "Moved … to position 2 of 3", "Dropped…", "Reorder cancelled…" | `useSortable`, through `announce()` from `@pyreon/a11y` |
| Single pointer, no drag (WCAG 2.5.7) | Clicks "Move up" or chooses a column from a menu | You |
| Touch | A drag where the browser supports native drag and drop on touch, plus the buttons | Both; test on your target devices |

`@pyreon/dnd` wraps Atlassian's Pragmatic drag and drop, which drives the browser's native drag and drop. That is why the single-pointer alternative matters for touch as well: how a touch drag starts (usually a long press) and whether it is available depends on the browser, while a button works everywhere.

## A sortable list with all three ways

```tsx
import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { announce } from '@pyreon/a11y'
import { useSortable } from '@pyreon/dnd'

type Task = { id: string; title: string }

export function Priorities() {
  const tasks = signal<Task[]>([
    { id: 't1', title: 'Fix login timeout' },
    { id: 't2', title: 'Write release notes' },
    { id: 't3', title: 'Review pricing page' },
  ])

  const { containerRef, itemRef, itemHandleRef, isActive, isOverKey, overEdge } = useSortable({
    items: tasks,
    by: (t) => t.id,
    label: (t) => t.title, // announced instead of the raw id
    onReorder: (next) => tasks.set(next),
  })

  // The single-pointer alternative: one click moves one place.
  const move = (id: string, step: number, button: HTMLButtonElement) => {
    const list = [...tasks()]
    const from = list.findIndex((t) => t.id === id)
    const to = from + step
    if (from < 0 || to < 0 || to >= list.length) return
    const [task] = list.splice(from, 1)
    list.splice(to, 0, task!)
    tasks.set(list)
    announce(`Moved ${task!.title} to position ${to + 1} of ${list.length}`)
    // Reordering moves DOM nodes, which can drop focus; put it back.
    requestAnimationFrame(() => {
      const target = button.disabled
        ? button.parentElement?.querySelector<HTMLButtonElement>('button:not([disabled])')
        : button
      target?.focus()
    })
  }

  const isFirst = (id: string) => tasks()[0]?.id === id
  const isLast = (id: string) => tasks()[tasks().length - 1]?.id === id

  return (
    <ul ref={containerRef} aria-label="Priorities" class="sortable">
      <For each={tasks()} by={(t) => t.id}>
        {(t) => (
          <li
            ref={itemRef(t.id)}
            class={isActive(t.id) ? 'row row--dragging' : 'row'}
            data-edge={isOverKey(t.id) ? overEdge() : undefined}
          >
            <span ref={itemHandleRef(t.id)} class="grip" aria-hidden="true">
              ⠿
            </span>
            <span class="title">{t.title}</span>
            <button
              type="button"
              aria-label={`Move ${t.title} up`}
              disabled={isFirst(t.id)}
              onClick={(e) => move(t.id, -1, e.currentTarget)}
            >
              ↑
            </button>
            <button
              type="button"
              aria-label={`Move ${t.title} down`}
              disabled={isLast(t.id)}
              onClick={(e) => move(t.id, 1, e.currentTarget)}
            >
              ↓
            </button>
          </li>
        )}
      </For>
    </ul>
  )
}
```

What the hook adds to each row through `itemRef`: `role="listitem"`, `aria-roledescription="sortable item"`, `tabindex="0"` if you did not set one, and a visually hidden instructions node linked with `aria-describedby`, so a screen-reader user who lands on an item hears how to move it. Style `[data-edge="top"]` and `[data-edge="bottom"]` to draw the insertion line.

Three details in the example matter more than they look:

- **The grip is the drag handle.** `itemHandleRef` limits pointer drags to the grip, so a press on the rest of the row (to select its text, or a long press on a touch screen) does not start a drag.
- **Buttons inside items keep their own keys.** Keyboard pickup starts only when Space or Enter is pressed on the item itself, so the Move buttons still click normally.
- **`label` names the item.** Without it, announcements fall back to the key: "Picked up t2" or "Picked up 41f3…".

## How does the keyboard mode behave?

Focus an item and press Space or Enter: the item is picked up and the screen reader hears its name, its position ("Current position 2 of 3") and the instructions. ArrowUp and ArrowDown move it one place per press, each announced. Space or Enter drops it there. Escape puts it back where it started and says so. For a horizontal list (`axis: 'horizontal'`) the arrows are Left and Right. After every move, focus is restored to the moved item, so the next arrow press keeps working.

Alt+ArrowUp and Alt+ArrowDown move the focused item directly without a pickup, for people who reorder often.

## A kanban board with a non-drag "Move to" menu

Lists that share a `groupId` accept drops from each other. The source list removes the card in `onCrossListDrop`; the destination inserts it in `onCrossListReceive`. Each card also gets a select, so a card can change columns with two clicks or the keyboard:

```tsx
import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import type { Signal } from '@pyreon/reactivity'
import { announce } from '@pyreon/a11y'
import { useSortable } from '@pyreon/dnd'

type Card = { id: string; title: string }
type ColumnId = 'todo' | 'doing' | 'done'

const NAMES: Record<ColumnId, string> = { todo: 'To do', doing: 'Doing', done: 'Done' }

function Column(props: {
  id: ColumnId
  cards: Signal<Card[]>
  moveTo: (card: Card, from: ColumnId, to: ColumnId) => void
}) {
  const { containerRef, itemRef, isActive } = useSortable<Card>({
    items: props.cards,
    by: (c) => c.id,
    label: (c) => c.title,
    groupId: 'board',
    onReorder: (next) => props.cards.set(next),
    onCrossListDrop: (card) => props.cards.update((list) => list.filter((c) => c.id !== card.id)),
    onCrossListReceive: (card, index) =>
      props.cards.update((list) => [...list.slice(0, index), card, ...list.slice(index)]),
  })

  return (
    <section class="column" aria-labelledby={`col-${props.id}`}>
      <h3 id={`col-${props.id}`}>{NAMES[props.id]}</h3>
      <ul ref={containerRef}>
        <For each={props.cards()} by={(c) => c.id}>
          {(card) => (
            <li ref={itemRef(card.id)} class={isActive(card.id) ? 'card card--dragging' : 'card'}>
              {card.title}
              <select
                aria-label={`Move ${card.title} to`}
                value={props.id}
                onChange={(e) => props.moveTo(card, props.id, e.currentTarget.value as ColumnId)}
              >
                <option value="todo">To do</option>
                <option value="doing">Doing</option>
                <option value="done">Done</option>
              </select>
            </li>
          )}
        </For>
      </ul>
    </section>
  )
}

export function Board() {
  const columns: Record<ColumnId, Signal<Card[]>> = {
    todo: signal([{ id: 'a', title: 'Write docs' }]),
    doing: signal([{ id: 'b', title: 'Ship dnd' }]),
    done: signal<Card[]>([]),
  }

  const moveTo = (card: Card, from: ColumnId, to: ColumnId) => {
    if (from === to) return
    columns[from].update((list) => list.filter((c) => c.id !== card.id))
    columns[to].update((list) => [...list, card])
    announce(`Moved ${card.title} to ${NAMES[to]}`)
  }

  return (
    <div class="board">
      <Column id="todo" cards={columns.todo} moveTo={moveTo} />
      <Column id="doing" cards={columns.doing} moveTo={moveTo} />
      <Column id="done" cards={columns.done} moveTo={moveTo} />
    </div>
  )
}
```

Keyboard pickup moves a card within its column; moving between columns without a pointer goes through the menu. That split is common in accessible boards, and it is the part you would otherwise forget.

## Common mistakes and their symptoms

| Mistake | Symptom |
| --- | --- |
| `by` in `useSortable` differs from `<For by>` or `itemRef(key)` | Drops land in the wrong place, or the list tears after a reorder. |
| Mutating the array in `onReorder` instead of setting the new one | The list does not change on screen; `onReorder` hands you a new array to commit. |
| `activeId() === item.id` in every row | Works, but every row re-evaluates on each change; `isActive(id)` and `isOverKey(id)` notify only the two rows involved. |
| No `label` | Screen readers announce internal ids. |
| Whole row draggable | Pressing on the row's text to select it, or long-pressing it on a touch screen, starts a drag; use a grip with `itemHandleRef`. |
| Drag is the only way to move | Fails WCAG 2.5.7 and leaves people who cannot drag with no way to reorder. |
| Moving items with buttons without restoring focus | After a click, focus can fall to the page and the next Tab starts from the top. |
| Dropping on another column's background | Not a mistake: the card is appended at the end (`targetIndex` equals the list length). |

## Checklist

- [ ] Pointer drag with a grip handle; the list auto-scrolls while dragging.
- [ ] Keyboard pickup, move, drop and cancel work on every item.
- [ ] Every move is announced with the item's name and position.
- [ ] A single-pointer alternative exists for every drag (buttons or a "Move to" menu).
- [ ] Focus stays on the moved item or its control after every move.
- [ ] One stable key is used by `useSortable`, `itemRef` and `<For by>`.
- [ ] Tested with a real screen reader and on the touch devices you support.

Free-form dragging (`useDraggable`, `useDroppable`), file drops and drag monitors are on the [dnd docs page](https://pyreon.dev/docs/dnd); the announcement helpers on the [a11y docs page](https://pyreon.dev/docs/a11y). Try it in a project: `npm create @pyreon/zero@latest`.
