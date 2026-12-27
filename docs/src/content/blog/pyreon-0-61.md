---
title: "Pyreon 0.61: the page does what your code says"
description: "Pyreon 0.61 has almost no new names. A button calls the handler it has now, hydration corrects only what differs, a table leaves the field you type in alone, and a route shows what its loader did. What changed, and how to upgrade."
date: 2026-12-27
slug: pyreon-0-61
tags: [javascript, webdev, typescript, release]
cover: /blog/covers/pyreon-0-61.png
---

You write a note and press Save. Then you see that a word is missing, add it, and press Save again. Now there are two notes.

The code looks right:

```tsx
import { signal } from '@pyreon/reactivity'
import { createNote, updateNote } from './api'

function SaveButton(props: { onSave: () => void }) {
  return <button type="button" onClick={props.onSave}>Save</button>
}

export function NoteEditor() {
  const id = signal<string | undefined>(undefined)
  const text = signal('')

  const create = async () => id.set(await createNote(text()))
  const update = () => updateNote(id()!, text())

  return (
    <form>
      <textarea
        aria-label="Note"
        value={text()}
        onInput={(e) => text.set(e.currentTarget.value)}
      />
      <SaveButton onSave={id() ? update : create} />
    </form>
  )
}
```

In 0.60 the button kept the first handler it got, and never heard of `update`. In 0.61 it reads `props.onSave` when you press it, so the second click updates the note.

[Pyreon 0.60](/blog/pyreon-0-60) gave things one name. This release has almost no new names. It is about places like this button, where the code said one thing and the page did another. We went looking for them, and this is what we found.

## Every way to read a prop follows the prop

`{props.title}` was always live. These stood still, and follow now:

- a key or a type: `{props['data-id']}`, `{(props as CardProps).title}`
- another name: `const p = props`, and then `{p.title}`
- a `const` that only a callback reads: `const tag = props.tag`, and then `{items().filter((item) => item.tag === tag).length}`
- a component inside a call: `const Card = withFrame((props) => <h2>{props.title}</h2>)`
- a handler, as above

`<Switch>` also finds a `<Match>` that comes out of a `.map()` or a condition now. It used to show its fallback without a word.

## Hydration corrects the difference, and nothing else

A server cannot know everything about a visitor. Say one of them has a draft in the browser's storage. A small component above your text field returns a line about it, or nothing, so the server sends the form without that line. The visitor starts to type, and then your script arrives.

In 0.60 the field was built again below the new line, and the text was gone. In 0.61 the line appears, and the field stays the element it was, with its text and the focus. What fits stays, what is missing is added, and what does not belong is removed and reported.

Styles follow the same rule. A panel with `style={isOpen() ? undefined : 'display: none'}` that the server sent closed and the browser wants open used to stay hidden. It is visible now, and so is an animated element.

And a value from `useStorage`, or from a hook that asks the browser, such as `useOnline`, is no longer reported as a mismatch. Nobody made a mistake there.

## What a hook started ends with its component

This button asks first, and connects when the answer is yes:

```tsx
import { useWebSocket } from '@pyreon/hooks'
import { askForConsent } from './consent'

export function LivePrices() {
  const socket = useWebSocket('wss://example.com/prices', { autoConnect: false })

  const start = async () => {
    if (await askForConsent()) socket.connect()
  }

  return (
    <button type="button" onClick={start}>
      {socket.lastMessage() ?? 'Show live prices'}
    </button>
  )
}
```

Somebody presses the button, leaves the page, and the answer comes after that. In 0.60 the connection opened anyway, and nothing was left to close it. Now a hook starts nothing once its component is gone: no socket, no recording, no speech, and the same goes for eight more hooks. If something should go on, call its hook in your top component.

## A table you can type in

One column of your table holds an `<input>` for a note. You write next to one order while another order comes in. In 0.60 the table made its cells again, and the field lost its text and the focus. In 0.61 new data, a filter or a sort renders the cells of the rows that come or change, and no others. A filter field in a header stays, too.

## A route shows what its loader did

A loader that returned nothing used to count as one that failed, and the visitor saw the error page. A refresh that failed took the data off a page that was fine. Now the route goes by what happened:

- **It worked:** the page, also when the loader returned nothing.
- **It failed:** the `errorComponent`. When a refresh fails, the page keeps its data, and `router.revalidate()` rejects, so your code hears of it.
- **It still runs:** the `pendingComponent`, on the first page of an app.

In an app without a server, the loaders of that page now run by themselves. And `useHead()` works everywhere below the router, without a `<HeadProvider>`:

```tsx
import { useHead } from '@pyreon/head'
import { useLoaderData } from '@pyreon/router'

export function OrderPage() {
  const order = useLoaderData<{ number: number }>()
  useHead(() => ({ title: `Order ${order().number}` }))

  return <h1>Order {order().number}</h1>
}
```

## Plain Mode reads like the JavaScript it looks like

Plain Mode, still experimental, is Pyreon without the call parentheses. Three things in this component did not work in 0.60:

```tsx
'use plain'
import { state } from '@pyreon/core/plain'
import { createId } from './ids'

type FieldProps = { as?: 'div' | 'li'; label: string; id?: string }

export function Field({ as: Tag = 'div', label, id = createId() }: FieldProps) {
  const clear = () => { value = '' }
  let value = state('')

  return (
    <Tag>
      <label for={id}>{label}</label>
      <input
        id={id}
        value={value}
        onInput={(e) => { value = e.currentTarget.value }}
      />
      <button type="button" onClick={clear}>Clear</button>
    </Tag>
  )
}
```

A prop can be the tag. A default is made once; the label and its input used to get two different ids. And `clear` may stand above the state it writes.

## Stores you can put anything in

A getter in a store follows what it reads:

```ts
import { createStore } from '@pyreon/reactivity'

export const cart = createStore({
  items: [] as { name: string; price: number }[],
  get total() {
    return this.items.reduce((sum, item) => sum + item.price, 0)
  },
})
```

`cart.total` used to stay at its first value. A frozen object can be part of a store now, too. And if you come from Solid, `setState('items', [...state.items, todo])` works in `@pyreon/solid-compat` as often as you like. It used to end in an error by the second object.

## iOS and Android

Our native output is still marked experimental. In 0.61 `effect()` has the same rule there as on the web: it runs again when something changes that it reads while it runs, also inside a function it calls, and not for a value it only reads later, in a timer or after an `await`.

## Builds

`vercelAdapter()` deploys the files of this build and none of an earlier one. `vite build --watch` finishes a build before it starts the next. A package of your workspace that exports its source is read from it everywhere, on the server too. And `@pyreon/sync` brings its own IndexedDB storage instead of `y-indexeddb`. What is stored already loads as before.

## What it costs

All of this takes some code. The small production builds from the post about 0.60, gzipped:

| | 0.60.1 | 0.61.1 |
| --- | ---: | ---: |
| an app that mounts | 16,447 B | 16,637 B |
| an app that hydrates | 22,930 B | 23,897 B |
| a small Zero app, what its first page loads | 37,720 B | 38,015 B |
| a counter in React mode | 24,733 B | 24,957 B |

Hydration does more than before, so an app that hydrates grows most, by 4%. Everything else we measured grows by about 1%, the other compat layers and the table app of our [benchmark](https://pyreon.dev/docs/benchmarks) included. There are no new speed numbers: we have not run the comparison with other frameworks again since 0.60.

## How to upgrade

```bash
npx @pyreon/cli@latest upgrade --to 0.61.1 --exact          # shows the plan
npx @pyreon/cli@latest upgrade --to 0.61.1 --exact --write  # does it
npm update                                                  # or bun install, pnpm install, yarn install
```

Already on 0.61.0? Take 0.61.1 too. In 0.61.0, a `<For each={state.items}>` in Solid mode kept the old rows when `setState` put another list in their place.

The [upgrade guide](https://pyreon.dev/docs/upgrading-to-v1#upgrading-from-060-to-061) names every change that needs you. The ones most apps should look at:

1. **Props that move now.** If you kept a first value on purpose, read the prop into a `let`.
2. **Loaders.** `router.revalidate()` can reject. A page with a loader is built when its data is there, so a loading state inside it moves to the `pendingComponent`.
3. **Tests of a route with a loader** wait for `await router.isReady()`.
4. **An element that your own script fills** before the page is hydrated is emptied, if your component renders it empty. Fill it in `onMount`.

If your code says one thing and the page still does another, [tell us](https://github.com/pyreon/pyreon/issues). That is the kind of bug this release was made of.
