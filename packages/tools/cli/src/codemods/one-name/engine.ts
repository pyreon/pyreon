import type ts from 'typescript'
import type { ByType, Exported, Hit } from './declarations'
import { type Edit, edited } from './edits'
import { Folding } from './fold'
import { OwnMembers, spotOf } from './members'
import { NullWatch } from './nulls'
import { OwnTypes } from './own-types'
import { isOnlyResult, isResult, type Name, newName, nowCalled, type Place, type RenameInput, unitOf } from './places'

export interface RenameOutput {
  files: { fileName: string; next: string; edits: readonly Edit[] }[]
  byHand: Place[]
}

/**
 * Rename by declaration: for each name of the table that occurs in a file, TypeScript says which type declared it, and
 * only a name that a row's type declares is changed. The same word of the app or of another library stays.
 */
export function renameNames(input: RenameInput): RenameOutput {
  return new Renamer(input).run()
}

class Renamer extends Folding {
  private grew = false
  private readonly nulls: NullWatch
  private readonly ownMembers: OwnMembers
  /** Members of the project's own types that a listed place names already. */
  private readonly told = new Set<ts.Node>()

  constructor(input: RenameInput) {
    super(input)
    this.nulls = new NullWatch(input.ts, this.checker)
    this.ownMembers = new OwnMembers(input.ts, input.files)
  }

  run(): RenameOutput {
    const out: RenameOutput = { files: [], byHand: [] }
    // This repository reads its own list; an app gets every comparison that could go wrong.
    if (!this.input.link) for (const sf of this.input.files) this.watchNulls(sf)
    // A linked property can make another object linked, so go round until nothing new turns up.
    do {
      this.grew = false
      out.files = []
      this.byHand = new Map()
      this.ownMembers.clear()
      for (const sf of this.input.files) this.renameFile(sf, out)
    } while (this.grew)
    if (!this.input.link) this.listOwnMembers()
    out.byHand = [...this.byHand.values(), ...this.ownMembers.places()]

    return out
  }

  /** An optional member of a type of the project that a renamed result fits: listed at the member, unless a place that fills it is. */
  private listOwnMembers(): void {
    const own = new OwnTypes(this.ts, this.checker, this.words, (f) => this.packageOf(f))
    own.watch(this.input.files)
    for (const { member, name, types } of own.fitting((f) => this.together.of(f))) {
      if (this.told.has(member)) continue
      const change = types.map((t) => this.hitIn(t, name)?.change).find((c) => c !== undefined && c.op !== 'empty' && isOnlyResult(c))
      if (change === undefined) continue
      this.file = member.getSourceFile()
      this.leave(member, `\`${name}\` is optional here, so TypeScript says nothing: if a result of ${change.pkg} goes into this type, it is ${nowCalled(change)}, so change it and what reads it`)
    }
  }

  private renameFile(sf: ts.SourceFile, out: RenameOutput): void {
    this.file = sf
    this.edits = []
    this.closing = []
    this.folded = this.foldedNames(sf)
    this.renameImports(sf)
    const visit = (node: ts.Node): void => {
      this.visit(node)
      node.forEachChild(visit)
    }
    sf.forEachChild(visit)
    this.edits.push(...this.closing)
    if (this.edits.length === 0) return
    const next = edited(sf.text, this.edits)
    if (this.parses(sf, next)) out.files.push({ fileName: sf.fileName, next, edits: this.edits })
    else this.leave(sf, 'the change would not parse, so this file is left as it is: change its names by hand')
  }

  private parses(sf: ts.SourceFile, next: string): boolean {
    const errors = (f: ts.SourceFile): number => (f as unknown as { parseDiagnostics: readonly unknown[] }).parseDiagnostics.length
    const after = this.ts.createSourceFile(sf.fileName, next, sf.languageVersion, false)

    return errors(after) <= errors(sf)
  }

  // ---- the walk ------------------------------------------------------------------------------------------------------

  private visit(node: ts.Node): void {
    const { ts } = this
    if (ts.isIdentifier(node)) return this.visitWord(node, node.text)
    if (ts.isStringLiteralLike(node)) {
      if (this.words.has(node.text)) this.visitText(node)

      return
    }
    if (ts.isCallExpression(node)) return this.visitCall(node)
    if (ts.isBinaryExpression(node)) return this.visitComparison(node)
    if (ts.isConditionalExpression(node)) return this.compareSides(node.whenTrue, node.whenFalse)
    if (ts.isCaseClause(node)) return this.visitCase(node)
    if (ts.isElementAccessExpression(node)) return this.visitComputedKey(node)
    if (ts.isImportTypeNode(node)) return this.visitImportType(node)
    if (ts.isModuleDeclaration(node)) return this.visitAugmentation(node)
    if (ts.isSpreadAssignment(node) || ts.isJsxSpreadAttribute(node)) this.visitSpread(node)
    this.visitHandedOver(node)
  }

  private visitWord(id: ts.Identifier, word: string): void {
    if (this.folded.has(word)) this.visitFoldedName(id, this.folded.get(word)!)
    if (this.foldable.has(word)) this.visitFoldedMember(id)
    if (!this.words.has(word)) return
    const { ts } = this
    const p = id.parent
    if (ts.isPropertyAccessExpression(p) && p.name === id) return this.renameAccess(p)
    if (ts.isQualifiedName(p) && p.right === id) return this.renameQualified(id)
    if (ts.isBindingElement(p) && (p.propertyName ?? p.name) === id) return this.renameBinding(p, id)
    if (ts.isJsxAttribute(p) && p.name === id) return this.renameJsxAttribute(p, id)
    const before = this.edits.length
    if (this.renameKey(id)) {
      if (!(this.input.link && ts.isShorthandPropertyAssignment(p) && this.edits.length === before)) return
    }
    if (this.input.link) this.renameOwnExport(id)
  }

  /** The key of an object literal, or a member of a type or class: `old: 1`, `'old': 1`, `['old']: 1`. `true`: it was one. */
  private renameKey(name: Name): boolean {
    const { ts } = this
    const key = ts.isComputedPropertyName(name.parent) ? name.parent : name
    const p = key.parent
    // A method of a class has the node kind of a method in an object literal.
    if (ts.isObjectLiteralElementLike(p) && ts.isObjectLiteralExpression(p.parent) && p.name === key) this.renameLiteralMember(p, name)
    else if (this.isMemberDeclaration(p) && p.name === key) this.renameDeclaration(p, name)
    else return false

    return true
  }

  /** This repository declares the exports it renames: the declaration and its uses in the same file. */
  private renameOwnExport(id: ts.Identifier): void {
    const { ts } = this
    const p = id.parent
    if (ts.isImportSpecifier(p) || ts.isExportSpecifier(p)) return
    const symbol = ts.isShorthandPropertyAssignment(p) ? this.checker.getShorthandAssignmentValueSymbol(p) : this.checker.getSymbolAtLocation(id)
    if (symbol?.declarations?.some((d) => d.getSourceFile() === this.file) !== true) return
    if ((symbol.flags & ts.SymbolFlags.Alias) !== 0) return
    const change = this.exportHit(symbol)
    if (change === undefined || change.toPkg !== undefined) return
    this.replace(id, ts.isShorthandPropertyAssignment(p) ? `${id.text}: ${change.to}` : change.to)
  }

  private isMemberDeclaration(n: ts.Node): n is ts.PropertySignature | ts.MethodSignature | ts.PropertyDeclaration | ts.MethodDeclaration | ts.AccessorDeclaration {
    const { ts } = this

    return ts.isPropertySignature(n) || ts.isMethodSignature(n) || ts.isPropertyDeclaration(n) || ts.isMethodDeclaration(n) || ts.isAccessor(n)
  }

  // ---- reads: `x.old`, `x['old']`, `{ old } = x` ---------------------------------------------------------------------

  private renameAccess(access: ts.PropertyAccessExpression): void {
    const word = access.name.text
    const symbol = this.checker.getSymbolAtLocation(access.name)
    const exported = this.isOwnAlias(symbol) ? undefined : this.exportHit(symbol)
    if (exported) return this.renameNamespaceMember(access.name, exported)
    const change = symbol ? this.sure(this.memberHit(symbol), access.name, word) : this.untyped(access, access.expression, word)
    if (change === undefined || change.op === 'empty') return
    if (change.op === 'scale') return this.leave(access.name, `\`${word}\` is ${nowCalled(change)}`)
    if (change.op !== 'call') return this.replace(access.name, change.to)
    if (this.isCallable(access)) return
    this.replace(access.name, `${change.to}()`)
    this.listNarrowed(access, change)
  }

  /** TypeScript remembers that `x.user` is not null after a test, but forgets it for `x.user()`. */
  private listNarrowed(read: ts.Expression, change: ByType): void {
    const { ts } = this
    if (/\.[mc]?jsx?$/.test(this.file.fileName)) return
    const symbol = this.checker.getSymbolAtLocation(ts.isPropertyAccessExpression(read) ? read.name : read)
    if (symbol === undefined) return
    const declared = this.checker.getTypeOfSymbol(symbol)
    if (this.checker.getNonNullableType(declared) === declared) return
    const here = this.checker.getTypeAtLocation(read)
    if (this.checker.getNonNullableType(here) !== here) return
    this.leave(read, `TypeScript does not remember a test of \`${newName(change)}\`: keep the value in a const and test that`)
  }

  /** The new form is there already: the value can be called, or is called. */
  private isCallable(access: ts.Expression): boolean {
    const p = access.parent
    if (this.ts.isCallExpression(p) && p.expression === access) return true

    return this.checker.getNonNullableType(this.checker.getTypeAtLocation(access)).getCallSignatures().length > 0
  }

  private renameNamespaceMember(name: ts.MemberName, change: Exported): void {
    if (change.toPkg) this.leaveMoved(name, change)
    else this.replace(name, change.to)
  }

  private leaveMoved(name: ts.Node, change: Exported): void {
    this.leave(name, `\`${change.from}\` is \`${change.to}\` of \`${change.toPkg}\` now: import it from there`)
  }

  private renameQualified(id: ts.Identifier): void {
    const symbol = this.checker.getSymbolAtLocation(id)
    const change = this.isOwnAlias(symbol) ? undefined : this.exportHit(symbol)
    if (change) this.renameNamespaceMember(id, change)
  }

  private renameBinding(element: ts.BindingElement, id: Name): void {
    const { ts } = this
    if (!ts.isObjectBindingPattern(element.parent)) return
    const type = this.checker.getTypeAtLocation(element.parent)
    const word = id.text
    const property = this.checker.getPropertyOfType(type, word)
    const exported = this.isOwnAlias(property) ? undefined : this.exportHit(property)
    if (exported) {
      if (exported.toPkg) this.leaveMoved(id, exported)
      else this.replaceBindingName(element, id, exported.to)

      return
    }
    // `({ old }) => …` in plain JavaScript: the pattern is all that TypeScript knows about the value.
    const isBlind = this.isUnknown(type) || (property?.declarations?.every((d) => ts.isBindingElement(d)) ?? false)
    if (isBlind) return void this.untypedWord(id, word)
    const change = this.sure(this.hitIn(type, word), id, word)
    if (change === undefined || change.op === 'empty') return
    if (change.op === 'call') return this.callBound(element, id, change, property)
    if (change.op === 'scale') return this.leave(id, `\`${word}\` is ${nowCalled(change)}`)
    const [outer, inner] = change.to.split('.')
    if (inner === undefined) return this.replaceBindingName(element, id, change.to)
    const local = this.file.text.slice(element.name.getStart(this.file), element.getEnd())
    this.edits.push({ start: element.getStart(this.file), end: element.getEnd(), text: `${outer}: { ${inner}: ${local} }` })
  }

  private replaceBindingName(element: ts.BindingElement, id: Name, to: string): void {
    if (element.propertyName) this.replaceName(id, to)
    else this.replace(id, `${to}: ${id.text}`)
  }

  /** `const { user } = useAuth()`: `user` was a value and is an accessor, so every read of the variable becomes a call. */
  private callBound(element: ts.BindingElement, id: Name, change: ByType, property: ts.Symbol | undefined): void {
    const type = property && this.checker.getTypeOfSymbolAtLocation(property, id)
    if (type && this.checker.getNonNullableType(type).getCallSignatures().length > 0) return
    const home = this.homeOf(element)
    const uses = home && this.usesOf(element, home)
    if (uses === undefined) return this.leave(id, `\`${id.text}\` is an accessor now: call it where you read it`)
    if (newName(change) !== `${id.text}()`) this.replaceBindingName(element, id, newName(change).slice(0, -2))
    for (const use of uses) this.callUse(use, home!, change)
  }

  /** The function a plain `const { x } = …` belongs to; nothing for a module variable, a `let`, a parameter or a default. */
  private homeOf(element: ts.BindingElement): ts.Node | undefined {
    const { ts } = this
    const declaration = element.parent.parent
    const plain = element.initializer === undefined && element.dotDotDotToken === undefined && ts.isIdentifier(element.name)
    if (!plain || !ts.isVariableDeclaration(declaration)) return undefined
    if ((ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) === 0) return undefined

    return this.functionOf(declaration)
  }

  private functionOf(node: ts.Node): ts.Node | undefined {
    return this.ts.findAncestor(node.parent, (n) => this.ts.isFunctionLike(n))
  }

  /** Every use of the variable, or `undefined` when one of them cannot become a call. */
  private usesOf(element: ts.BindingElement, home: ts.Node): ts.Identifier[] | undefined {
    const { ts } = this
    const name = element.name as ts.Identifier
    const symbol = this.checker.getSymbolAtLocation(name)
    const uses: ts.Identifier[] = []
    let sure = true
    const visit = (n: ts.Node): void => {
      if (ts.isIdentifier(n) && n !== name && n.text === name.text && this.refersTo(n, symbol)) {
        uses.push(n)
        if (ts.isTypeQueryNode(n.parent) || ts.isExportSpecifier(n.parent)) sure = false
      }
      n.forEachChild(visit)
    }
    visit(home)

    return sure ? uses : undefined
  }

  private refersTo(id: ts.Identifier, symbol: ts.Symbol | undefined): boolean {
    const p = id.parent
    if (this.ts.isShorthandPropertyAssignment(p)) return this.checker.getShorthandAssignmentValueSymbol(p) === symbol

    return this.checker.getSymbolAtLocation(id) === symbol
  }

  private callUse(use: ts.Identifier, home: ts.Node, change: ByType): void {
    // Called already: the file was migrated before the new packages were installed.
    if (this.ts.isCallExpression(use.parent) && use.parent.expression === use) return
    if (this.ts.isShorthandPropertyAssignment(use.parent)) this.insert(use.getEnd(), `: ${use.text}()`)
    else this.insert(use.getEnd(), '()')
    this.listNarrowed(use, change)
    // Inside a handler or an effect the old variable kept the value from the first run of the component.
    if (this.functionOf(use) !== home) this.leave(use, `\`${use.text}()\` is read when this function runs: before, it was the value from when the component was set up`)
  }

  // ---- writes: `{ old: 1 }`, `<A old={1}>` ---------------------------------------------------------------------------

  private renameLiteralMember(member: ts.ObjectLiteralElementLike, id: Name): void {
    const { ts } = this
    const literal = member.parent
    if (!ts.isObjectLiteralExpression(literal)) return
    const change = this.literalHit(literal, member, id)
    if (change === undefined) return
    if (change.op === 'empty') return this.leaveNullGiven(member, id)
    if (change.to !== change.from && literal.properties.some((p) => this.brings(p, change.to))) return this.leaveBoth(id, change)
    if (change.op === 'call') return this.leaveValueGiven(member, id, change)
    if (change.op === 'scale') return this.scaleMember(member, id, change)
    if (change.to.includes('.')) return this.leave(id, `\`${id.text}\` is \`${change.to}\` now`)
    if (ts.isShorthandPropertyAssignment(member)) return this.replace(id, `${change.to}: ${id.text}`)
    this.replaceName(id, change.to)
  }

  /** Whether a member of an object, or an object that is spread into it, has the name `word`. */
  private brings(member: ts.ObjectLiteralElementLike | ts.JsxAttributeLike, word: string): boolean {
    const { ts } = this
    if (ts.isSpreadAssignment(member) || ts.isJsxSpreadAttribute(member)) return this.propertiesOf(this.checker.getTypeAtLocation(member.expression), word).length > 0
    const name = member.name && ts.isComputedPropertyName(member.name) ? member.name.expression : member.name

    return name !== undefined && (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) && name.text === word && !(member.name !== name && ts.isIdentifier(name))
  }

  /** `{ old: 1, new: 2 }`: one of the two has to go, and only the author knows which. */
  private leaveBoth(id: Name, change: ByType): void {
    this.leave(id, `\`${id.text}\` is ${nowCalled(change)}, and both names stand here: keep one`)
  }

  /** `{ user: null }` where a result is written by hand (a test, a story): `user` is a function there now. */
  private leaveValueGiven(member: ts.ObjectLiteralElementLike, id: Name, change: ByType): void {
    const { ts } = this
    const isFunction = ts.isMethodDeclaration(member) || (ts.isPropertyAssignment(member) && this.checker.getTypeAtLocation(member.initializer).getCallSignatures().length > 0)
    if (!isFunction) this.leave(id, `\`${id.text}\` is ${nowCalled(change)}: give a function that returns the value`)
  }

  /** `{ error: () => null }` where a result is written by hand. */
  private leaveNullGiven(member: ts.ObjectLiteralElementLike, id: Name): void {
    const hasNull = (n: ts.Node): boolean => n.kind === this.ts.SyntaxKind.NullKeyword || n.forEachChild(hasNull) === true
    if (hasNull(member)) this.leave(id, `\`${id.text}\` gives \`undefined\` now, not \`null\`, when there is nothing`)
  }

  /**
   * Another unit: the name changes only together with a number that is written right there. A variable can hold the new
   * unit already, or hold it once its author has followed the list.
   */
  private scaleMember(member: ts.ObjectLiteralElementLike, id: Name, change: Extract<ByType, { op: 'scale' }>): void {
    const { ts } = this
    const value = ts.isPropertyAssignment(member) ? member.initializer : undefined
    // `({ old: target } = x)` reads the option, it does not give it.
    if (value === undefined || this.isPattern(member.parent) || !this.isWrittenNumber(value)) return this.leave(id, `\`${id.text}\` is ${nowCalled(change)}`)
    this.replaceName(id, change.to)
    this.scale(value, change.factor)
  }

  private isPattern(literal: ts.Node): boolean {
    const p = literal.parent
    if (this.ts.isBinaryExpression(p) && p.left === literal && p.operatorToken.kind === this.ts.SyntaxKind.EqualsToken) return true

    return this.ts.isForOfStatement(p) && p.initializer === literal
  }

  /** `60`, `15 * 60`. */
  private isWrittenNumber(value: ts.Expression): boolean {
    const { ts } = this
    if (ts.isParenthesizedExpression(value)) return this.isWrittenNumber(value.expression)
    if (ts.isBinaryExpression(value)) return /^[-+*/]$/.test(value.operatorToken.getText(this.file)) && this.isWrittenNumber(value.left) && this.isWrittenNumber(value.right)

    return ts.isNumericLiteral(value)
  }

  private literalHit(literal: ts.ObjectLiteralExpression, member: ts.ObjectLiteralElementLike, id: Name): ByType | undefined {
    const own = this.memberHit(this.checker.getSymbolAtLocation(id))
    if (own) return own.change
    const context = this.contextOf(literal)
    const isTyped = context !== undefined && !this.isUnknown(context)
    const hit = isTyped ? this.hitIn(context, id.text) : undefined
    if (hit) return this.sure(hit, id, id.text)
    const given = this.propsGiven(literal)
    const prop = given && this.propHit(given.props, id.text)
    // The function, or the type that the component is cast to, declares this name, whatever the component calls it.
    const isOwn = isTyped && this.isDeclaredIn(context, id.text)
    if (isOwn && (prop === undefined || !given!.isElement)) return undefined
    if (prop === undefined && given?.isElement === true && given.props.every((p) => this.takesAnything(p))) return this.input.link ? undefined : this.untypedWord(member, id.text)
    if (prop === undefined) return isTyped ? undefined : this.untypedLiteral(literal, member, id.text)
    if (given!.isElement && !isOwn) return this.sure(prop, id, id.text)
    this.leave(id, `\`${id.text}\` is ${nowCalled(prop.change)}, if this object holds the props of \`${given!.component}\``)

    return undefined
  }

  /** Whether a type has the name from a declaration, and not from an object that the call itself is given. */
  private isDeclaredIn(type: ts.Type, name: string): boolean {
    return this.propertiesOf(type, name).some((s) => s.declarations?.some((d) => !this.ts.isObjectLiteralExpression(d.parent)) === true)
  }

  /**
   * The props of the component in `h(List, value)`, one type for each of its overloads. `h` takes any name for a generic
   * component, so only the component says which names are its own. `isElement` is false for another function that gets a
   * component and an object.
   */
  private propsGiven(value: ts.Expression): { props: ts.Type[]; component: string; isElement: boolean } | undefined {
    const { ts } = this
    let argument: ts.Node = value
    // `{ … } as Props`, `isOpen ? { … } : { … }`
    while (ts.isAsExpression(argument.parent) || ts.isSatisfiesExpression(argument.parent) || ts.isParenthesizedExpression(argument.parent) || (ts.isConditionalExpression(argument.parent) && argument.parent.condition !== argument)) argument = argument.parent
    const call = argument.parent
    if (!ts.isCallExpression(call) || call.arguments[1] !== argument) return undefined
    const component = this.unwrapped(call.arguments[0]!)
    const props = this.propsOf(component)

    return props.length === 0 ? undefined : { props, component: component.getText(this.file).slice(0, 40), isElement: this.makesElement(call.expression) }
  }

  /**
   * `h`, `jsx`, `createElement` of Pyreon, React or Preact, by what the file imports. Another function with such a name
   * (of the app, of a library, a parameter, a method) can read the object itself.
   */
  private makesElement(callee: ts.Expression): boolean {
    const { ts } = this
    const isMember = ts.isPropertyAccessExpression(callee)
    const name = isMember ? callee.name : callee
    const root = isMember ? callee.expression : callee
    if (!ts.isIdentifier(name) || !ts.isIdentifier(root)) return false
    const from = this.checker.getSymbolAtLocation(root)?.declarations?.[0]
    const statement = from && ts.findAncestor(from, ts.isImportDeclaration)
    if (from === undefined || statement === undefined || !ts.isStringLiteral(statement.moduleSpecifier)) return false
    // `React.createElement`: the default or the whole module. `h as el`: the name the module gives it.
    if (isMember === ts.isImportSpecifier(from)) return false
    if (!MAKES_ELEMENTS.has(ts.isImportSpecifier(from) ? (from.propertyName ?? from.name).text : name.text)) return false
    if (HAS_ELEMENTS.test(statement.moduleSpecifier.text)) return true
    const real = this.resolved(this.checker.getSymbolAtLocation(name))?.declarations ?? []

    // `./jsx`, which passes on the function of such a package.
    return real.length > 0 && real.every((d) => (ts.isFunctionDeclaration(d) || ts.isVariableDeclaration(d)) && HAS_ELEMENTS.test(this.packageOf(d.getSourceFile().fileName)))
  }

  /** A prop in all overloads of a component. One that takes any name, or has a name of its own, makes it unsure. */
  private propHit(props: readonly ts.Type[], name: string): Hit<ByType> | undefined {
    const found = props.map((p) => this.propertiesOf(p, name))
    const hit = this.hitOf(found.flat())
    const isOpen = props.some((p, i) => found[i]!.length === 0 && (this.isUnknown(p) || this.isOpen(p)))

    return hit && { change: hit.change, whole: hit.whole && !isOpen }
  }

  /** `Box as ComponentFn`, a component without types: its props have no names of their own. */
  private takesAnything(props: ts.Type): boolean {
    return this.isUnknown(props) || (this.isOpen(props) && this.checker.getPropertiesOfType(props).length === 0)
  }

  /** `value` of `(value as never)`. */
  private unwrapped(value: ts.Expression): ts.Expression {
    const { ts } = this

    return ts.isAsExpression(value) || ts.isSatisfiesExpression(value) || ts.isParenthesizedExpression(value) || ts.isNonNullExpression(value) ? this.unwrapped(value.expression) : value
  }

  /** `h(List, options)`, `h(List, { ...options })`: the object is built elsewhere, so it is compared and listed. */
  private compareWithProps(value: ts.Expression, holder: ts.Expression = value): void {
    if (this.ts.isObjectLiteralExpression(this.unwrapped(value))) return
    const given = this.propsGiven(holder)
    if (given && (given.isElement || !this.isUnknown(this.checker.getTypeAtLocation(value)))) for (const p of given.props) this.compare(value, p)
  }

  /** The type an object literal is written for; for `({ a: b } = value)` the type of `value`. */
  private contextOf(literal: ts.ObjectLiteralExpression): ts.Type | undefined {
    const p = literal.parent
    const target = this.ts.isBinaryExpression(p) && p.left === literal
    // `{ … } as unknown as T`: written for `T`.
    let outer: ts.Node = p
    while (this.ts.isAsExpression(outer) && this.ts.isAsExpression(outer.parent)) outer = outer.parent
    if (outer !== p && this.ts.isAsExpression(outer)) return this.checker.getTypeFromTypeNode(outer.type)

    return target ? this.checker.getTypeAtLocation(p.right) : this.checker.getContextualType(literal)
  }

  private untypedLiteral(literal: ts.ObjectLiteralExpression, member: ts.ObjectLiteralElementLike, word: string): ByType | undefined {
    const call = literal.parent
    if (!this.ts.isCallExpression(call) || call.expression === literal) return undefined

    // `make({ old: 1 })`, where `make` is typed and its parameter is not.
    return this.input.link ? this.untyped(member, call.expression, word) : this.untypedWord(member, word)
  }

  /** `60` → `60_000`, `15 * 60` → `15 * 60 * 1000`, `60 + 5` → `(60 + 5) * 1000`. */
  private scale(value: ts.Expression, factor: number): void {
    const { ts } = this
    if (ts.isNumericLiteral(value)) return this.replace(value, grouped(Number(value.text) * factor))
    const simple = ts.isParenthesizedExpression(value) || (ts.isBinaryExpression(value) && /^[*/]$/.test(value.operatorToken.getText(this.file)))
    if (!simple) this.insert(value.getStart(this.file), '(')
    this.insert(value.getEnd(), `${simple ? '' : ')'} * ${factor}`)
  }

  private renameJsxAttribute(attribute: ts.JsxAttribute, id: ts.Identifier): void {
    const attributes = attribute.parent
    const props = this.propsOf(attributes.parent.tagName)
    const context = this.checker.getContextualType(attributes) ?? props[0]
    const hit = this.propHit(props, id.text) ?? this.hitIn(context, id.text)
    const blind = hit === undefined && context !== undefined && this.isUnknown(context)
    const change = blind ? this.untyped(id, attributes.parent.tagName as ts.Expression, id.text) : this.sure(hit, id, id.text)
    if (change === undefined || change.op === 'empty') return
    if (attributes.properties.some((p) => this.brings(p, change.to))) return this.leaveBoth(id, change)
    if (change.op === 'member' && !change.to.includes('.')) this.replace(id, change.to)
    else this.leave(id, `\`${id.text}\` is ${nowCalled(change)}`)
  }

  /** The props of a component: one type for each overload, and for each component that `isOpen ? A : B` can be. */
  private propsOf(component: ts.Node): ts.Type[] {
    const type = this.checker.getTypeAtLocation(component)

    return (type.isUnion() ? type.types : [type]).flatMap((t) => t.getCallSignatures()).flatMap((s) => {
      const first = s.getParameters()[0]

      return first ? [this.checker.getTypeOfSymbolAtLocation(first, component)] : []
    })
  }

  // ---- declarations: an interface that extends a renamed one, a class that implements it -----------------------------

  private renameDeclaration(member: ts.ClassElement | ts.TypeElement, id: Name): void {
    const change = this.memberHit(this.checker.getSymbolAtLocation(id))?.change ?? this.inheritedHit(member, id)
    if (change?.op === 'member' && !change.to.includes('.')) return this.replaceName(id, change.to)
    if (change !== undefined && change.op !== 'empty') this.leave(id, `\`${id.text}\` is ${nowCalled(change)}, with another type or shape`)
  }

  private inheritedHit(member: ts.Node, id: Name): ByType | undefined {
    const { ts } = this
    const owner = member.parent
    if (!ts.isInterfaceDeclaration(owner) && !ts.isClassLike(owner)) return undefined
    for (const clause of owner.heritageClauses ?? []) {
      for (const base of clause.types) {
        const hit = this.hitIn(this.checker.getTypeAtLocation(base), id.text)
        if (hit) return hit.change
      }
    }

    return undefined
  }

  // ---- names as text: `x['old']`, `T['old']`, `Pick<T, 'old'>`, `'old' in x` -----------------------------------------

  private visitText(text: ts.StringLiteralLike): void {
    const { ts } = this
    const p = text.parent
    if (ts.isBindingElement(p) && p.propertyName === text) return this.renameBinding(p, text)
    if (ts.isComputedPropertyName(p) && ts.isBindingElement(p.parent)) return this.renameBinding(p.parent, text)
    if (this.renameKey(text)) return
    const subject = this.subjectOf(text)
    if (subject === undefined) return this.visitNameGiven(text)
    const change = this.sure(this.hitIn(subject, text.text), text, text.text)
    if (change === undefined || change.op === 'empty') return
    const plain = change.op === 'member' && !change.to.includes('.')
    if (!plain) return this.leave(text, `\`${text.text}\` is ${nowCalled(change)}`)
    if (ts.isElementAccessExpression(p) || ts.isLiteralTypeNode(p) || ts.isBinaryExpression(p)) this.replaceText(text, change.to)
  }

  /** `splitProps(props, ['old'])`, `pick(options, 'old')`: a name next to a value that has it. */
  private visitNameGiven(text: ts.StringLiteralLike): void {
    const { ts } = this
    const given = ts.isArrayLiteralExpression(text.parent) ? text.parent : text
    const call = given.parent
    if (this.input.link || !ts.isCallExpression(call) || given === call.expression) return
    for (const other of call.arguments) {
      if (other === given) continue
      const change = this.hitIn(this.checker.getTypeAtLocation(other), text.text)?.change
      if (change && change.op !== 'empty') return this.leave(text, `\`${text.text}\` is ${nowCalled(change)}`)
    }
  }

  /** The type whose member a string names. */
  private subjectOf(text: ts.StringLiteralLike): ts.Type | undefined {
    const { ts } = this
    const p = text.parent
    if (ts.isElementAccessExpression(p) && p.argumentExpression === text) return this.checker.getTypeAtLocation(p.expression)
    if (ts.isBinaryExpression(p) && p.left === text && p.operatorToken.kind === ts.SyntaxKind.InKeyword) return this.checker.getTypeAtLocation(p.right)
    if (!ts.isLiteralTypeNode(p)) return undefined
    const holder = ts.isUnionTypeNode(p.parent) ? p.parent.parent : p.parent
    if (ts.isIndexedAccessTypeNode(holder)) return this.checker.getTypeFromTypeNode(holder.objectType)
    const picks = ts.isTypeReferenceNode(holder) && ts.isIdentifier(holder.typeName) && /^(?:Pick|Omit)$/.test(holder.typeName.text)
    const from = picks ? holder.typeArguments?.[0] : undefined

    return from && this.checker.getTypeFromTypeNode(from)
  }

  // ---- `null` became `undefined` -------------------------------------------------------------------------------------

  private visitComparison(node: ts.BinaryExpression): void {
    const { SyntaxKind } = this.ts
    const kind = node.operatorToken.kind
    // TypeScript has no contextual type for the right side of `this.form = form` in every position: ask for the left one.
    if (kind === SyntaxKind.EqualsToken && !this.input.link && !this.ts.isObjectLiteralExpression(node.left) && !this.ts.isArrayLiteralExpression(node.left)) return this.compareAssigned(node)
    if (kind === SyntaxKind.QuestionQuestionToken || kind === SyntaxKind.BarBarToken) return this.compareSides(node.left, node.right)
    if (kind !== SyntaxKind.EqualsEqualsEqualsToken && kind !== SyntaxKind.ExclamationEqualsEqualsToken) return
    if (node.right.kind === SyntaxKind.NullKeyword) this.replaceNull(node.right, node.left)
    if (node.left.kind === SyntaxKind.NullKeyword) this.replaceNull(node.left, node.right)
  }

  private compareAssigned({ left, right }: ts.BinaryExpression): void {
    if (this.mayMatter(this.checker.getTypeAtLocation(right))) this.compare(right, this.checker.getTypeAtLocation(left))
  }

  /** `switch (q.error()) { case null: … }`. */
  private visitCase(clause: ts.CaseClause): void {
    if (clause.expression.kind === this.ts.SyntaxKind.NullKeyword) this.replaceNull(clause.expression, clause.parent.parent.expression)
  }

  /** `Object.is(x, null)`, `[null, 'a'].includes(x)`. */
  private visitNullArgument(call: ts.CallExpression): void {
    const { ts } = this
    const callee = call.expression
    const [first, second] = call.arguments
    if (!ts.isPropertyAccessExpression(callee) || first === undefined) return
    const isNull = (n: ts.Node | undefined): boolean => n?.kind === ts.SyntaxKind.NullKeyword
    if (callee.name.text === 'is' && callee.expression.getText(this.file) === 'Object' && second) {
      if (isNull(second)) this.replaceNull(second, first)
      if (isNull(first)) this.replaceNull(first, second)
    }
    const list = callee.expression
    if (/^(?:includes|indexOf)$/.test(callee.name.text) && ts.isArrayLiteralExpression(list) && list.elements.some(isNull)) this.leaveNull(call, first, true)
  }

  private replaceNull(empty: ts.Expression, value: ts.Expression): void {
    if (this.givesEmpty(value)) this.replace(empty, 'undefined')
    else this.leaveNull(empty, value, false)
  }

  /** Not a direct comparison: list it when the other side can be such a value. */
  private leaveNull(at: ts.Node, value: ts.Expression, isSure: boolean): void {
    const { ts } = this
    const say = 'compare with `== null`, or with `undefined`'
    if ((isSure && this.givesEmpty(value)) || (!this.input.link && this.nulls.mayHold(value, this.together.of(this.file.fileName)))) {
      return this.leave(at, `\`${value.getText(this.file).slice(0, 40)}\` can be a value that is \`undefined\` now, not \`null\`, when there is none: ${say}`)
    }
    const callee = ts.isCallExpression(value) ? value.expression : value
    if (!ts.isPropertyAccessExpression(callee) || !this.isUnknown(this.checker.getTypeAtLocation(callee.expression))) return
    const word = callee.name.text
    const pkgs = this.packagesWith(word).filter((p) => [...this.members].some(([key, c]) => key.startsWith(`${p}|`) && c.from === word && isEmptyNow(c)))
    if (pkgs.length > 0) this.leave(at, `\`${word}\` of a value without a type: if it comes from ${pkgs.join(' or ')}, it gives \`undefined\` now, not \`null\`: ${say}`)
  }

  /** Remember what the changed accessors of a file give. */
  private watchNulls(sf: ts.SourceFile): void {
    const { ts } = this
    const name = this.packageOf(sf.fileName)
    const visit = (n: ts.Node): void => {
      const isRead = ts.isPropertyAccessExpression(n) ? this.isEmptyField(n) : ts.isBindingElement(n) && this.isEmptyNowBound(n)
      if (isRead) this.nulls.add(this.checker.getTypeAtLocation(n), name)
      n.forEachChild(visit)
    }
    sf.forEachChild(visit)
  }

  private isEmptyNowBound(element: ts.BindingElement): boolean {
    const change = this.boundChange(element)

    return change !== undefined && isEmptyNow(change)
  }

  /** `q.error()`, `error()` out of `const { error } = q`, or a `const` that holds one of them. */
  private givesEmpty(value: ts.Expression): boolean {
    const { ts } = this
    if (ts.isParenthesizedExpression(value) || ts.isAsExpression(value) || ts.isSatisfiesExpression(value) || ts.isNonNullExpression(value)) return this.givesEmpty(value.expression)
    if (ts.isCallExpression(value)) return this.isEmptyAccessor(value.expression)
    if (ts.isPropertyAccessExpression(value)) return this.isEmptyField(value)
    if (!ts.isIdentifier(value)) return false
    const declaration = this.checker.getSymbolAtLocation(value)?.valueDeclaration
    if (declaration !== undefined && ts.isBindingElement(declaration)) return this.boundChange(declaration)?.op === 'call' && this.isEmptyBinding(declaration)
    if (declaration === undefined || !ts.isVariableDeclaration(declaration)) return false
    const fixed = (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0 && declaration.type === undefined

    return fixed && declaration.initializer !== undefined && this.givesEmpty(declaration.initializer)
  }

  private isEmptyField(access: ts.PropertyAccessExpression): boolean {
    const hit = this.words.has(access.name.text) ? this.memberHit(this.checker.getSymbolAtLocation(access.name)) : undefined

    return hit?.whole === true && isEmptyNow(hit.change)
  }

  private isEmptyAccessor(callee: ts.Expression): boolean {
    const { ts } = this
    if (ts.isPropertyAccessExpression(callee)) {
      if (callee.name.text === 'peek') return this.isEmptyAccessor(callee.expression)

      return this.isEmptyField(callee)
    }
    if (!ts.isIdentifier(callee)) return false
    const declaration = this.checker.getSymbolAtLocation(callee)?.valueDeclaration

    return declaration !== undefined && ts.isBindingElement(declaration) && this.boundChange(declaration)?.op === 'empty'
  }

  private isEmptyBinding(element: ts.BindingElement): boolean {
    const change = this.boundChange(element)

    return change !== undefined && isEmptyNow(change) && this.homeOf(element) !== undefined
  }

  /** The change of the property a destructured variable was taken from. */
  private boundChange(element: ts.BindingElement): ByType | undefined {
    if (!this.ts.isObjectBindingPattern(element.parent)) return undefined
    const name = element.propertyName ?? element.name
    const property = this.ts.isStringLiteralLike(name) ? name.text : name.getText()
    const hit = this.words.has(property) ? this.hitIn(this.checker.getTypeAtLocation(element.parent), property) : undefined

    return hit?.whole === true ? hit.change : undefined
  }

  /** `expect(q.error()).toBeNull()`: a test says it with a matcher. */
  private visitMatcher(call: ts.CallExpression): void {
    const { ts } = this
    const matcher = call.expression
    if (!ts.isPropertyAccessExpression(matcher)) return
    let subject = matcher.expression
    if (ts.isPropertyAccessExpression(subject) && subject.name.text === 'not') subject = subject.expression
    if (!ts.isCallExpression(subject) || !ts.isIdentifier(subject.expression) || subject.expression.text !== 'expect') return
    const value = subject.arguments[0]
    if (value === undefined) return
    const only = call.arguments[0]
    const isToNull = /^to(?:Be|Equal|StrictEqual)$/.test(matcher.name.text) && only?.kind === ts.SyntaxKind.NullKeyword
    if (isToNull) return this.replaceNull(only, value)
    if (matcher.name.text !== 'toBeNull') return this.visitExpectedNames(matcher.name.text, only, value)
    if (this.givesEmpty(value)) this.replace(matcher.name, 'toBeUndefined')
    else this.leaveNull(matcher.name, value, false)
  }

  /** `expect(form).toHaveProperty('old')`, `expect(form).toMatchObject({ old: … })`: names that no type holds together. */
  private visitExpectedNames(matcher: string, expected: ts.Expression | undefined, value: ts.Expression): void {
    const { ts } = this
    if (expected === undefined) return
    if (matcher === 'toHaveProperty' && ts.isStringLiteralLike(expected)) this.leaveOldName(expected, expected.text, value)
    if (!/^to(?:MatchObject|Equal|StrictEqual)$/.test(matcher) || !ts.isObjectLiteralExpression(expected)) return
    for (const { name } of expected.properties) if (name && (ts.isIdentifier(name) || ts.isStringLiteralLike(name))) this.leaveOldName(name, name.text, value)
  }

  private leaveOldName(at: ts.Node, word: string, holder: ts.Expression): void {
    const change = this.words.has(word) ? this.hitIn(this.checker.getTypeAtLocation(holder), word)?.change : undefined
    if (change && change.op !== 'empty') this.leave(at, `\`${word}\` is ${nowCalled(change)}`)
  }

  // ---- positional arguments became one options object -----------------------------------------------------------------

  private visitCall(call: ts.CallExpression): void {
    this.visitMatcher(call)
    this.visitNullArgument(call)
    this.visitModule(call)
    this.visitMock(call)
    this.visitAssign(call)
    for (const argument of call.arguments) this.compareWithContext(argument)
    if (this.args.size === 0) return
    // `useIdle(…)`, and `hooks.useIdle(…)` after `import * as hooks` or `await import()`.
    const callee = this.ts.isPropertyAccessExpression(call.expression) ? call.expression.name : call.expression
    if (!this.ts.isIdentifier(callee)) return
    const symbol = this.resolved(this.checker.getSymbolAtLocation(callee))
    if (symbol === undefined || (symbol.flags & (this.ts.SymbolFlags.Function | this.ts.SymbolFlags.Variable)) === 0) return
    const change = this.argsOf(symbol)
    if (change) this.foldArguments(call, change)
  }

  // ---- an object that was built elsewhere ----------------------------------------------------------------------------

  /** `{ ...opts }`, `<A {...opts}>`: the spread object brings a renamed property along. */
  private visitSpread(node: ts.SpreadAssignment | ts.JsxSpreadAttribute): void {
    const { ts } = this
    const context = ts.isSpreadAssignment(node) ? this.checker.getContextualType(node.parent) : this.checker.getContextualType(node.parent)
    if (context) this.compare(node.expression, context)
    if (ts.isSpreadAssignment(node)) this.compareWithProps(node.expression, node.parent)
  }

  private visitHandedOver(node: ts.Node): void {
    const { ts } = this
    // `const { a } = make()`: the pattern is no type that the value has to fit.
    if (ts.isVariableDeclaration(node) && !ts.isIdentifier(node.name)) return
    const handed = ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node) ? node.initializer : ts.isReturnStatement(node) || ts.isJsxExpression(node) ? node.expression : undefined
    if (handed) this.compareWithContext(handed)
    else if (!this.input.link) this.visitMoreHandedOver(node)
  }

  /** A class field, the body of `() => form`, `{ form }`, `[form]`, `form as Loose`. */
  private visitMoreHandedOver(node: ts.Node): void {
    const { ts } = this
    if (ts.isPropertyDeclaration(node) && node.initializer) this.compareWithContext(node.initializer)
    if (ts.isArrowFunction(node) && !ts.isBlock(node.body)) this.compareWithContext(node.body)
    if (ts.isArrayLiteralExpression(node)) for (const element of node.elements) this.compareWithContext(element)
    if (ts.isShorthandPropertyAssignment(node)) this.compareWithContext(node.name)
    if ((ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) && this.mayMatter(this.checker.getTypeAtLocation(node.expression))) this.compare(node.expression, this.checker.getTypeFromTypeNode(node.type))
  }

  private compareWithContext(value: ts.Expression): void {
    const { ts } = this
    if (!this.input.link && (ts.isParenthesizedExpression(value) || ts.isNonNullExpression(value) || ts.isAwaitExpression(value))) return this.compareWithContext(value.expression)
    if (!this.input.link && ts.isConditionalExpression(value)) {
      this.compareWithContext(value.whenTrue)

      return this.compareWithContext(value.whenFalse)
    }
    if (!(ts.isIdentifier(value) || ts.isPropertyAccessExpression(value) || ts.isCallExpression(value) || ts.isAsExpression(value))) return
    // Cheap first: the expected type of an argument needs the whole call resolved, and few values have one of the names.
    const type = this.checker.getTypeAtLocation(value)
    if (this.isUnknown(type) ? this.input.link : !this.mayMatter(type) && (this.input.link || !this.argumentsOf(type).some((t) => this.mayMatter(t)))) return
    const context = this.checker.getContextualType(value)
    if (context) this.compare(value, context)
    this.compareWithProps(value)
  }

  /** `Object.assign(options, { old: 1 })`. */
  private visitAssign(call: ts.CallExpression): void {
    const [target, ...sources] = call.arguments
    if (target === undefined || call.expression.getText(this.file) !== 'Object.assign') return
    const type = this.checker.getTypeAtLocation(target)
    for (const source of sources) if (!this.ts.isSpreadElement(source)) this.compare(source, type)
  }

  /** `result[key]`: the key is an old name, perhaps. */
  private visitComputedKey(access: ts.ElementAccessExpression): void {
    const key = access.argumentExpression
    if (this.input.link || this.ts.isStringLiteralLike(key) || this.ts.isNumericLiteral(key)) return
    const type = this.checker.getTypeAtLocation(access.expression)
    if (this.isUnknown(type) || !this.mayMatter(type)) return
    const old = this.wordsOf(type).flatMap((w) => this.hitIn(type, w)?.change ?? []).filter((c) => c.op !== 'empty')
    if (old.length > 0) this.leave(key, `the name in \`${key.getText(this.file).slice(0, 40)}\` can be an old one: ${old.slice(0, 3).map((c) => `\`${c.from}\` is ${nowCalled(c)}`).join(', ')}`)
  }

  private readonly matters = new Map<ts.Type, boolean>()

  /** Whether a type has a member with one of the names, whoever declares it. */
  private mayMatter(type: ts.Type): boolean {
    if ((type.flags & (this.ts.TypeFlags.Object | this.ts.TypeFlags.UnionOrIntersection | this.ts.TypeFlags.TypeParameter)) === 0) return false
    let known = this.matters.get(type)
    if (known === undefined) {
      known = [...this.packagesOf.keys()].some((w) => this.propertiesOf(type, w).length > 0)
      this.matters.set(type, known)
    }

    return known
  }

  /** `value` is given where `target` is expected: a renamed member of one that the other declares itself is out of step. */
  private compare(value: ts.Expression, target: ts.Type): void {
    if (this.isUnknown(target)) return
    const source = this.checker.getTypeAtLocation(value)
    if (this.isUnknown(source)) return this.compareUntyped(value, target)
    if (source === target) return
    for (const word of this.wordsOf(target)) this.compareWord(value, source, target, word)
    if (this.input.link) for (const word of this.wordsOf(source)) this.compareWord(value, target, source, word)
    else this.compareOwn(value, source, target)
  }

  /**
   * A renamed result goes into a type of the app that still has the old name. When the member is optional there, or the
   * type takes any name, TypeScript says nothing: the member is just never there again.
   */
  private compareOwn(value: ts.Expression, source: ts.Type, target: ts.Type, isInside = false): void {
    const shown = value.getText(this.file).slice(0, 40)
    const names = this.wordsOf(source).flatMap((word) => {
      const change = this.hitIn(source, word)?.change

      return change === undefined || change.op === 'empty' || this.hitIn(target, word) !== undefined ? [] : [change]
    })
    const declared = names.filter((c) => this.propertiesOf(target, c.from).length > 0)
    for (const c of declared) for (const p of this.propertiesOf(target, c.from)) for (const d of p.declarations ?? []) this.told.add(d)
    for (const c of declared) for (const p of this.propertiesOf(target, c.from)) this.listOwn(value, p, c)
    if (names.length > 0 && declared.length === 0 && this.isOpen(target)) this.leave(value, `\`${shown}\` goes where any name is allowed: look at what reads it there for ${names.slice(0, 3).map((c) => `\`${c.from}\`, which is ${nowCalled(c)}`).join(', ')}`)
    // `FormState[]` where `Loose[]` is expected, `Promise<…>`.
    if (isInside) return
    const expected = this.argumentsOf(target)
    this.argumentsOf(source).forEach((inner, i) => {
      const other = expected[i]
      if (other && inner !== other && !this.isUnknown(other)) this.compareOwn(value, inner, other, true)
    })
  }

  /** `value` goes into a type that has `member` under the old name. */
  private listOwn(value: ts.Expression, member: ts.Symbol, change: ByType): void {
    const isListed = this.ownMembers.add(member, spotOf(value), (own) => `${own} is ${nowCalled(change)} in what goes into it: rename it here, and what reads it`)
    if (!isListed) this.leave(value, `\`${value.getText(this.file).slice(0, 40)}\` goes where the type says \`${change.from}\`: it is ${nowCalled(change)}, so change that type and what reads it`)
  }

  /** `Record<string, unknown>`: the type takes any name. */
  private isOpen(type: ts.Type): boolean {
    return this.checker.getIndexInfosOfType(this.checker.getNonNullableType(type)).some((i) => (i.keyType.flags & this.ts.TypeFlags.String) !== 0)
  }

  private argumentsOf(type: ts.Type): readonly ts.Type[] {
    const isReference = (t: ts.Type): t is ts.TypeReference => ((t as ts.ObjectType).objectFlags & this.ts.ObjectFlags.Reference) !== 0

    return (type.flags & this.ts.TypeFlags.Object) !== 0 && isReference(type) ? this.checker.getTypeArguments(type) : []
  }

  /** A value without a type is given as options: it can have been built with an old name. */
  private compareUntyped(value: ts.Expression, target: ts.Type): void {
    if (this.input.link || this.isUnknown(target) || !this.mayMatter(target)) return
    const old = this.wordsOf(target).flatMap((w) => this.hitIn(target, w)?.change ?? []).filter((c) => c.op !== 'empty' && !isResult(c))
    if (old.length > 0) this.leave(value, `\`${value.getText(this.file).slice(0, 40)}\` has no type here: if it was built with an old name, rename it there: ${old.map((c) => `\`${c.from}\` is ${nowCalled(c)}`).join(', ')}`)
  }

  private readonly typeWords = new Map<ts.Type, readonly string[]>()

  /** The words of the table that a type has as renamed members. */
  private wordsOf(type: ts.Type): readonly string[] {
    let known = this.typeWords.get(type)
    if (known === undefined) {
      known = [...this.packagesOf.keys()].filter((w) => this.hitIn(type, w)?.whole === true)
      this.typeWords.set(type, known)
    }

    return known
  }

  private compareWord(value: ts.Expression, own: ts.Type, renamed: ts.Type, word: string): void {
    const change = this.hitIn(renamed, word)?.change
    if (change === undefined || change.op === 'empty') return
    for (const property of this.propertiesOf(own, word)) {
      if (this.memberHit(property)) continue
      if (this.input.link ? this.linkAll(property, change) : this.isSeenWhereBuilt(property, word)) continue
      const isListed = this.ownMembers.add(property, spotOf(value), (member) => `${member} is \`${newName(change)}\` where it goes${unitOf(change)}: rename it here, and what else reads it`)
      if (!isListed) this.leave(value, `\`${value.getText(this.file).slice(0, 40)}\` has \`${word}\`, which is \`${newName(change)}\` where it goes${unitOf(change)}: rename it where the object is built`)
    }
  }

  /** The object literal that gives the property is written for the renamed type itself, so it is changed or listed there. */
  private isSeenWhereBuilt(property: ts.Symbol, word: string): boolean {
    const { ts } = this
    const declarations = property.declarations ?? []

    return declarations.length > 0 && declarations.every((d) => ts.isObjectLiteralExpression(d.parent) && this.hitIn(this.contextOf(d.parent), word)?.whole === true)
  }

  /** `a ? own : result`: TypeScript can make one type of the two, and that one says nothing about the renamed name. */
  private compareSides(one: ts.Expression, other: ts.Expression): void {
    if (this.input.link) return
    this.compareSide(one, other)
    this.compareSide(other, one)
  }

  private compareSide(value: ts.Expression, other: ts.Expression): void {
    const type = this.checker.getTypeAtLocation(other)
    if (this.mayMatter(type) && !this.isUnknown(this.checker.getTypeAtLocation(value))) this.compare(value, type)
  }

  private linkAll(property: ts.Symbol, change: ByType): boolean {
    const declarations = property.declarations ?? []
    if (declarations.length === 0 || change.op !== 'member' || change.to.includes('.')) return false
    if (!declarations.every((d) => this.input.mayLink?.(d) === true)) return false
    for (const d of declarations) this.linked.set(d, change)
    this.typeWords.clear()
    this.grew = true

    return true
  }

}

/** The functions that take a component and its props, in Pyreon, in compiled JSX and in the compat packages. */
const MAKES_ELEMENTS: ReadonlySet<string> = new Set(['h', 'jsx', 'jsxs', 'jsxDEV', 'createElement', 'createVNode'])

/** The packages they come from, as a module path or as the name of the package. */
const HAS_ELEMENTS = /^(?:@pyreon\/|(?:@types\/)?p?react(?:$|\/))/

/** Gives `undefined` where it gave `null`. */
function isEmptyNow(change: ByType): boolean {
  return change.op === 'empty' || (change.op === 'call' && change.empty === true)
}

/** `60000` → `60_000`, the way the code around it is likely to write it. */
function grouped(n: number): string {
  if (!Number.isInteger(n)) return String(n)

  return String(n).replace(/\B(?=(\d{3})+$)/g, '_')
}
