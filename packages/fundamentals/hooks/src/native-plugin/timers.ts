import type { CallRecognizer } from '@pyreon/native-compiler/plugin-api'
import { isPaused, knownDelay } from './known-delay'
import { spec, type AnyNode } from './stateful-types'

export const recognizeTimer: CallRecognizer = (call, ctx) => {
  const cb = ctx.args[0] as AnyNode | undefined
  if (cb?.type !== 'ArrowFunctionExpression' && cb?.type !== 'FunctionExpression') {
    ctx.report(
      `Component ${ctx.declName}: ${call.callee}() needs an inline callback to lower natively — this one is not, so it was DROPPED and will not run on device.`,
    )

    return null
  }
  const delay = ctx.args[1]
  if (isPaused(delay, ctx)) {
    ctx.report(
      `Component ${ctx.declName}: ${call.callee}() needs a literal millisecond delay to lower natively (a null/paused delay cannot be baked into the native schedule), so it was DROPPED and will not run on device.`,
    )

    return null
  }
  const delayMs = knownDelay(delay, ctx)
  if (delayMs === undefined) {
    ctx.fail(
      `Component ${ctx.declName}: ${call.callee}() needs a delay that is known when the app is built: a number, a constant of this file or a calculation with these. This one is only known while the app runs (a prop, a signal or a reactive getter), and its schedule is part of the iOS and Android code.`,
    )
  }
  const body = cb.body!

  return spec('tick', {
    mode: call.callee === 'useInterval' ? 'interval' : 'timeout',
    delayMs,
    body:
      body.type === 'BlockStatement'
        ? ctx.statements(body)
        : [{ kind: 'expr', expr: ctx.expr(body) }],
  })
}
