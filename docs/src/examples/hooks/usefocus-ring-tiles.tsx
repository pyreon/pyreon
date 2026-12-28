import { useFocus } from '@pyreon/hooks'

function Tile(props: { name: string }) {
  const { focused, props: focusProps } = useFocus()

  return (
    <button
      {...focusProps}
      style={{
        flex: '1',
        padding: '20px',
        background: focused() ? 'var(--accent)' : 'var(--bg)',
        color: focused() ? 'var(--bg)' : 'var(--text)',
      }}
    >
      {props.name}: {focused() ? 'focused' : 'not focused'}
    </button>
  )
}

/**
 * Click a tile, then press Tab and Shift+Tab to move between them.
 * Each tile calls `useFocus` and lights up while it has the focus.
 */
export default function HooksUseFocusRingTiles() {
  return (
    <div class="row">
      <Tile name="One" />
      <Tile name="Two" />
      <Tile name="Three" />
    </div>
  )
}
