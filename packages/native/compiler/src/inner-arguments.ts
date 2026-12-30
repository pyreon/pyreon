import { namesIn, type AnyNode } from './statement-tree'

/** What a function inside a function cannot take: neither platform can leave out an argument of a function value. */
export function refusedParameter(params: readonly AnyNode[]): { readonly why: string; readonly at: AnyNode } | undefined {
  const at = params.find((param) => param.type === 'AssignmentPattern' || param.type === 'RestElement')
  if (at === undefined) return undefined
  const names = namesIn(at).join('`, `')

  return at.type === 'RestElement'
    ? { why: `\`...${names}\` as a parameter has no form in a function inside a function. Take a list.`, at }
    : { why: `a parameter with a default (\`${names}\`) has no form in a function inside a function. Leave the default out, and give the argument in each call.`, at }
}
