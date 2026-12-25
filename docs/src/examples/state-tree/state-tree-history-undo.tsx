import { onUnmount } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { applySnapshot, getSnapshot, model, onAction } from '@pyreon/state-tree'

type BoxState = { size: number; rounded: boolean }

const Box = model({ state: { size: 60, rounded: false } }).actions((self) => ({
  grow: () => self.size.update((size) => Math.min(120, size + 15)),
  shrink: () => self.size.update((size) => Math.max(15, size - 15)),
  toggleCorners: () => self.rounded.update((rounded) => !rounded),
}))

/**
 * `onAction` runs before every action, so it can keep a snapshot of the state.
 * Undo and redo put a snapshot back with `applySnapshot`.
 */
export default function StateTreeHistoryUndo() {
  const box = Box.create()
  const past = signal<BoxState[]>([])
  const future = signal<BoxState[]>([])

  onUnmount(
    onAction(box, () => {
      past.update((list) => [...list, getSnapshot<BoxState>(box)])
      future.set([])
    }),
  )

  const step = (from: typeof past, to: typeof past) => {
    const snapshot = from().at(-1)
    if (!snapshot) return
    to.update((list) => [...list, getSnapshot<BoxState>(box)])
    from.update((list) => list.slice(0, -1))
    applySnapshot<BoxState>(box, snapshot)
  }
  const undo = () => step(past, future)
  const redo = () => step(future, past)

  return (
    <div class="col">
      <div class="row">
        <button onClick={box.grow}>Grow</button>
        <button onClick={box.shrink}>Shrink</button>
        <button onClick={box.toggleCorners}>Change corners</button>
        <button onClick={undo} disabled={past().length === 0}>
          Undo ({past().length})
        </button>
        <button onClick={redo} disabled={future().length === 0}>
          Redo ({future().length})
        </button>
      </div>
      <div style={{ height: '120px' }}>
        <div
          style={{
            width: `${box.size()}px`,
            height: `${box.size()}px`,
            borderRadius: box.rounded() ? '50%' : '4px',
            background: 'var(--accent)',
          }}
        />
      </div>
    </div>
  )
}
