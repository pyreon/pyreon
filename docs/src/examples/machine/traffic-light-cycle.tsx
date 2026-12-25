import { createMachine } from '@pyreon/machine'

function Lamp(props: { color: string; lit: boolean }) {
  return (
    <div
      style={{
        width: '38px',
        height: '38px',
        borderRadius: '50%',
        background: props.lit ? props.color : 'var(--border)',
        transition: 'background 0.2s',
      }}
    />
  )
}

/**
 * Each state has one `NEXT` event, so the light can only go red, green, yellow, red.
 * `matches()` decides which lamp is lit.
 */
export default function TrafficLightCycle() {
  const light = createMachine({
    initial: 'red',
    states: {
      red: { on: { NEXT: 'green' } },
      green: { on: { NEXT: 'yellow' } },
      yellow: { on: { NEXT: 'red' } },
    },
  })

  return (
    <div class="row" style={{ gap: '20px' }}>
      <div class="card col" style={{ gap: '8px' }}>
        <Lamp color="#ef4444" lit={light.matches('red')} />
        <Lamp color="#eab308" lit={light.matches('yellow')} />
        <Lamp color="#22c55e" lit={light.matches('green')} />
      </div>
      <div class="col">
        <output>The light is {light()}.</output>
        <button onClick={() => light.send('NEXT')}>Next light</button>
      </div>
    </div>
  )
}
