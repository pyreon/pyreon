import { parse } from './bindings'
import { declaredBy, walk } from './scope'
import { placeAt, takenFrom } from './taken-from'
import type { ByHand, Codemod } from './types'

const CORE = '@pyreon/core'

const GONE: ReadonlyMap<string, string> = new Map([
  [
    'onUpdate',
    '`onUpdate` is gone: do it in an `effect()` that reads what changes. For what needs the page as it is after the change, create that `effect()` in `onMount()` and wait for `nextTick()` in it',
  ],
  [
    'onErrorCaptured',
    '`onErrorCaptured` is gone: put an `<ErrorBoundary fallback={…}>` around the content, which also takes what fails in a later update. To report errors only, use `registerErrorHandler()`',
  ],
])

/**
 * `onUpdate` and `onErrorCaptured` left `@pyreon/core`. Neither has a replacement that fits every use, so nothing is
 * rewritten: each call is listed, and the import where there is none (a re-export, a hook that is passed on). The hooks
 * of the same name in `@pyreon/vue-compat` stay.
 */
export const coreUpdateHooks: Codemod = {
  id: 'core-update-hooks',
  package: CORE,
  introducedIn: '0.62.0',
  description: 'List each use of `onUpdate` and `onErrorCaptured`, which left `@pyreon/core`, with what takes its place.',
  matches: (p) => /\.[mc]?[jt]sx?$/.test(p),
  transform: () => null,
  byHand(source, relPath) {
    if (!source.includes(CORE) || !/\bon(?:Update|ErrorCaptured)\b/.test(source)) return []
    const ctx = parse('core-update-hooks', source, relPath)
    const { ts } = ctx

    const places = takenFrom(ctx, new Set([CORE]), new Set(GONE.keys())).flatMap(({ name, node }): ByHand[] => {
      const message = GONE.get(name) as string
      const calls: ByHand[] = []
      if (ts.isImportSpecifier(node)) {
        walk(ctx, (at) => {
          if (ts.isCallExpression(at) && ts.isIdentifier(at.expression) && declaredBy(ctx, at.expression) === node.name) calls.push(placeAt(ctx, at, message))
        })
      }

      return calls.length > 0 ? calls : [placeAt(ctx, node, message)]
    })

    return places.sort((a, b) => a.line - b.line)
  },
}
