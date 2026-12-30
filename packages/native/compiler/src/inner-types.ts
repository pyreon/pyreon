import { childrenOf, type AnyNode } from './statement-tree'

/** `interface Row { … }` or `type Row = …` inside a function, and the block that sees it. */
interface InnerType {
  readonly node: AnyNode
  readonly block: AnyNode
}

const isType = (node: AnyNode): boolean => node.type === 'TSInterfaceDeclaration' || node.type === 'TSTypeAliasDeclaration'

/** The types that are declared below `node`, the innermost first. */
function typesIn(node: AnyNode, block: AnyNode): InnerType[] {
  const isBlock = node.type === 'BlockStatement' || node.type === 'FunctionBody'
  const inside = childrenOf(node).flatMap(([, child]) => typesIn(child, isBlock ? node : block))

  return isType(node) ? [...inside, { node, block }] : inside
}

/** Gives the type `from` the name `to` where `node` declares or uses it. */
function rename(node: AnyNode, from: string, to: string): void {
  const names = [isType(node) ? node.id : undefined, node.type === 'TSTypeReference' ? node.typeName : undefined, node.type === 'TSInterfaceHeritage' ? node.expression : undefined]
  for (const name of names) if (name?.type === 'Identifier' && name.name === from) name.name = to
  for (const [, child] of childrenOf(node)) rename(child, from, to)
}

/**
 * A type that a function declares is one of the file natively: `program` gets it as a statement of its own, where every
 * later step looks for types. Two different types of one name are two types on the web, so the second one gets another name.
 */
export function liftInnerTypes(program: AnyNode, source: string): void {
  const statements = program.body as AnyNode[]
  const declared = statements.map((node) => (node.type === 'ExportNamedDeclaration' ? node.declaration : node))
  const textOf = (node: AnyNode): string => source.slice(node.start as number, node.end as number)
  const texts = new Map<string, string>()
  for (const node of declared) if (typeof node?.id?.name === 'string') texts.set(node.id.name as string, textOf(node))
  const inner = declared.flatMap((node) => (node === null || node === undefined || isType(node) ? [] : typesIn(node, node)))
  for (const block of new Set(inner.map((type) => type.block))) {
    const types = inner.filter((type) => type.block === block).map((type) => type.node)
    // The same types again. One that differs can be a part of the others, so then they are all types of their own.
    if (types.every((node) => texts.get(node.id.name as string) === textOf(node))) continue
    for (const node of types) {
      const name = node.id.name as string
      let own = name
      for (let n = 2; texts.has(own); n++) own = `__${name}${n}`
      if (own !== name) rename(block, name, own)
      texts.set(own, textOf(node))
      statements.push(node)
    }
  }
}
