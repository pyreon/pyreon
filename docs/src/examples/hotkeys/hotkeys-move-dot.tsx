/* oxlint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/prefer-tag-over-role -- the board takes the arrow keys, so it needs the focus and a name */
import { elementRef } from '@pyreon/core'
import { useHotkey } from '@pyreon/hotkeys'
import { signal } from '@pyreon/reactivity'

/**
 * Click the board or reach it with Tab, then press the arrow keys. The buttons do the same.
 * With `target`, the keys work only while the board has the focus, so the page still scrolls.
 */
export default function HotkeysMoveDot() {
  const board = elementRef<HTMLDivElement>()
  const x = signal(50)
  const y = signal(50)
  const step = (value: number) => Math.max(10, Math.min(90, value))

  const up = () => y.update((n) => step(n - 10))
  const down = () => y.update((n) => step(n + 10))
  const left = () => x.update((n) => step(n - 10))
  const right = () => x.update((n) => step(n + 10))

  useHotkey('up', up, { target: board })
  useHotkey('down', down, { target: board })
  useHotkey('left', left, { target: board })
  useHotkey('right', right, { target: board })

  return (
    <div class="col">
      <div
        ref={board}
        class="card"
        role="group"
        aria-label="Board, move the dot with the arrow keys"
        tabIndex={0}
        style={{ position: 'relative', height: '160px', maxWidth: '320px' }}
      >
        <div
          style={{
            position: 'absolute',
            left: `${x()}%`,
            top: `${y()}%`,
            width: '24px',
            height: '24px',
            borderRadius: '50%',
            background: 'var(--accent)',
            transform: 'translate(-50%, -50%)',
            transition: 'left 0.12s, top 0.12s',
          }}
        />
      </div>
      <div class="row">
        <button onClick={left}>Left</button>
        <button onClick={up}>Up</button>
        <button onClick={down}>Down</button>
        <button onClick={right}>Right</button>
      </div>
    </div>
  )
}
