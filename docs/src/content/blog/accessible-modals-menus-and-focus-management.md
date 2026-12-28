---
title: "Accessible modals and menus: focus trap, focus return, Escape, inert background"
description: "Build a modal and a menu button that work by keyboard and screen reader: initial focus, focus trap, Escape, focus return, inert background, announcements."
date: 2026-12-29
slug: accessible-modals-menus-and-focus-management
tags: [accessibility, javascript, a11y, webdev]
cover: /blog/covers/accessible-modals-menus-and-focus-management.png
---

An accessible modal does six things: moves focus into itself when it opens, keeps Tab inside while open, closes on Escape, makes everything behind it unreachable (for the mouse, the keyboard and the screen reader), returns focus to the control that opened it, and tells screen-reader users the outcome of whatever it did. A menu button does a smaller set: arrow keys move between items, Escape closes and returns focus, Tab closes and moves on, a click outside closes. The shortest correct route for a modal today is the native `<dialog>` element opened with `showModal()`, which gives you most of the list. Below: what it covers, the two things it leaves to you, a complete menu button, and the hooks for when you cannot use `<dialog>`. Examples use `@pyreon/hooks` and `@pyreon/a11y`; the behaviours are plain web platform.

## What does `<dialog>` with `showModal()` give you?

| Requirement | Native `showModal()` | You do it |
| --- | --- | --- |
| Rendered above everything | yes (top layer) | |
| Background inert to mouse, keyboard and screen readers | yes | |
| Focus moves into the dialog | yes | pick the right element for a destructive action |
| Escape closes | yes (a `cancel` event, then `close`) | keep your open/closed state in sync |
| Focus returns to the opener on close | the HTML spec restores the previously focused element | check it in the browsers you support |
| Page behind does not scroll | **no** | lock scroll |
| Outcome announced | no | live region |

The two gaps are where the bugs are:

- **State drift on Escape.** If your component tracks `open` in a signal and only flips it in your own Close handler, Escape closes the element while your state still says open. Symptom: after pressing Escape, the Open button needs two clicks (the first "closes" what is already closed). Listen for the dialog's `close` event, which fires for Escape, `form method="dialog"` and `close()` alike. `useDialog` from `@pyreon/hooks` does that.
- **The page scrolls under the modal.** Scrolling with the mouse wheel or a touchpad over the backdrop scrolls the page behind. Lock it while open and release it on every close path.

## A confirmation dialog, complete

```tsx
import { createRef } from '@pyreon/core'
import { announce, createA11yId } from '@pyreon/a11y'
import { useDialog, useScrollLock } from '@pyreon/hooks'

export function DeleteProject(props: { name: string; onDelete: () => Promise<void> }) {
  const titleId = createA11yId('delete-title')
  const descId = createA11yId('delete-desc')
  const cancel = createRef<HTMLButtonElement>()
  const scroll = useScrollLock()
  // onClose runs on every close path: Escape, dialog.close(), a dialog form.
  const dialog = useDialog({ onClose: () => scroll.unlock() })

  const open = () => {
    scroll.lock()
    dialog.showModal()
    cancel.current?.focus() // land on the safe choice
  }

  const confirm = async () => {
    await props.onDelete()
    dialog.close()
    announce(`${props.name} deleted`)
  }

  return (
    <>
      <button type="button" onClick={open}>
        Delete project
      </button>
      <dialog ref={dialog.ref} role="alertdialog" aria-labelledby={titleId} aria-describedby={descId}>
        <h2 id={titleId}>Delete {props.name}?</h2>
        <p id={descId}>This removes the project and its files for everyone on the team.</p>
        <button ref={cancel} type="button" onClick={() => dialog.close()}>
          Cancel
        </button>
        <button type="button" onClick={confirm}>
          Delete
        </button>
      </dialog>
    </>
  )
}
```

The decisions in it:

- **`role="alertdialog"`** because the dialog interrupts with a question the user must answer; screen readers announce it more urgently than a plain dialog. A settings or form dialog keeps the default `dialog` role.
- **`aria-labelledby` and `aria-describedby`** so the title and the consequence are read when focus enters. `createA11yId` generates ids that match between server render and hydration; hard-coded ids collide when the component appears twice.
- **Focus on Cancel**, not on Delete. An accidental Enter then does nothing destructive.
- **`announce()` after closing.** Otherwise a screen-reader user hears focus return to the page and nothing about whether the delete happened. Use `{ politeness: 'assertive' }` only for errors.

`useScrollLock` is one shared, counted page lock, so stacked overlays release it only when all have closed.

## When should a "menu" not be a menu?

ARIA `role="menu"` is for application-style command menus: Edit, Duplicate, Delete. It tells screen readers to switch to an interaction mode where arrow keys move between items and normal reading shortcuts stop working. A site's navigation dropdown full of links is not that. For navigation, use a **disclosure**: a `<button aria-expanded>` that shows and hides a plain list of links, with Tab moving through them as usual. Choosing `menu` for links forces users into a keyboard model they do not expect, and you then owe them the full menu keyboard contract below.

## A menu button, complete

The WAI-ARIA menu button pattern: Enter, Space or ArrowDown on the button opens the menu with the first item focused, ArrowUp opens it on the last; inside, arrows move (wrapping), Home and End jump, Enter or Space runs the item, Escape closes and returns focus to the button, Tab closes and lets focus move on.

```tsx
import { For, elementRef } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { createA11yId } from '@pyreon/a11y'
import { useClickOutside } from '@pyreon/hooks'

export type MenuAction = { id: string; label: string; run: () => void }

export function ActionsMenu(props: { label: string; items: MenuAction[] }) {
  const buttonId = createA11yId('menu-button')
  const menuId = createA11yId('menu')
  const open = signal(false)
  const active = signal(0)
  const root = elementRef<HTMLDivElement>()
  const button = elementRef<HTMLButtonElement>()
  const menu = elementRef<HTMLUListElement>()

  const focusItem = (index: number) => {
    active.set(index)
    menu()?.querySelectorAll<HTMLElement>('[role="menuitem"]')[index]?.focus()
  }
  const openAt = (index: number) => {
    open.set(true)
    focusItem(index)
  }
  const close = (returnFocus: boolean) => {
    open.set(false)
    if (returnFocus) button()?.focus()
  }
  const runItem = (item: MenuAction | undefined) => {
    if (!item) return
    close(true)
    item.run()
  }

  useClickOutside(root, () => {
    if (open()) close(false)
  })

  const onButtonKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      openAt(0)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      openAt(props.items.length - 1)
    }
  }

  const onMenuKeyDown = (e: KeyboardEvent) => {
    const last = props.items.length - 1
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        focusItem(active() === last ? 0 : active() + 1)
        break
      case 'ArrowUp':
        e.preventDefault()
        focusItem(active() === 0 ? last : active() - 1)
        break
      case 'Home':
        e.preventDefault()
        focusItem(0)
        break
      case 'End':
        e.preventDefault()
        focusItem(last)
        break
      case 'Enter':
      case ' ':
        e.preventDefault()
        runItem(props.items[active()])
        break
      case 'Escape':
        e.preventDefault()
        close(true)
        break
      case 'Tab':
        close(false)
        break
    }
  }

  return (
    <div ref={root} class="menu">
      <button
        ref={button}
        id={buttonId}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open()}
        aria-controls={menuId}
        onClick={() => (open() ? close(true) : openAt(0))}
        onKeyDown={onButtonKeyDown}
      >
        {props.label}
      </button>
      <ul
        ref={menu}
        id={menuId}
        role="menu"
        aria-labelledby={buttonId}
        hidden={!open()}
        onKeyDown={onMenuKeyDown}
      >
        <For each={props.items} by={(item) => item.id}>
          {(item) => (
            <li role="menuitem" tabIndex={-1} onClick={() => runItem(item)}>
              {item.label}
            </li>
          )}
        </For>
      </ul>
    </div>
  )
}
```

Notes on the choices:

- **The list stays in the DOM and toggles `hidden`**, so `aria-controls` always points at a real element and the items exist the moment `open` flips, ready to receive focus.
- **Items have `tabIndex={-1}`**: the menu is one Tab stop; arrows move within it.
- **The button's click handles Enter and Space natively.** Only the arrow keys need a key handler on the button.
- **`aria-expanded={open()}`** renders `"true"` or `"false"`: Pyreon serialises boolean `aria-*` values as strings, which assistive technology needs.
- **Close before running the item** and return focus to the button, so a dialog the item opens restores focus somewhere sensible.
- **`useClickOutside`** listens for `pointerdown`, one event per press for mouse, touch and pen; listening for both `mousedown` and `touchstart` runs a toggle twice per tap and reopens the menu.

## What if you cannot use `<dialog>`?

A design-system side sheet or a dialog inside a container you do not control: build the modal contract from parts. `@pyreon/hooks` has one hook per requirement, each SSR-safe and cleaned up on unmount:

| Requirement | Hook | Detail that matters |
| --- | --- | --- |
| Move focus in, keep Tab inside | `useFocusTrap(getEl, { enabled, initialFocus })` | `initialFocus: true` focuses `[data-autofocus]` or the first tabbable; it defaults to no move, so set it. |
| Return focus on close | `useFocusReturn(() => open())` | Captures the focused element when `open` turns true and restores it when it turns false. |
| Inert background | `useInertOthers(getEl)` | Sets the native `inert` attribute on everything outside the dialog, restores the exact prior state, and skips `aria-live` regions so `announce()` keeps working. |
| No page scroll | `useScrollLock()` | Shared, counted lock. |
| Escape, click outside | `useHotkey('escape', …)` / `useClickOutside` | Escape should also work while a field inside has focus. |

Add `role="dialog"`, `aria-modal="true"` and a label. `aria-modal` only tells assistive technology the background is out of reach; `inert` is what makes it true for keyboard users.

## Checklist

- [ ] Modals use `<dialog>` + `showModal()` where possible.
- [ ] Open/closed state follows the dialog's `close` event, not only your button.
- [ ] Page scroll is locked while a modal is open and released on every close path.
- [ ] Initial focus lands on the safe action for destructive confirmations.
- [ ] The dialog has an accessible name (`aria-labelledby`) and description where useful.
- [ ] Focus returns to the opener on close.
- [ ] The result of the action is announced.
- [ ] Link dropdowns are disclosures; only command lists use `role="menu"`, with the full keyboard contract.
- [ ] Click outside is handled with `pointerdown`, once per press.

The live-region helpers are documented on the [a11y docs page](https://pyreon.dev/docs/a11y), and what Pyreon's UI packages handle out of the box is on the [accessibility overview](https://pyreon.dev/docs/accessibility). Scaffold a project to try them: `npm create @pyreon/zero@latest`.
