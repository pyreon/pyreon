import { usePrevious } from '@pyreon/hooks'
import { signal } from '@pyreon/reactivity'

const colors = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7']

function Swatch(props: { label: string; color: string | undefined }) {
  return (
    <div class="col" style={{ gap: '6px' }}>
      <span>{props.label}</span>
      <div
        style={{
          width: '84px',
          height: '84px',
          borderRadius: '16px',
          border: '1px solid var(--border)',
          background: props.color ?? 'transparent',
        }}
      />
      <span class="muted">{props.color ?? 'none yet'}</span>
    </div>
  )
}

/**
 * Press "Next color": the previous swatch shows the color that the current one had before.
 * Until the first change there is no previous value.
 */
export default function HooksUsePreviousLagSwatches() {
  const index = signal(0)
  const color = () => colors[index() % colors.length]
  const previous = usePrevious(color)

  return (
    <div class="col">
      <div class="row" style={{ gap: '18px' }}>
        <Swatch label="Current" color={color()} />
        <Swatch label="Previous" color={previous()} />
      </div>
      <div>
        <button onClick={() => index.update((n) => n + 1)}>Next color</button>
      </div>
    </div>
  )
}
