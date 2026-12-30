// The members of a library's object that iOS and Android have. The runtime's type is smaller than the web's, and a read of
// what it lacks (`i18n.n(5)`) names nothing there, so the build says so.
import type { ReceiverSite } from './expr-lowering'
import type { ExprIR } from './types'

/** The member that `site` reads of its receiver itself: `locale` for `i18n.locale.peek()`. */
function memberRead({ expr, receiver }: ReceiverSite): string | undefined {
  let current: ExprIR = expr
  while (current.kind === 'call' || current.kind === 'member') {
    if (current.kind === 'call') current = current.callee
    else if (current.object.kind === 'identifier' && current.object.name === receiver.name) return current.property
    else current = current.object
  }

  return undefined
}

/** Stop the build at a read of a member that is not one of `native`. `maker` is the call that makes the object. */
export function requireNativeMember(site: ReceiverSite, maker: string, native: readonly string[]): void {
  const member = memberRead(site)
  if (member === undefined || native.includes(member)) return
  const known = native.map((name) => `\`${name}\``).join(', ')
  throw new Error(`[Pyreon] \`${member}\` of what \`${maker}\` returns has no form on iOS and Android, which have ${known}. Keep the code that reads it in the web app.`)
}
