import type ts from 'typescript'

type TS = typeof ts
/** `old?: …` in an interface, a type or a class of the project. */
export type OwnMember = ts.PropertySignature | ts.MethodSignature | ts.PropertyDeclaration

/**
 * An optional member with an old name, in a type of the project: a renamed result still fits that type, so TypeScript says
 * nothing and the member is never there again. It is decided by type, as in `NullWatch`: which way a result goes into the
 * type (an argument, a `yield`, a default, a cast through `unknown`) does not matter.
 */
export class OwnTypes {
  private readonly members: OwnMember[] = []
  /** The types of values, for each package that has them. */
  private readonly results = new Map<string, Set<ts.Type>>()

  constructor(
    private readonly ts: TS,
    private readonly checker: ts.TypeChecker,
    private readonly words: { has: (word: string) => boolean },
    private readonly packageOf: (fileName: string) => string,
  ) {}

  /** Find the members, then the types of all values that could go into one of them. */
  watch(files: readonly ts.SourceFile[]): void {
    for (const sf of files) this.walk(sf, (n) => this.addMember(n))
    if (this.members.length === 0) return
    for (const sf of files) {
      const name = this.packageOf(sf.fileName)
      const results = this.results.get(name) ?? new Set()
      this.results.set(name, results)
      this.walk(sf, (n) => this.addResult(n, results))
    }
  }

  /** Each member with the results that fit its type, from the packages that can run together with the one of the member. */
  fitting(among: (fileName: string) => ReadonlySet<string>): { member: OwnMember; name: string; types: ts.Type[] }[] {
    return this.members.map((member) => {
      const own = this.checker.getTypeAtLocation(member.parent)
      const results = new Set([...among(member.getSourceFile().fileName)].flatMap((name) => [...(this.results.get(name) ?? [])]))

      return { member, name: textOf(this.ts, member.name)!, types: [...results].filter((r) => this.fits(r, own)) }
    })
  }

  private walk(sf: ts.SourceFile, look: (node: ts.Node) => void): void {
    const visit = (n: ts.Node): void => {
      look(n)
      n.forEachChild(visit)
    }
    sf.forEachChild(visit)
  }

  private addMember(n: ts.Node): void {
    const { ts } = this
    if (!ts.isPropertySignature(n) && !ts.isMethodSignature(n) && !ts.isPropertyDeclaration(n)) return
    const name = textOf(ts, n.name)
    if (n.questionToken !== undefined && name !== undefined && this.words.has(name)) this.members.push(n)
  }

  private addResult(n: ts.Node, results: Set<ts.Type>): void {
    const { ts } = this
    const isNamed = ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isBindingElement(n)
    if (!isNamed && !ts.isCallExpression(n) && !ts.isPropertyAccessExpression(n)) return
    const type = this.checker.getNonNullableType(this.checker.getTypeAtLocation(n))
    for (const part of type.isUnion() ? type.types : [type]) if ((part.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) !== 0) results.add(part)
  }

  /** The parameters of a generic type are not known here, so there only the names have to fit. */
  private fits(result: ts.Type, own: ts.Type): boolean {
    if (this.checker.isTypeAssignableTo(result, own)) return true
    if (((own as ts.InterfaceType).typeParameters ?? own.aliasTypeArguments ?? []).length === 0) return false

    return own.getProperties().every((p) => (p.flags & this.ts.SymbolFlags.Optional) !== 0 || result.getProperty(p.name) !== undefined)
  }
}

function textOf(ts: TS, name: ts.PropertyName): string | undefined {
  return ts.isIdentifier(name) || ts.isStringLiteralLike(name) ? name.text : undefined
}
