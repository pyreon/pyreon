/**
 * The form controls a script makes from the name of a tag, like
 * `export const Select = styled('select')` in a `styles.ts`. The JSX compile turns on
 * the handling of the runtime they need (`controls.ts` in `@pyreon/compiler`), but a
 * script without JSX never gets there, so its lines are written here.
 */
import { controlSetup, mayHaveControls } from '@pyreon/compiler'
import type { ModuleSyntax } from './module-syntax'

/** The lines to put at the end of `module`, `''` for most scripts. */
export function scriptControls(module: ModuleSyntax): string {
  if (!mayHaveControls(module.code) || !module.program) return ''
  const setup = controlSetup(module.program)

  return setup && `\n${setup}`
}

const FIELD_TAG = /<(?:input|textarea|select)\b/

/**
 * The line for a module of a compat app, which the JSX compile never sees: what a visitor
 * typed before the page was hydrated is kept. The layers ask for it in their own `hydrate()`,
 * but a Zero app and an island start with the one of `@pyreon/runtime-dom`.
 */
export function compatField(module: ModuleSyntax): string {
  if (!FIELD_TAG.test(module.code) || !module.program) return ''
  const call = controlSetup(module.program)
    .split('\n')
    .filter((line) => line.includes('trackVisitorChanges'))

  return call.length > 0 ? `\n${call.join('\n')}\n` : ''
}
