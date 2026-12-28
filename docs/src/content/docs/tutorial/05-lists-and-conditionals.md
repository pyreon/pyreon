---
title: "5. Lists & conditionals"
description: "Tutorial chapter 5 — render dynamic lists with keyed <For> and conditional UI with <Show>, the fine-grained control-flow primitives."
---

Two components do most of this work: `<For>` renders a list, and `<Show>` renders something only while a condition is true.

## Lists — `<For>`

`by` tells `<For>` which row belongs to which item. When the list changes, the rows that are still in it stay on the page, with their focus and typed text:

```tsx
import { For } from '@pyreon/core'

<For each={todos()} by={(t) => t.id}>
  {(todo) => <li>{todo.text}</li>}
</For>
```

Read the signal in `each`, and return an id from `by`. Here is that list, running on this page:

<Example file="./examples/tutorial/todo-1-list" />

## Conditionals — `<Show>`

```tsx
import { Show } from '@pyreon/core'

<Show when={loggedIn()} fallback={<LoginButton />}>
  <Dashboard />
</Show>
```

For something short, `{loggedIn() ? <Dashboard /> : <LoginButton />}` works too.

## When a row has to change

`<For>` builds a row once for each key. That is why it is fast, and why a row does not notice when its item is replaced. A value that changes inside a row gets its own signal, and the row calls it: `{todo.text()}`. [Keyed list rendering](/docs/patterns/keyed-lists#when-an-item-changes) has a complete example and two other ways.

---

**[← Components](/docs/tutorial/04-components)** · **[Next: Build something real →](/docs/tutorial/06-build-something)**
