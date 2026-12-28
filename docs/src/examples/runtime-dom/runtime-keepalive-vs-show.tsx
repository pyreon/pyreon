import { Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { KeepAlive } from '@pyreon/runtime-dom'

function GrowingBar() {
  const level = signal(1)

  return (
    <div class="col">
      <div style={{ height: '110px', display: 'flex', alignItems: 'flex-end' }}>
        <div
          style={{
            width: '40px',
            height: `${level() * 18}px`,
            borderRadius: '6px',
            background: 'var(--accent)',
            transition: 'height 0.2s',
          }}
        />
      </div>
      <button onClick={() => level.update((n) => Math.min(6, n + 1))}>
        Grow to {Math.min(6, level() + 1)}
      </button>
    </div>
  )
}

/**
 * Grow both bars, then hide and show them again. `<KeepAlive>` only hides its bar,
 * so the height is kept. `<Show>` removes the bar and builds a new one.
 */
export default function RuntimeKeepAliveVsShow() {
  const visible = signal(true)

  return (
    <div class="col">
      <div>
        <button onClick={() => visible.update((value) => !value)}>
          {visible() ? 'Hide both' : 'Show both'}
        </button>
      </div>
      <div class="row" style={{ alignItems: 'stretch' }}>
        <div class="card" style={{ flex: '1', minHeight: '200px' }}>
          <strong>KeepAlive</strong>
          <KeepAlive active={() => visible()}>
            <GrowingBar />
          </KeepAlive>
        </div>
        <div class="card" style={{ flex: '1', minHeight: '200px' }}>
          <strong>Show</strong>
          <Show when={() => visible()}>
            <GrowingBar />
          </Show>
        </div>
      </div>
    </div>
  )
}
