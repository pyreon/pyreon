/**
 * `(make) => make()` where nothing says what `make` is.
 *
 * A signal is a value natively, so the emitters write `count()` as `count`. For a parameter without a type that would
 * lose a call the app makes, and on Android the build can still pass. So the call stays, and the build names it.
 */
import { bindingOf } from './binding'
import type { IdentifierIR, TypeIR } from './types'

/** Whether the call without arguments of `callee`, a parameter or a loop variable, stays because `type` does not say what it is. Then `warnings` has it. */
export function keepsUntypedCall(callee: IdentifierIR, type: TypeIR | undefined, warnings: string[]): boolean {
  if (type !== undefined && type.kind !== 'unknown') return false
  const name = bindingOf(callee)?.written ?? callee.name
  const warning = `\`${name}()\`: \`${name}\` has no type, so the native build fails: it can be a function or a value. Give it a type where it is declared (\`(${name}: () => string) => …\`), or give one to the place that its function is written for.`
  if (!warnings.includes(warning)) warnings.push(warning)

  return true
}
