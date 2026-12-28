import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

/**
 * Type a note into a row, then add, remove or reverse. Your text stays in its row,
 * because `<For>` finds the row by its key (`by`) and moves it instead of building a new one.
 */
export default function CoreForList() {
  let nextId = 4
  const guests = signal([
    { id: 1, name: 'Guest 1' },
    { id: 2, name: 'Guest 2' },
    { id: 3, name: 'Guest 3' },
  ])

  const add = () => {
    const id = nextId++
    guests.update((list) => [...list, { id, name: `Guest ${id}` }])
  }
  const remove = (id: number) => guests.update((list) => list.filter((guest) => guest.id !== id))

  return (
    <div class="col">
      <div class="row">
        <button onClick={add}>Add guest</button>
        <button onClick={() => guests.update((list) => list.toReversed())}>Reverse</button>
      </div>
      <For each={guests()} by={(guest) => guest.id}>
        {(guest) => (
          <div class="card row">
            <label class="row" style={{ flex: '1' }}>
              {guest.name}
              <input placeholder="Note" />
            </label>
            <button aria-label={`Remove ${guest.name}`} onClick={() => remove(guest.id)}>
              Remove
            </button>
          </div>
        )}
      </For>
    </div>
  )
}
