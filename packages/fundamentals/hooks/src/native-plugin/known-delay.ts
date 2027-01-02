// The delay of a timer hook (`useInterval(tick, WAIT)`). Its schedule is written into the Swift and Kotlin source, so the
// number has to be known when the app is built: a number, a constant of the file that holds one, or a calculation with these.

import type { CallRecognizer } from '@pyreon/native-compiler/plugin-api'
import type { AnyNode } from './stateful-types'
import { writtenValue } from './written-object'

const OPERATORS: Readonly<Record<string, (a: number, b: number) => number>> = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
}

/** The number that `node` stands for, or `undefined` when only the running app knows it. `inside`: the constants around it. */
function knownNumber(node: unknown, ctx: Parameters<CallRecognizer>[1], inside: readonly unknown[] = []): number | undefined {
  const value = writtenValue(node, ctx) as AnyNode | undefined
  if (value === undefined || inside.includes(value)) return undefined
  if (value.type === 'Literal') return typeof value.value === 'number' ? value.value : undefined
  const part = (key: string): number | undefined => knownNumber(value[key], ctx, [...inside, value])
  if (value.type === 'UnaryExpression' && value.operator === '-') {
    const argument = part('argument')

    return argument === undefined ? undefined : -argument
  }
  const operator = value.type === 'BinaryExpression' ? OPERATORS[value.operator as string] : undefined
  if (operator === undefined) return undefined
  const [left, right] = [part('left'), part('right')]

  return left === undefined || right === undefined ? undefined : operator(left, right)
}

/** The delay in whole milliseconds, as a browser takes it (no fraction, nothing below 0), or `undefined` when it is not known. */
export function knownDelay(node: unknown, ctx: Parameters<CallRecognizer>[1]): number | undefined {
  const ms = knownNumber(node, ctx)

  return ms === undefined || !Number.isFinite(ms) ? undefined : Math.max(0, Math.trunc(ms))
}

/** `null`: the timer does not run, here as in a browser. */
export function isPaused(node: unknown, ctx: Parameters<CallRecognizer>[1]): boolean {
  const value = writtenValue(node, ctx) as AnyNode | undefined

  return value?.type === 'Literal' && value.value === null
}
