import type ts from 'typescript'
import type { Place, Spot } from './places'

type TS = typeof ts

/**
 * The members of the project that need the new name because of where their object goes. A function that builds an object
 * can be called in hundreds of places and is changed in one, so the member is listed once, where it is declared, with the
 * places it was seen in.
 */
export class OwnMembers {
  private readonly found = new Map<string, Place & { seenIn: Spot[] }>()
  private readonly files: ReadonlySet<ts.SourceFile>

  constructor(private readonly ts: TS, files: readonly ts.SourceFile[]) {
    this.files = new Set(files)
  }

  /** `false`: the member is declared outside the project (or nowhere), so there is no place in it to change. */
  add(member: ts.Symbol, seenAt: Spot, message: (member: string) => string): boolean {
    const declarations = member.declarations ?? []
    if (declarations.length === 0 || !declarations.every((d) => this.files.has(d.getSourceFile()))) return false
    for (const d of declarations) this.addOne(d, member.name, seenAt, message)

    return true
  }

  places(): Place[] {
    return [...this.found.values()]
  }

  clear(): void {
    this.found.clear()
  }

  private addOne(declaration: ts.Declaration, name: string, seenAt: Spot, message: (member: string) => string): void {
    const owner = this.ownerOf(declaration)
    const spot = spotOf(declaration)
    const place: Place = { ...spot, message: message(owner === undefined ? `\`${name}\`` : `\`${name}\` of \`${owner}\``) }
    const key = `${place.fileName}:${place.line}:${place.message}`
    const known = this.found.get(key) ?? { ...place, seenIn: [] }
    this.found.set(key, known)
    if (!known.seenIn.some((s) => s.fileName === seenAt.fileName && s.line === seenAt.line)) known.seenIn.push(seenAt)
  }

  /** What the project calls the object or type with the member: `via()`, `options`, `CallOptions`. */
  private ownerOf(declaration: ts.Declaration): string | undefined {
    const { ts } = this
    for (let n: ts.Node = declaration.parent; !ts.isSourceFile(n); n = n.parent) {
      const name = nameOf(ts, n)
      // `const via = () => …`: the function has the name of the variable.
      if (ts.isFunctionLike(n)) return callOf(name ?? nameOf(ts, n.parent))
      if (name !== undefined) return name
    }

    return undefined
  }
}

const callOf = (name: string | undefined): string | undefined => name && `${name}()`

export function spotOf(node: ts.Node): Spot {
  const file = node.getSourceFile()

  return { fileName: file.fileName, line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1 }
}

/** The name of a declaration, when it is a plain one. */
function nameOf(ts: TS, n: ts.Node): string | undefined {
  const isNamed = (x: ts.Node): x is ts.NamedDeclaration =>
    ts.isFunctionLike(x) || ts.isVariableDeclaration(x) || ts.isParameter(x) || ts.isPropertyAssignment(x) || ts.isPropertyDeclaration(x) || ts.isPropertySignature(x) || ts.isInterfaceDeclaration(x) || ts.isTypeAliasDeclaration(x) || ts.isClassLike(x)
  const name = isNamed(n) ? n.name : undefined

  return name && (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) ? name.text : undefined
}
