/** A syntax tree node as `oxc-parser` returns it. */
export interface AstNode {
  type: string
  start: number
  end: number
  [key: string]: unknown
}

/** The parser's dialect for a file name. */
export function moduleLang(file: string): 'ts' | 'tsx' | 'js' | 'jsx' {
  if (/\.[mc]?tsx$/.test(file)) return 'tsx'
  if (/\.[mc]?ts$/.test(file)) return 'ts'
  if (/\.[mc]?jsx$/.test(file)) return 'jsx'

  return 'js'
}

/** Visit every node with its parent. A `visit` that returns `false` skips the node's children. */
export function walk(
  node: unknown,
  parent: AstNode | null,
  visit: (n: AstNode, p: AstNode | null) => boolean | void,
): void {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, parent, visit)
    return
  }
  if (!node || typeof node !== 'object' || typeof (node as AstNode).type !== 'string') return
  const n = node as AstNode
  if (visit(n, parent) === false) return
  for (const key in n) {
    if (key === 'type' || key === 'start' || key === 'end' || key === 'range' || key === 'loc') continue
    const v = n[key]
    if (v && typeof v === 'object') walk(v, n, visit)
  }
}
