import { For } from '@pyreon/core'
import { Col, Container, Row, theme } from '@pyreon/coolgrid'
import { signal } from '@pyreon/reactivity'
import { PyreonUI } from '@pyreon/ui-core'

const layouts = { thirds: [4, 4, 4], sidebar: [3, 9], header: [12, 6, 6] }
type Layout = keyof typeof layouts

const names: Layout[] = ['thirds', 'sidebar', 'header']

/**
 * The sizes of a row are parts of 12, and a full row wraps to the next line.
 * Make the window narrower than 768 px: `xs: 12` gives every column its own line.
 */
export default function Ex12ColumnResponsiveGrid() {
  const layout = signal<Layout>('thirds')
  const columns = () =>
    layouts[layout()].map((size, index) => ({ size, key: `${layout()}-${index}` }))

  return (
    <div class="col">
      <div class="row">
        {names.map((name) => (
          <button
            aria-pressed={layout() === name}
            onClick={() => layout.set(name)}
            style={{ borderColor: layout() === name ? 'var(--accent)' : 'var(--border)' }}
          >
            {name}
          </button>
        ))}
        <span class="muted">{layouts[layout()].join(' + ')}</span>
      </div>
      <PyreonUI theme={theme}>
        <Container gap={12} width="100%">
          <Row>
            <For each={columns()} by={(column) => column.key}>
              {(column) => (
                <Col size={{ xs: 12, md: column.size }}>
                  <div class="card">{column.size} of 12</div>
                </Col>
              )}
            </For>
          </Row>
        </Container>
      </PyreonUI>
    </div>
  )
}
