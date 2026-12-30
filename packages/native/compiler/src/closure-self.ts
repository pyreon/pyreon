/**
 * A closure in a store or a model that reads one of its members.
 *
 * Both are classes in Swift. There a closure that can be kept (one given to a function of the app or to a timer, or
 * held in a constant) has to say that it keeps the class as well: `{ [self] n in count + n }`, "reference to property
 * 'count' in closure requires explicit use of 'self'" otherwise. The class is one shared object, so nothing lives
 * longer because of it.
 */
import type { MemberEmitScope } from './emit-context'
import { namesDeclared } from './module-state'
import { freeReadsOf } from './parse'
import type { ExprIR } from './types'

/** The names through which the code of a store or a model reads its members: their own, or the parameter they come through. */
export function memberNames(scope: MemberEmitScope): ReadonlySet<string> {
  return scope.receiver === undefined ? namesDeclared(scope) : new Set([scope.receiver])
}

/**
 * What a closure that reads one of `members` begins with: `[self] `. `owner` says who has a name where the closure is
 * written: a parameter of the function around it can have the name of a member.
 */
export function selfCapture(closure: ExprIR, members: ReadonlySet<string>, owner: (name: string) => string): string {
  if (members.size === 0) return ''

  return [...freeReadsOf(closure, members)].some((name) => owner(name) !== 'nested') ? '[self] ' : ''
}
