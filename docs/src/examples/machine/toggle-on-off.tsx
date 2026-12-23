import { createMachine } from '@pyreon/machine'

/**
 * Two states and one event: `TOGGLE` leads from `off` to `on` and back.
 * `matches('on')` tells the switch where its knob belongs.
 */
export default function ToggleOnOff() {
  const toggle = createMachine({
    initial: 'off',
    states: {
      off: { on: { TOGGLE: 'on' } },
      on: { on: { TOGGLE: 'off' } },
    },
  })

  return (
    <div class="row">
      <button
        role="switch"
        aria-label="Notifications"
        aria-checked={toggle.matches('on')}
        onClick={() => toggle.send('TOGGLE')}
        style={{
          width: '60px',
          padding: '4px',
          borderRadius: '999px',
          background: toggle.matches('on') ? 'var(--accent)' : 'var(--bg)',
        }}
      >
        <div
          style={{
            width: '22px',
            height: '22px',
            borderRadius: '50%',
            background: toggle.matches('on') ? 'var(--bg)' : 'var(--muted)',
            transform: toggle.matches('on') ? 'translateX(28px)' : 'none',
            transition: 'transform 0.2s',
          }}
        />
      </button>
      <span>Notifications are {toggle()}</span>
    </div>
  )
}
