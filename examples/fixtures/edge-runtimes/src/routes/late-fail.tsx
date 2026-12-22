import { type ComponentFn, ErrorBoundary } from '@pyreon/core'

// An async component is valid at SSR time (the stream renderer awaits it) but
// is not a `ComponentFn` by type — the same cast `stream.tsx` uses.
function slow(render: () => ReturnType<ComponentFn>): ComponentFn {
  const Slow = async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
    return render()
  }

  return Slow as unknown as ComponentFn
}

// Each piece is its own component, so every element compiles to a template.
function PartialRow() {
  return (
    <tr>
      <td data-testid="late-partial">EDGE_LATE_PARTIAL</td>
    </tr>
  )
}

function PartialG() {
  return (
    <g data-testid="late-svg-partial">
      <text>w</text>
    </g>
  )
}

function FallbackRow(props: { error: unknown }) {
  return (
    <tr>
      <td data-testid="late-fallback">{`EDGE_LATE_FALLBACK ${props.error instanceof Error ? props.error.message : ''}`}</td>
    </tr>
  )
}

// Rooted at a bare SVG element: compiled with the SVG-root flag, so the
// client renders it in the SVG namespace too.
function FallbackG() {
  return (
    <g data-testid="late-svg-fallback">
      <text>EDGE_LATE_SVG_FALLBACK</text>
    </g>
  )
}

const SlowRow = slow(() => <PartialRow />)
const SlowG = slow(() => <PartialG />)

function Broken(): never {
  throw new Error('EDGE_LATE_FAILURE')
}

/**
 * Late failures (#5185): each boundary is released at the shell's wait (its
 * async child), so that child's markup is already on the wire when the next
 * child throws. The stream closes what it opened and a script replaces the
 * boundary's range with the fallback, parsed in the range's context: table
 * rows inside a `<tbody>`, SVG inside an `<svg>`. (The MathML case, where the
 * swap waits for the `</math>`, is covered by runtime-server's Chromium tests.)
 */
export default function LateFailPage() {
  return (
    <section data-testid="late-page">
      <table>
        <tbody>
          <ErrorBoundary fallback={(err: unknown) => <FallbackRow error={err} />}>
            <SlowRow />
            <Broken />
          </ErrorBoundary>
        </tbody>
      </table>
      <svg viewBox="0 0 10 10">
        <ErrorBoundary fallback={() => <FallbackG />}>
          <SlowG />
          <Broken />
        </ErrorBoundary>
      </svg>
      <p data-testid="late-after">EDGE_LATE_AFTER</p>
    </section>
  )
}
