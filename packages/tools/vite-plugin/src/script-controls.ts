/**
 * The form controls a script makes from the name of a tag, like
 * `export const Select = styled('select')` in a `styles.ts`. The JSX compile turns on
 * the handling of the runtime they need (`controls.ts` in `@pyreon/compiler`), but a
 * script without JSX never gets there, so its lines are written here.
 */
import { controlSetup } from '@pyreon/compiler'
import type { ModuleSyntax } from './module-syntax'

/** `'select'`, `"input"`, `styled.textarea`, `export { Field } from '@pyreon/primitives'`: without one of them there is nothing to look for. */
const NAMES_CONTROL = /['"`.](?:select|input|textarea)\b|@pyreon\/primitives/

/** The lines to put at the end of `module`, `''` for most scripts. */
export function scriptControls(module: ModuleSyntax): string {
  if (!NAMES_CONTROL.test(module.code) || !module.program) return ''
  const setup = controlSetup(module.program)

  return setup && `\n${setup}`
}
