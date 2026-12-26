import { createRequire } from 'node:module'
import { UpgradeStopped } from './codemods/stop'

const OVERRIDDEN =
  'An override (`overrides`, `pnpm.overrides` or `resolutions`) forces that version on `@pyreon/compiler`: remove it for that package, install again and re-run the command. The project itself can stay on TypeScript 7.'

/** The parser cannot run, so `pyreon upgrade` stops before it writes anything. */
export class TypeScriptMissing extends UpgradeStopped {}

/**
 * The TypeScript parser, for the codemods and `pyreon doctor`; `neededBy` names the caller in the error. Loaded only
 * when there is something to parse.
 *
 * It comes from where `@pyreon/compiler` is installed, which depends on a TypeScript that has the compiler API, and
 * never from the project: TypeScript 7 installs under the same name, but its main entry exports only a version. The
 * lookup starts at the compiler's own location because a strict `node_modules` (pnpm) does not show the CLI what
 * only the compiler depends on.
 */
export function loadTs(neededBy: string): typeof import('typescript') {
  let problem: string
  let fix = 'The install is broken: delete node_modules, install again and re-run the command.'
  try {
    const ts = createRequire(import.meta.resolve('@pyreon/compiler'))('typescript') as Partial<typeof import('typescript')>
    if (typeof ts.createSourceFile === 'function') return ts as typeof import('typescript')
    problem = `version ${ts.version ?? 'unknown'} has no parser API`
    fix = OVERRIDDEN
  } catch (err) {
    problem = (err instanceof Error ? err.message : String(err)).split('\n')[0]!
  }
  throw new TypeScriptMissing(
    `[Pyreon] ${neededBy} cannot load the TypeScript parser that \`@pyreon/compiler\` installs (${problem}). ${fix}`,
  )
}
