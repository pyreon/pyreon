import { For } from '@pyreon/core'
import { computed, defineStore, signal } from '@pyreon/store'

const useTodos = defineStore('docs-todos', () => {
  let nextId = 1
  const create = (text: string, done = false) => ({ id: nextId++, text, done: signal(done) })

  const todos = signal([create('Read the docs', true), create('Build an app')])
  const remaining = computed(() => todos().filter((todo) => !todo.done()).length)
  const add = (text: string) => todos.update((list) => [...list, create(text)])
  const remove = (id: number) => todos.update((list) => list.filter((todo) => todo.id !== id))

  return { todos, remaining, add, remove }
})

/**
 * Add, tick or remove a todo and watch the number at the bottom.
 * `done` is a signal of its own, so a tick changes one row and the derived count.
 */
export default function TodoStoreListDerivedCount() {
  const { store } = useTodos()
  const draft = signal('')

  const submit = (e: SubmitEvent) => {
    e.preventDefault()
    if (!draft().trim()) return
    store.add(draft().trim())
    draft.set('')
  }

  return (
    <div class="col">
      <form class="row" onSubmit={submit}>
        <label class="row">
          New todo
          <input value={draft()} onInput={(e) => draft.set(e.currentTarget.value)} />
        </label>
        <button type="submit">Add</button>
      </form>
      <For each={store.todos()} by={(todo) => todo.id}>
        {(todo) => (
          <div class="card row">
            <label class="row" style={{ flex: '1', opacity: todo.done() ? '0.6' : '1' }}>
              <input
                type="checkbox"
                checked={todo.done()}
                onChange={() => todo.done.update((done) => !done)}
              />
              {todo.text}
            </label>
            <button aria-label={`Remove ${todo.text}`} onClick={() => store.remove(todo.id)}>
              Remove
            </button>
          </div>
        )}
      </For>
      <div class="muted">{store.remaining()} left to do</div>
    </div>
  )
}
