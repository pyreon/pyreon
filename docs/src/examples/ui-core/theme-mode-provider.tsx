import { useColorMode } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { PyreonUI, type ThemeModeInput } from '@pyreon/ui-core'

const colors = {
  light: { background: '#ffffff', color: '#1f2937' },
  dark: { background: '#1f2937', color: '#f9fafb' },
}
const modes: ThemeModeInput[] = ['light', 'dark', 'system']

function Panel() {
  const mode = useColorMode()

  return (
    <div
      style={{
        ...colors[mode()],
        padding: '16px',
        border: '1px solid var(--border)',
        borderRadius: '8px',
        transition: 'background 0.2s, color 0.2s',
      }}
    >
      The mode here is {mode()}.
    </div>
  )
}

/**
 * Choose a mode: the panel reads it with `useColorMode()`, which gives `light` or `dark`, also for `system`.
 * `inversed` turns the mode around for everything inside its `<PyreonUI>`.
 */
export default function ThemeModeProvider() {
  const mode = signal<ThemeModeInput>('light')
  const inversed = signal(false)

  return (
    <div class="col">
      <div class="row">
        {modes.map((name) => (
          <button
            aria-pressed={mode() === name}
            onClick={() => mode.set(name)}
            style={{ borderColor: mode() === name ? 'var(--accent)' : 'var(--border)' }}
          >
            {name}
          </button>
        ))}
        <label class="row">
          <input
            type="checkbox"
            checked={inversed()}
            onChange={(e) => inversed.set(e.currentTarget.checked)}
          />
          inversed
        </label>
      </div>
      <PyreonUI theme={{}} mode={mode()} inversed={inversed()}>
        <Panel />
      </PyreonUI>
    </div>
  )
}
