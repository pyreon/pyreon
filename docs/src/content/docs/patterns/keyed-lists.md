---
title: "Keyed list rendering"
summary: "Use <For each={items()} by={(i) => i.id}>. A row is built once per key, so a field that changes needs its own signal or a lookup by id."
seeAlso: [signal-writes]
---

## The pattern

Render a list that changes with `<For>`. `each` is the list, and `by` returns the key of a row: a value that is unique and stays with the item, usually its id.

```tsx
import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

function TodoList() {
  const todos = signal([
    { id: 1, text: 'Learn signals' },
    { id: 2, text: 'Render a list' },
  ])

  return (
    <ul>
      <For each={todos()} by={(todo) => todo.id}>
        {(todo) => <li>{todo.text}</li>}
      </For>
    </ul>
  )
}
```

When `todos` changes, `<For>` compares the keys. It builds rows for new keys, removes rows whose key is gone, and moves the others. A row that stays keeps its elements, so focus, scroll position and typed text survive.

## When an item changes

**A row is built once for each key.** If you replace an item with a new object that has the same id, the row stays as it is and shows the old values:

```tsx
// The key of the item is still 1, so its row is kept and does not show the change.
todos.update((list) => list.map((todo) => (todo.id === 1 ? { ...todo, done: true } : todo)))
```

A click handler in the row has the old item too: `save({ ...todo, done: !todo.done })` sends the same value on the second click.

Choose one of these three ways to follow the change.

**Give the field its own signal.** This is the best fit for state that lives in your app. Only the text or class that reads the signal is updated.

```tsx
import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

const createTodo = (id: number, text: string) => ({ id, text, done: signal(false) })

function TodoList() {
  const todos = signal([createTodo(1, 'Learn signals'), createTodo(2, 'Render a list')])

  return (
    <ul>
      <For each={todos()} by={(todo) => todo.id}>
        {(todo) => (
          <li class={todo.done() ? 'done' : ''}>
            <button onClick={() => todo.done.update((done) => !done)}>{todo.text}</button>
          </li>
        )}
      </For>
    </ul>
  )
}
```

**Look the item up by its id.** This is the best fit for data from a server, where every refetch brings new objects. The row keeps its elements and reads the current values. Look the item up in the click handlers of the row as well.

```tsx
import { For } from '@pyreon/core'
import { computed } from '@pyreon/reactivity'

type User = { id: number; name: string }

function UserList(props: { users: User[] }) {
  const byId = computed(() => new Map(props.users.map((user) => [user.id, user])))

  return (
    <ul>
      <For each={props.users} by={(user) => user.id}>
        {(user) => <li>{byId().get(user.id)?.name}</li>}
      </For>
    </ul>
  )
}
```

**Put the field in the key.** This is the shortest way. The row is built again when the field changes, so it fits rows without inputs or animations.

```tsx
import { For } from '@pyreon/core'

type Todo = { id: number; text: string; done: boolean }

function TodoList(props: { todos: Todo[] }) {
  return (
    <ul>
      <For each={props.todos} by={(todo) => `${todo.id}:${todo.done}`}>
        {(todo) => <li class={todo.done ? 'done' : ''}>{todo.text}</li>}
      </For>
    </ul>
  )
}
```

## Why not `.map()`

`{todos().map((todo) => <li>{todo.text}</li>)}` follows `todos` too, but it builds every row again on each change, and focus and typed text are lost. With a `key` on the row it behaves like `<For>`, including the rule above, and [the keys are in the HTML of a server](/docs/core#keying-strategy). Use `.map()` for a short list that never changes.

## Anti-pattern

```tsx
// `key` belongs to plain elements. <For> does not receive it and throws because `by` is missing.
<For each={todos()} key={(todo) => todo.id}>
  {(todo) => <li>{todo.text}</li>}
</For>
```

```tsx
// The position is not an identity: after a sort, key 0 belongs to another item, but its row stays.
const numbered = computed(() => todos().map((todo, index) => ({ todo, index })))

const Wrong = () => (
  <For each={numbered()} by={(entry) => entry.index}>
    {(entry) => <li>{entry.todo.text}</li>}
  </For>
)
```

`by` receives the item and nothing else. For a list of plain texts or numbers without duplicates, use the value itself: `by={(tag) => tag}`.

## Related

- [How to read a signal](/docs/reactivity-rules#how-to-read-a-signal)
- [Dynamic form arrays](/docs/patterns/dynamic-fields): `useFieldArray` gives every item a stable key and a signal
- Lint rule `pyreon/no-stale-for-item-field` finds a row that reads a field which is replaced under the same key
- Detector `for-missing-by` finds `<For>` without `by`, and `for-with-key` finds `<For key>`
- Reference API: `For` in `@pyreon/core`, see `get_api({ package: "core", symbol: "For" })`
