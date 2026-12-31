/**
 * What the compiler's detectors say about a file, without what is right on the compat layer that runs it.
 *
 * They know Pyreon's own JSX. In an app with `pyreon({ compat: 'react' })` a
 * body runs again, so an early return in it follows the state. Which files
 * those are is `compatLayerOf`. A component that such a file hands to
 * `nativeCompat` is Pyreon's: its body runs once there too.
 */
import type { detectPyreonPatterns, PyreonDiagnostic, PyreonDiagnosticCode } from '@pyreon/compiler/analyze'
import type { CompatLayer, inNativeComponent } from '@pyreon/lint/internal'

/** Codes about a body that runs once. Solid's runs once too. */
const RUN_ONCE = new Set<PyreonDiagnosticCode>([
  'props-destructured',
  'props-destructured-body',
  'props-object-copy',
  'props-early-return-conditional',
  'static-early-return-conditional',
  'static-return-null-conditional',
])

/**
 * Codes that suggest something of Pyreon's where the framework has its own way: a
 * hook for a listener, a modifier for the `css` prop of Emotion or Chakra UI.
 */
const SUGGESTS_OWN = new Set<PyreonDiagnosticCode>([
  'raw-add-event-listener',
  'raw-remove-event-listener',
  'css-prop-on-component',
])

/** Loaded by the caller: `pyreon --help` does not wait for a parser. */
export interface Finders {
  detectPyreonPatterns: typeof detectPyreonPatterns
  inNativeComponent: typeof inNativeComponent
}

/** What the detectors find in `code`. `layer`: the compat layer that runs the file. */
export function pyreonFindings(finders: Finders, code: string, file: string, layer: CompatLayer | null): PyreonDiagnostic[] {
  if (layer === null) return finders.detectPyreonPatterns(code, file)

  const found = finders.detectPyreonPatterns(code, file, { isCompat: true }).filter((one) => !SUGGESTS_OWN.has(one.code))
  if (layer === 'solid') return found
  const isNative = finders.inNativeComponent(file, code)

  return found.filter((one) => !RUN_ONCE.has(one.code) || isNative(one))
}
