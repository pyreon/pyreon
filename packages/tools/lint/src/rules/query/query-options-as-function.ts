import type { Rule, VisitorCallbacks } from '../../types'
import { getSpan, isFunction, walkSubtree } from '../../utils/ast'
import { isImportedFromPyreon } from '../../utils/fix'
import { isProjectDependency } from '../../utils/project-deps'

/**
 * Opt-in, dependency-gated `@pyreon/query` best-practice rule.
 *
 * `useQuery` / `useInfiniteQuery` / `useQueries` take their options as a
 * FUNCTION (not an object) so `queryKey` and other fields can read Pyreon signals — changing a tracked signal
 * re-runs the observer options and refetches automatically. Passing a
 * plain object literal evaluates `queryKey` exactly once at setup and
 * silently breaks reactive refetching.
 *
 * `useMutation` is deliberately NOT flagged — mutations are imperative
 * and its options ARE a plain object by design.
 *
 * Only a direct object-literal first argument is flagged. An identifier
 * or a call expression as the first arg is out of scope (the rule can't
 * prove its shape without type/dataflow analysis, so it stays silent —
 * conservative, zero false positives).
 *
 * Auto-fixable: the fix is a pure syntactic wrap of the object literal
 * in a thunk — `{ ... }` → `() => ({ ... })`. The object is
 * parenthesized so the arrow body isn't parsed as a block statement.
 * No behavior changes beyond the intended reactivity fix (the options
 * are now read lazily so `queryKey` re-evaluates on signal change). There is
 * no fix when the options call a hook, `await`, or make a new value each time,
 * like `crypto.randomUUID()`: that has to stay outside the function.
 *
 * Stays completely silent in projects that don't depend on
 * `@pyreon/query` (no noise, no config).
 */
const REACTIVE_OPTION_HOOKS = new Set([
  'useQuery',
  'useInfiniteQuery',
  'useQueries',
])

/** What the options function must not do: the query runs it again when a signal in it changes. */
const ONCE_ONLY = new Set([
  'AssignmentExpression',
  'AwaitExpression',
  'NewExpression',
  'UpdateExpression',
  'YieldExpression',
])

/** A hook belongs to the component's setup, and the others give another value each time. */
const ONCE_ONLY_CALL = /(?:^|\.)(?:use[A-Z]\w*|crypto\.\w+|Date\.now|Math\.random|performance\.now)$/

/** Can `options` move into a function that runs again? What its own functions do stays the same. */
function canRunAgain(options: any, source: string): boolean {
  let can = true
  walkSubtree(options, (node) => {
    const callee = node.type === 'CallExpression' && source.slice(node.callee.start, node.callee.end)
    if (ONCE_ONLY.has(node.type) || (callee && ONCE_ONLY_CALL.test(callee))) can = false

    return can && !isFunction(node)
  })

  return can
}

export const queryOptionsAsFunction: Rule = {
  meta: {
    id: 'pyreon/query-options-as-function',
    category: 'query',
    description:
      'In @pyreon/query projects, pass useQuery/useInfiniteQuery/useQueries options as a function, not an object literal.',
    about: [...REACTIVE_OPTION_HOOKS],
    severity: 'error',
    requiresDependency: '@pyreon/query',
    fixable: true,
    optIn: true,
    schema: { exemptPaths: 'string[]' },
  },
  create(context) {

    if (!isProjectDependency(context.getFilePath(), '@pyreon/query')) {
      return {}
    }

    let program: any
    const callbacks: VisitorCallbacks = {
      Program(node: any) {
        program = node
      },
      CallExpression(node: any) {
        const callee = node.callee
        if (!callee || callee.type !== 'Identifier') return
        if (!REACTIVE_OPTION_HOOKS.has(callee.name)) return

        const args = node.arguments
        if (!args || args.length === 0) return
        const firstArg = args[0]
        if (!firstArg || firstArg.type !== 'ObjectExpression') return

        const objSpan = getSpan(firstArg)
        const objText = context.getSourceText().slice(objSpan.start, objSpan.end)

        context.report({
          message: `\`${callee.name}(...)\` options must be a FUNCTION, not an object literal — wrap it as \`() => ({ ... })\` so \`queryKey\` (and other fields) can read Pyreon signals and refetch reactively.`,
          span: objSpan,
          ...(isImportedFromPyreon(program, callee.name) && canRunAgain(firstArg, context.getSourceText()) && {
            fix: { span: objSpan, replacement: `() => (${objText})` },
          }),
        })
      },
    }

    return callbacks
  },
}
