import { useBreakpoint } from '@pyreon/hooks'
import { breakpoints } from '@pyreon/unistyle'

/**
 * Make the window narrower or wider: the breakpoint you are in is marked.
 * `breakpoints` holds the default sizes, and `useBreakpoint` follows the width of the window.
 */
export default function LiveBreakpointDetection() {
  const current = useBreakpoint(breakpoints.breakpoints)

  return (
    <div class="col">
      <output>
        Your window is in <strong>{current()}</strong>.
      </output>
      <div class="row">
        {Object.entries(breakpoints.breakpoints).map(([name, width]) => (
          <span
            class="card"
            style={{
              background: current() === name ? 'var(--accent)' : 'var(--bg)',
              color: current() === name ? 'var(--bg)' : 'var(--text)',
            }}
          >
            {name}: from {width} px
          </span>
        ))}
      </div>
    </div>
  )
}
