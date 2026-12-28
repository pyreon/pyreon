import { useHotkey } from '@pyreon/hotkeys'
import { signal } from '@pyreon/reactivity'

function Tile(props: { shortcut: string; name: string }) {
  const on = signal(false)
  const toggle = () => on.update((value) => !value)

  useHotkey(props.shortcut, toggle, { description: `Toggle ${props.name}` })

  return (
    <button
      aria-pressed={on()}
      aria-keyshortcuts={props.shortcut}
      onClick={toggle}
      style={{
        background: on() ? 'var(--accent)' : 'var(--bg)',
        color: on() ? 'var(--bg)' : 'var(--text)',
      }}
    >
      {props.shortcut} {props.name}
    </button>
  )
}

/**
 * Press 1, 2, 3 or 4, or click a tile. Each tile registers its own key with `useHotkey`.
 * The keys do nothing while you type in a text field.
 */
export default function HotkeysKeyTiles() {
  return (
    <div class="row">
      <Tile shortcut="1" name="Drums" />
      <Tile shortcut="2" name="Bass" />
      <Tile shortcut="3" name="Guitar" />
      <Tile shortcut="4" name="Vocals" />
    </div>
  )
}
