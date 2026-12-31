import { parseSync } from 'oxc-parser'
import { walkSubtree } from './ast'
import { LineIndex } from './source'

/**
 * The components of a file that `nativeCompat` takes out of the compat layer,
 * inline or by name. Pyreon runs their body once, so what we say about such a
 * body is about them. The layer runs every other component again with its new
 * props, where `({ title }) =>` is right.
 */
export function nativeComponents(program: any): ReadonlySet<any> {
  const functions = new Map<string, any>()
  const handedOver: any[] = []
  walkSubtree(program, (node) => {
    if (node.type === 'FunctionDeclaration' && node.id) functions.set(node.id.name, node)
    else if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier') functions.set(node.id.name, node.init)
    else if (node.type === 'CallExpression' && node.callee.name === 'nativeCompat') handedOver.push(node.arguments[0])
  })
  const components = handedOver.map((given) => (given?.type === 'Identifier' ? functions.get(given.name) : given))

  return new Set(components.filter(Boolean))
}

/** Is a place in the file, a line from 1 and a column from 0, inside one of its {@link nativeComponents}? */
export function inNativeComponent(filePath: string, source: string): (place: { line: number; column: number }) => boolean {
  if (!source.includes('nativeCompat')) return () => false
  const lines = new LineIndex(source)
  const components = [...nativeComponents(parseSync(filePath, source, { sourceType: 'module' }).program)].map(({ start, end }) => [
    lines.locate(start),
    lines.locate(end),
  ] as const)
  const isAfter = (a: { line: number; column: number }, b: { line: number; column: number }): boolean =>
    a.line > b.line || (a.line === b.line && a.column >= b.column)

  return (place) => components.some(([start, end]) => isAfter(place, start) && isAfter(end, place))
}
