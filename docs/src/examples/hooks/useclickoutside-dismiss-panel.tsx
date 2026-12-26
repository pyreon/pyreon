import { elementRef, Show } from '@pyreon/core'
import { useClickOutside, useEventListener } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

/**
 * Open the panel, then press somewhere outside it, or press Escape: it closes.
 * A press inside the panel leaves it open.
 */
export default function HooksUseClickOutsideDismissPanel() {
  const open = signal(false)
  const panel = elementRef<HTMLDivElement>()
  const close = () => open.set(false)

  useClickOutside(panel, close)
  useEventListener('keydown', (e) => {
    if (e.key === 'Escape') close()
  })

  return (
    <div class="col" style={{ minHeight: '120px' }}>
      <div>
        <button aria-expanded={open()} onClick={() => open.set(true)}>
          Open panel
        </button>
      </div>
      <Show when={() => open()}>
        <div ref={panel} class="card">
          <label class="row">
            <input type="checkbox" />
            Press here: the panel stays open
          </label>
        </div>
      </Show>
    </div>
  )
}
