import { computed, defineStore, signal } from '@pyreon/store'

const useColor = defineStore('docs-color', () => {
  const r = signal(200)
  const g = signal(90)
  const b = signal(40)
  const css = computed(() => `rgb(${r()} ${g()} ${b()})`)

  return { r, g, b, css }
})

function Channel(props: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <div class="row">
      <label class="row">
        <span style={{ minWidth: '3rem' }}>{props.label}</span>
        <input
          type="range"
          max="255"
          value={props.value}
          onInput={(e) => props.onChange(e.currentTarget.valueAsNumber)}
        />
      </label>
      <span class="badge">{props.value}</span>
    </div>
  )
}

/**
 * Every field of the store is a signal, so you can write one of them directly:
 * `store.r.set(120)`. The swatch reads all three through `css`.
 */
export default function StoreColorChannels() {
  const { store } = useColor()

  return (
    <div class="row" style={{ gap: '24px' }}>
      <div class="col">
        <Channel label="Red" value={store.r()} onChange={(value) => store.r.set(value)} />
        <Channel label="Green" value={store.g()} onChange={(value) => store.g.set(value)} />
        <Channel label="Blue" value={store.b()} onChange={(value) => store.b.set(value)} />
      </div>
      <div
        style={{ width: '92px', height: '92px', borderRadius: '16px', background: store.css() }}
      />
    </div>
  )
}
