import type ts from 'typescript'
import type { ByHand } from '../types'
import { type ByType, Declarations, type Hit } from './declarations'
import type { Edit } from './edits'
import type { NameChange } from './names'
import { Together } from './together'

type TS = typeof ts

export interface RenameInput {
  ts: TS
  program: ts.Program
  /** The files to change; the program may hold more. */
  files: readonly ts.SourceFile[]
  changes: readonly NameChange[]
  /**
   * Also rename a property the project declares itself when an object with it is handed to a renamed type. Only this
   * repository does that: in an app the place is listed instead, because the object may have other readers.
   */
  link?: boolean
  /** Whether a declaration of the project may be renamed by `link`. */
  mayLink?: (declaration: ts.Declaration) => boolean
  /** Whether a top-level declaration is what its package exports, and not a name a test of the package gives itself. */
  isExport?: (declaration: ts.Declaration) => boolean
  /** Whether a file belongs to an installed package that has the new names already. */
  isNew?: (fileName: string) => boolean
  /** The package an untyped value of this file is taken to come from: a documentation page about one package. */
  assume?: (fileName: string) => string | undefined
  /** Whether the `package.json` of a file has a package that a new import needs. */
  declares?: (fileName: string, pkg: string) => boolean
}

/** A name in the source: a word, or a quoted key. */
export type Name = ts.Identifier | ts.StringLiteralLike

export interface Spot {
  fileName: string
  line: number
}

/** A place the engine leaves to the author. */
export interface Place extends ByHand, Spot {
  /** The other places that need the change, when one here does for all of them. */
  seenIn?: readonly Spot[]
}

/** The file at hand: what is changed in it, what is left to the author, and the names that are not Pyreon's to change. */
export class Places extends Declarations {
  protected byHand = new Map<string, Place>()
  protected edits: Edit[] = []
  /** The ends of new options objects: written after what an edit puts at the same place, like the `()` of a new accessor. */
  protected closing: Edit[] = []
  protected file!: ts.SourceFile

  protected readonly together: Together

  constructor(protected readonly input: RenameInput) {
    super(input.ts, input.program.getTypeChecker(), input.changes, input.isExport, input.isNew)
    this.together = new Together(input.ts, this.checker, input.link ? [] : input.files, (f) => this.packageOf(f))
  }

  protected leave(node: ts.Node, message: string): void {
    const start = node === this.file ? 0 : node.getStart(this.file)
    const line = this.file.getLineAndCharacterOfPosition(start).line + 1
    const { fileName } = this.file
    this.byHand.set(`${fileName}:${line}:${message}`, { fileName, line, message })
  }

  protected replace(node: ts.Node, text: string): void {
    this.edits.push({ start: node.getStart(this.file), end: node.getEnd(), text })
  }

  /** A quoted name keeps its quotes. */
  protected replaceName(name: Name | ts.MemberName, to: string): void {
    if (this.ts.isStringLiteralLike(name)) this.replaceText(name, to)
    else this.replace(name, to)
  }

  protected insert(at: number, text: string): void {
    this.edits.push({ start: at, end: at, text })
  }

  /** The hit when all is sure; a name that only some of the declaring types changed is listed. */
  protected sure(hit: Hit<ByType> | undefined, at: ts.Node, word: string): ByType | undefined {
    if (hit === undefined) return undefined
    if (hit.whole) return hit.change
    this.leave(at, `\`${word}\` comes from more than one type here, and only one of them calls it ${nowCalled(hit.change)}`)

    return undefined
  }

  /**
   * `x.old` where TypeScript knows nothing about `x`, in a file that uses the package: a person has to look, unless the
   * caller knows which package the file is about.
   */
  protected untyped(at: ts.Node, receiver: ts.Expression, word: string): ByType | undefined {
    return this.isUnknown(this.checker.getTypeAtLocation(receiver)) ? this.untypedWord(at, word) : undefined
  }

  protected untypedWord(at: ts.Node, word: string): ByType | undefined {
    const about = this.input.assume?.(this.file.fileName)
    // What a page reads from an untyped value is a result: `wake.active()` is not the option `active` of another hook.
    const assumed = about === undefined ? [] : this.changesOf(about, word).filter((c) => !this.ts.isPropertyAccessExpression(at) || isResult(c))
    if (assumed.length === 1) return assumed[0]
    const pkgs = this.packagesWith(word).filter((p) => this.changesOf(p, word).length > 0)
    if (pkgs.length === 0) return undefined
    const names = new Set(pkgs.flatMap((p) => this.changesOf(p, word)).map(nowCalled))
    this.leave(at, `\`${word}\` of a value without a type: if it comes from ${pkgs.join(' or ')}, it is ${[...names].join(' or ')}`)

    return undefined
  }

  /** The different new names a package gives a member word. */
  protected changesOf(pkg: string, word: string): ByType[] {
    return [...new Set([...this.members].filter(([key, c]) => c.op !== 'empty' && key.startsWith(`${pkg}|`) && key.endsWith(`|${word}`)).map(([, c]) => c))]
  }

  /**
   * The packages an untyped `x.word` in this file could come from: those the file imports. A name of two words
   * (`isSubmitting`) is rare enough to ask about when another file that can run together with it imports the package.
   */
  protected packagesWith(word: string): string[] {
    const isTelling = !this.input.link && /[a-z][A-Z]/.test(word)

    return [...(this.packagesOf.get(word) ?? [])].filter((p) => namesPackage(this.file, p) || (isTelling && this.input.files.some((f) => namesPackage(f, p) && this.together.has(this.file.fileName, f.fileName))))
  }

  // ---- a name the project gives itself -------------------------------------------------------------------------------

  /** `ui.theme` after `import * as ui from './ui'`, where `ui.ts` has `export { theme } from …`: that name stays. */
  protected isOwnAlias(symbol: ts.Symbol | undefined): boolean {
    if (this.input.link || symbol === undefined || (symbol.flags & this.ts.SymbolFlags.Alias) === 0) return false

    return (symbol.declarations ?? []).some((d) => this.ts.isExportSpecifier(d) && !this.isOfPyreon(d))
  }

  /** Whether an import gets `name` from a file that lists it (`export { theme } from …`); `export *` only passes a name on. */
  protected isOwnName(module: ts.Symbol | undefined, name: string, seen: Set<ts.Symbol> = new Set()): boolean {
    if (this.input.link || module === undefined || seen.has(module)) return false
    seen.add(module)
    const named = module.exports?.get(this.ts.escapeLeadingUnderscores(name))
    if (named) return named.declarations?.some((d) => !this.isOfPyreon(d)) === true
    const stars = module.exports?.get(this.ts.InternalSymbolName.ExportStar)?.declarations ?? []

    return stars.some((d) => this.ts.isExportDeclaration(d) && d.moduleSpecifier !== undefined && this.isOwnName(this.checker.getSymbolAtLocation(d.moduleSpecifier), name, seen))
  }

  protected isOfPyreon(declaration: ts.Declaration): boolean {
    return this.packageOf(declaration.getSourceFile().fileName).startsWith('@pyreon/')
  }

  protected replaceText(text: ts.StringLiteralLike, to: string): void {
    const quote = this.file.text[text.getStart(this.file)]!
    this.replace(text, `${quote}${to}${quote}`)
  }
}

/** `` `pending` now``, and what else changed with the name. */
export function nowCalled(change: ByType): string {
  return `\`${newName(change)}\` now${unitOf(change)}`
}

export function unitOf(change: ByType): string {
  if (change.op !== 'scale') return ''

  return change.factor === 1000 ? ' (was seconds, is milliseconds: multiply by 1000)' : ` (another unit: multiply by ${change.factor})`
}

export function newName(change: ByType): string {
  if (change.op === 'empty') return change.from

  return change.op === 'call' ? `${change.to}()` : change.to
}

/** A member of what a function gives, not of the options it takes. */
export function isResult(change: ByType): boolean {
  return !change.owners.every(isOptions)
}

/** The same for a row that has types of both kinds: none of them may be options. */
export function isOnlyResult(change: ByType): boolean {
  return !change.owners.some(isOptions)
}

function isOptions(owner: string): boolean {
  return /(?:Options|Opts|Props|Config|Policy)$/.test(owner)
}

export function namesPackage(file: ts.SourceFile, pkg: string): boolean {
  return file.text.includes(`'${pkg}`) || file.text.includes(`"${pkg}`)
}
