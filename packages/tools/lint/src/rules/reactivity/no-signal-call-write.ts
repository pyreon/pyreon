import type { Rule, VisitorCallbacks } from '../../types'
import { getSpan, isCallTo } from '../../utils/ast'
import { isPyreonFunction, signalWriteFix } from '../../utils/fix'

/**
 * Mirrors the D1 MCP detector (`signal-write-as-call`) at lint time so
 * editors flag `sig(value)` write attempts as the user types them.
 *
 * Bindings are collected in a single top-down pass: oxc visits
 * VariableDeclaration top-down before nested function bodies, and `const`
 * is in the TDZ before declaration — so a use site never precedes its
 * binding's visitor. Scope-blind on purpose: shadowing a signal name
 * with a non-signal in a nested scope is itself unusual, and the
 * diagnostic points at the exact call so a human can dismiss the rare
 * false positive.
 *
 * Only `const` declarations qualify — `let`/`var` may be reassigned to a
 * non-signal value, so a use-site call wouldn't be a reliable
 * signal-write. A `signal` from another package is not Pyreon's, and
 * calling it can write.
 */
export const noSignalCallWrite: Rule = {
  meta: {
    id: 'pyreon/no-signal-call-write',
    category: 'reactivity',
    description:
      'Disallow `sig(value)` write attempts on signal/computed bindings — `signal()` is the read-only callable. Use `sig.set(value)` or `sig.update(fn)`.',
    about: ['signal', 'computed'],
    severity: 'error',
    fixable: true,
  },
  create(context) {
    const signals = new Set<string>()
    const computeds = new Set<string>()
    let program: any

    const callbacks: VisitorCallbacks = {
      Program(node: any) {
        program = node
      },
      VariableDeclaration(node: any) {
        if (node.kind !== 'const') return
        for (const decl of node.declarations ?? []) {
          if (decl?.type !== 'VariableDeclarator') continue
          if (decl.id?.type !== 'Identifier') continue
          const init = decl.init
          if (!init) continue
          if (isCallTo(init, 'signal')) {
            if (isPyreonFunction(program, 'signal')) signals.add(decl.id.name)
          } else if (isCallTo(init, 'computed') && isPyreonFunction(program, 'computed')) {
            computeds.add(decl.id.name)
          }
        }
      },
      CallExpression(node: any) {
        const callee = node.callee
        if (!callee || callee.type !== 'Identifier') return
        if (!signals.has(callee.name) && !computeds.has(callee.name)) return
        // Zero-arg call is a READ — the documented Pyreon API.
        if (!node.arguments || node.arguments.length === 0) return

        const isSignal = signals.has(callee.name)

        context.report({
          message:
            `\`${callee.name}(value)\` does NOT write the signal — \`signal()\` is the read-only callable surface and ignores its arguments. ` +
            (isSignal
              ? `Use \`${callee.name}.set(value)\` or \`${callee.name}.update((prev) => …)\`.`
              : `\`${callee.name}\` is a computed and has no \`.set\`: write the signals it reads.`),
          span: getSpan(node),
          ...(isSignal && signalWriteFix(program, node, 'signal')),
        })
      },
    }

    return callbacks
  },
}
