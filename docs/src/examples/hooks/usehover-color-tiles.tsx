import { useHover } from '@pyreon/hooks'

function Tile(props: { name: string }) {
  const { hovered, props: hoverProps } = useHover()

  return (
    <div
      {...hoverProps}
      class="card"
      style={{
        flex: '1',
        background: hovered() ? 'var(--accent)' : 'var(--bg)',
        color: hovered() ? 'var(--bg)' : 'var(--text)',
        transition: 'background 0.2s',
      }}
    >
      {props.name}: {hovered() ? 'pointer is here' : 'waiting'}
    </div>
  )
}

/**
 * Move the pointer over the tiles. Each one calls `useHover` and has its own state.
 * A keyboard has no hover, so do not hide anything important behind it.
 */
export default function HooksUseHoverColorTiles() {
  return (
    <div class="row">
      <Tile name="One" />
      <Tile name="Two" />
      <Tile name="Three" />
    </div>
  )
}
