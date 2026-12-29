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
