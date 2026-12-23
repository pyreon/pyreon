import { For } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { useVirtualizer } from '@pyreon/virtual'

const items = Array.from({ length: 10_000 }, (_, i) => `Item ${i + 1}`)

/**
 * Scroll the list. It has 10,000 rows, but only the visible ones and a few around them exist.
 * `virtualItems()` lists them, and `totalSize()` gives the scroll bar its real length.
 */
export default function VirtualScrolling10000Rows() {
  const box = signal<HTMLElement | null>(null)

  const virtual = useVirtualizer(() => ({
    count: items.length,
    getScrollElement: () => box(),
    estimateSize: () => 32,
    overscan: 8,
  }))

  return (
    <div class="col">
      <div class="muted">
        {virtual.virtualItems().length} of {items.length.toLocaleString('en')} rows are in the page.
      </div>
      <div
        ref={(el) => box.set(el)}
        style="height: 240px; overflow: auto; border: 1px solid var(--border); border-radius: 8px;"
      >
        <div style={`height: ${virtual.totalSize()}px; position: relative;`}>
          <For each={virtual.virtualItems()} by={(row) => row.index}>
            {(row) => (
              <div
                style={`position: absolute; top: 0; left: 0; width: 100%; height: 32px; transform: translateY(${virtual.item(row.index).start()}px); display: flex; align-items: center; padding: 0 12px; border-bottom: 1px solid var(--border); box-sizing: border-box;`}
              >
                {items[row.index]}
              </div>
            )}
          </For>
        </div>
      </div>
    </div>
  )
}
