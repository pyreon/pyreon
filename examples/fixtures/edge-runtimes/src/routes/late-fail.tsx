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

const SlowRow = slow(() => (
  <tr>
    <td data-testid="late-partial">EDGE_LATE_PARTIAL</td>
  </tr>
))
const SlowMi = slow(() => <mi data-testid="late-math-partial">w</mi>)

function Broken(): never {
  throw new Error('EDGE_LATE_FAILURE')
}

const message = (err: unknown): string => (err instanceof Error ? err.message : '')

/**
 * Late failures (#5185): each boundary is released at the shell's wait (its
 * async child), so that child's markup is already on the wire when the next
 * child throws. The stream closes what it opened and a script replaces the
 * boundary's range with the fallback, parsed in the range's context: table
 * rows inside a `<tbody>`, MathML inside a `<math>` (where a `<template>` or a
 * `<script>` would be a MathML element, so the swap waits for the `</math>`).
 */
export default function LateFailPage() {
  return (
    <section data-testid="late-page">
      <table>
        <tbody>
          <ErrorBoundary
            fallback={(err: unknown) => (
              <tr>
                <td data-testid="late-fallback">{`EDGE_LATE_FALLBACK ${message(err)}`}</td>
              </tr>
            )}
          >
            <SlowRow />
            <Broken />
          </ErrorBoundary>
        </tbody>
      </table>
      <math>
        <mrow>
          <ErrorBoundary fallback={() => <mi data-testid="late-math-fallback">EDGE_LATE_MATH_FALLBACK</mi>}>
            <SlowMi />
            <Broken />
          </ErrorBoundary>
        </mrow>
      </math>
      <p data-testid="late-after">EDGE_LATE_AFTER</p>
    </section>
  )
}
