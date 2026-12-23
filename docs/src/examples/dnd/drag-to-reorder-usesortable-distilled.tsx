import { For } from '@pyreon/core'
import { useSortable } from '@pyreon/dnd'
import { signal } from '@pyreon/reactivity'

/**
 * Drag a row to a new place. With the keyboard: Tab to a row, press Space to pick it up,
 * move it with the arrow keys and press Space again. Screen readers hear each step.
 */
export default function DragToReorderUseSortableDistilled() {
  const tasks = signal([
    { id: 'design', title: 'Draw the design' },
    { id: 'build', title: 'Build the page' },
    { id: 'test', title: 'Test on a phone' },
    { id: 'ship', title: 'Ship it' },
  ])

  const { containerRef, itemRef, isActive, isOverKey } = useSortable({
    items: tasks,
    by: (task) => task.id,
    label: (task) => task.title,
    onReorder: (next) => tasks.set(next),
  })

  return (
    <div class="col">
      <ul ref={containerRef} class="col" style={{ listStyle: 'none', margin: '0', padding: '0' }}>
        <For each={tasks()} by={(task) => task.id}>
          {(task) => (
            <li
              ref={itemRef(task.id)}
              class="card"
              style={{
                margin: '0',
                cursor: 'grab',
                opacity: isActive(task.id) ? '0.5' : '1',
                borderColor: isOverKey(task.id) ? 'var(--accent)' : 'var(--border)',
              }}
            >
              {task.title}
            </li>
          )}
        </For>
      </ul>
      <div class="muted">
        Order:{' '}
        {tasks()
          .map((task) => task.id)
          .join(', ')}
      </div>
    </div>
  )
}
