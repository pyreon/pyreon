---
title: "Keyboard shortcuts in a web app: scopes, inputs, browser conflicts and accessibility"
description: "Add keyboard shortcuts that respect text fields, stay out of the browser's way, switch with UI context, show up in a help dialog, and meet WCAG 2.1.4."
date: 2026-12-27
slug: keyboard-shortcuts-in-a-web-app
tags: [javascript, accessibility, keyboard, webdev]
cover: /blog/covers/keyboard-shortcuts-in-a-web-app.png
---

Good keyboard shortcuts come down to five decisions: one registry instead of scattered `keydown` listeners, scopes so a shortcut fires only in the UI context it belongs to, silence while the user types, combos the browser does not own, and a way for users to find them and turn the single-key ones off. This post builds that with `@pyreon/hotkeys`; the failure modes and the WCAG rule apply to any web app.

## Why not `window.addEventListener('keydown', …)`?

Because the obvious handler is wrong in ways you only hear about from users:

```ts
// The handler most apps start with
window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') save()
})
```

- **It throws for some users.** Chrome fires synthetic `keydown` events without a `key` when autofill fills a saved value, so `e.key.toLowerCase()` throws `Cannot read properties of undefined` on every page with a saved password.
- **It fires while composing text.** With an IME (Japanese, Chinese, Korean input), the keystrokes that build a character still arrive as `keydown`. A single-letter shortcut fires in the middle of someone typing their name. Check `e.isComposing` and `e.key === 'Process'`.
- **`alt+` shortcuts never match on a Mac.** Option types a character there: Option+S produces `e.key === 'ß'`. Fall back to the physical key in `e.code` (`KeyS`) when Alt is held.
- **It never goes away.** A listener added in a component outlives the component unless you remove it, and a stale handler keeps firing against a view that no longer exists.
- **It fires in text fields.** A shortcut on `e` archives an email while someone types "hello" in the search box.

`@pyreon/hotkeys` handles all five: it skips key-less and composing events, uses the physical key for Alt combos, unregisters with the component, and suppresses shortcuts while an `<input>`, `<textarea>`, `<select>` or `contentEditable` has focus. If you roll your own, copy those five checks.

## A complete example: shortcuts, a help dialog and an off switch

```tsx
import { For, Show, createRef } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import {
  formatCombo,
  getRegisteredHotkeys,
  parseShortcut,
  useHotkey,
  useHotkeyScope,
} from '@pyreon/hotkeys'

// One row of getRegisteredHotkeys(): { shortcut, scope, description? }
type ShortcutInfo = ReturnType<typeof getRegisteredHotkeys>[number]

// A user setting. Persist it however you persist preferences.
export const characterKeys = signal(true)

// formatCombo understands one combo; show sequences ("g i") as written.
const label = (shortcut: string) =>
  shortcut.includes(' ') ? shortcut : formatCombo(parseShortcut(shortcut))

function ShortcutHelp(props: { entries: ShortcutInfo[]; onClose: () => void }) {
  useHotkeyScope('help') // active while this dialog is mounted
  useHotkey('escape', () => props.onClose(), { scope: 'help', enableOnInputs: true })

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="kbd-title" class="help">
      <h2 id="kbd-title">Keyboard shortcuts</h2>
      <table>
        <tbody>
          <For each={props.entries} by={(h) => `${h.scope}:${h.shortcut}`}>
            {(h) => (
              <tr>
                <td>
                  <kbd>{label(h.shortcut)}</kbd>
                </td>
                <td>{h.description}</td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <button type="button" onClick={() => props.onClose()}>
        Close
      </button>
    </div>
  )
}

export function Inbox(props: {
  onArchive: () => void
  onCompose: () => void
  onGoTo: (path: string) => void
}) {
  const search = createRef<HTMLInputElement>()
  const helpOpen = signal(false)
  const entries = signal<ShortcutInfo[]>([])
  const charKeysOn = () => characterKeys()

  const openHelp = () => {
    entries.set(getRegisteredHotkeys().filter((h) => h.description))
    helpOpen.set(true)
  }

  useHotkey('mod+k', () => search.current?.focus(), { description: 'Search mail' })
  useHotkey('?', openHelp, { description: 'Show keyboard shortcuts', enabled: charKeysOn })
  useHotkey('c', () => props.onCompose(), { description: 'Compose', enabled: charKeysOn })
  useHotkey('e', () => props.onArchive(), {
    description: 'Archive selected',
    enabled: charKeysOn,
    ignoreRepeat: true,
  })
  useHotkey('g i', () => props.onGoTo('/inbox'), { description: 'Go to inbox', enabled: charKeysOn })
  useHotkey('g s', () => props.onGoTo('/sent'), { description: 'Go to sent', enabled: charKeysOn })

  return (
    <main>
      <input ref={search} type="search" aria-label="Search mail" />
      <button type="button" onClick={() => props.onCompose()} aria-keyshortcuts="C">
        Compose
      </button>
      <button type="button" onClick={openHelp}>
        Keyboard shortcuts
      </button>
      <label>
        <input
          type="checkbox"
          checked={characterKeys()}
          onChange={(e) => characterKeys.set(e.currentTarget.checked)}
        />
        Single-key shortcuts
      </label>
      <Show when={() => helpOpen()}>
        <ShortcutHelp entries={entries()} onClose={() => helpOpen.set(false)} />
      </Show>
    </main>
  )
}
```

Everything registered with `useHotkey` unregisters when its component unmounts; there is no cleanup code to forget. The help panel is kept minimal here; as a real modal it also needs to move focus in and return it on close.

## How do scopes work, and when do two handlers fire?

A scope is a string. A shortcut with `{ scope: 'help' }` fires only while that scope is active, and `useHotkeyScope('help')` activates it for as long as the calling component is mounted. Because `<ShortcutHelp>` sits inside `<Show>`, opening the dialog turns the `help` scope on and closing it turns it off. `'global'` is always active and is the default.

Activation is reference-counted: two mounted panels that both activate `'editor'` keep it on until both unmount.

The rule that catches people: **if the same combo is registered in two active scopes, both handlers fire**, in registration order. That is deliberate layering. If Escape clears a selection in the `editor` scope and closes a modal in the `modal` scope, pressing it with both active does both. When you want only the innermost to act, give the outer one an `enabled: () => !modalOpen()` gate.

The same combo registered twice in the **same** scope is a bug, and `getHotkeyConflicts()` reports it, including aliased spellings (`ctrl+s` and `control+s`, or `mod+s` and `ctrl+s` off a Mac). Assert that it returns an empty array in a test that mounts your app shell.

A shortcut that does nothing is most often a scoped shortcut whose scope nobody activated. The registration exists; dispatch skips it.

## Which combos should you avoid?

| Combo | Why | Do instead |
| --- | --- | --- |
| Ctrl/Cmd + N, T, W | Chrome does not let a page intercept them | Pick another combo |
| Ctrl/Cmd + S, P, F, D | The browser owns them, but you can prevent the default | Fine if your app has its own save/print/find; `@pyreon/hotkeys` calls `preventDefault()` by default |
| Ctrl/Cmd + A, C, V, Z inside text | Users expect the native behaviour | Scope them to non-text UI, or pass `{ preventDefault: false }` |
| Single letters, `?`, `/` | Screen readers in browse mode use letters to navigate, and WCAG 2.1.4 applies (below) | Offer an off switch, or a modifier |
| `shift+?` | `?` already implies Shift on the layouts that need it | Bind `'?'` |
| Alt + letter on macOS without physical-key fallback | Option types a character | Use a library that falls back to `e.code` |

`mod` is ⌘ on macOS and Ctrl elsewhere, so `mod+k` is one registration for both. Matching is exact on modifiers: `mod+s` does not fire for ⌘⇧S, so `mod+s` and `mod+shift+s` can coexist. The one exception is single symbol keys like `?`, where Shift is ignored because the character already encodes it.

## How do you keep shortcuts out of text fields, except Escape?

Input filtering is on by default. Opt a shortcut back in with `enableOnInputs: true` (Escape to close a dialog that has a focused field) or with a list of field kinds, such as `enableOnInputs: ['input']`, which fires in text inputs but not in textareas, selects or contenteditables.

## How do users find the shortcuts?

- **A help dialog on `?`.** `getRegisteredHotkeys()` returns every registered shortcut with its `scope` and `description`. It is a snapshot, not a signal, so read it when the dialog opens, as `openHelp` does. On the server it returns an empty list, so a server-rendered shortcut page needs a static list.
- **Hints next to the controls.** `formatCombo(parseShortcut('mod+k'))` renders `⌘+K` on a Mac and `Ctrl+K` elsewhere. Show it in tooltips and menus.
- **`aria-keyshortcuts` on the control the shortcut activates**, so screen readers can announce it. Use the key names from the ARIA spec (`Control+K`, `C`).

A command palette is the other common discovery surface; it can run the same handlers through `trigger('mod+s')`, which respects scopes and `enabled` gates.

## What does WCAG require for single-key shortcuts?

Success criterion **2.1.4 Character Key Shortcuts** (Level A) covers any shortcut made only of letters, numbers, punctuation or symbols, with no modifier. At least one of these must be true: the user can turn it off, the user can remap it, or it is active only while the relevant component has focus. The reason is practical: speech-input users say words, and every letter in them can trigger a shortcut.

The example meets it with an off switch: every single-character shortcut has `enabled: charKeysOn`, which `@pyreon/hotkeys` re-evaluates on each keystroke, so flipping the checkbox takes effect at once without re-registering. `mod+k` and Escape are not character-key shortcuts, so they stay on. The alternative, "only while focused", is the `target` option: with `const panel = elementRef<HTMLDivElement>()` from `@pyreon/core` on the panel (`<div ref={panel}>`), `useHotkey('e', archive, { target: panel })` listens on that element instead of `window`, so it fires only while focus is inside it.

## Checklist

- [ ] One registry, no stray `keydown` listeners; shortcuts unregister with their component.
- [ ] Every shortcut has a `description` (or is deliberately hidden).
- [ ] Context-specific shortcuts use a scope, and the owning component activates it.
- [ ] `getHotkeyConflicts()` is empty in a test.
- [ ] Shortcuts stay quiet in text fields; Escape opts back in.
- [ ] No Ctrl/Cmd + N, T or W; native text shortcuts are left alone.
- [ ] Single-character shortcuts can be turned off (WCAG 2.1.4).
- [ ] A `?` help dialog and visible hints show what exists.
- [ ] Held keys do not repeat one-shot actions (`ignoreRepeat: true`).

The full option list, sequences, key-up handlers and element-scoped shortcuts are on the [hotkeys docs page](https://pyreon.dev/docs/hotkeys). Try it in a new project: `npm create @pyreon/zero@latest`.
