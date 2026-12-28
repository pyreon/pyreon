import { defineStore, signal } from '@pyreon/store'

const useLevel = defineStore('docs-shared-level', () => {
  const level = signal(2)
  const raise = () => level.update((n) => Math.min(6, n + 1))
  const lower = () => level.update((n) => Math.max(0, n - 1))

  return { level, raise, lower }
})

function Panel(props: { name: string }) {
  const { store } = useLevel()

  return (
    <div class="card col" style={{ flex: '1' }}>
      <strong>
        {props.name}: {store.level()}
      </strong>
      <div style={{ height: '100px', display: 'flex', alignItems: 'flex-end' }}>
        <div
          style={{
            width: '100%',
            height: `${store.level() * 15 + 6}px`,
            borderRadius: '6px',
            background: 'var(--accent)',
            transition: 'height 0.2s',
          }}
        />
      </div>
      <div class="row">
        <button onClick={store.raise}>Raise</button>
        <button onClick={store.lower}>Lower</button>
      </div>
    </div>
  )
}

/**
 * Both panels call `useLevel()` and get the same store.
 * A button in one panel moves the bar in both.
 */
export default function GlobalSharedStore() {
  return (
    <div class="row" style={{ alignItems: 'stretch' }}>
      <Panel name="Left" />
      <Panel name="Right" />
    </div>
  )
}
