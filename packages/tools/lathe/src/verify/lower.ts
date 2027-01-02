/**
 * Lowerability verification.
 *
 * The generator claims its native output compiles to Swift and Kotlin. This is
 * where that claim is MEASURED rather than asserted: every emitted native
 * module is run through `@pyreon/native-compiler`'s real `transform()`, on both
 * targets, and the result is checked.
 *
 * The check is deliberately POSITIVE. `warnings.length === 0` is not evidence —
 * PMTC has shipped shapes that lowered nothing with zero warnings (a standalone
 * hook wrapping `useQuery` once emitted Swift that referenced `useQuery`, a
 * symbol that does not exist on the target, and later emitted nothing at all
 * for it). Absence of a complaint is not presence of a lowering. So the verifier
 * asserts the MARKER — `PyreonQuery<` / `PyreonMutation<` / `PyreonFetch<` / a generated schema
 * struct — and separately asserts that no un-lowered framework symbol survived
 * into the output.
 *
 * `@pyreon/native-compiler` is an OPTIONAL peer. A project without it gets a
 * SKIPPED verdict that says so, never a silent pass — a verification that
 * cannot run must not look like one that ran and succeeded.
 */

import type { ResolvedNativeAuth } from '../core/config'
import type { GeneratedFile } from '../emit/writer'
import { namingNativeAuth, nativeAuthCheck, RefusedModule } from './native-auth'

/**
 * `partial` — the module lowers, but PMTC DROPPED part of it, so the native
 * app does less than the web one. Named rather than folded into `lowers`
 * (audit G2). A field that only the native SCHEMA leaves out is not such a
 * loss: an answer still has it (`FileVerdict.unchecked`).
 */
export type Verdict = 'lowers' | 'partial' | 'web-only' | 'broken' | 'skipped'

/** What one compiler warning means, decided by its CLASS rather than one phrase (audit G1). */
export type WarningClass = 'fatal' | 'unlowered' | 'unchecked' | 'dropped' | 'info'

/** One declaration's outcome, when a warning names it. */
export interface DeclarationVerdict {
  name: string
  verdict: Exclude<Verdict, 'skipped'>
  /** The warnings that decided it, verbatim. */
  reasons: string[]
}

export interface FileVerdict {
  path: string
  target: 'swift' | 'kotlin'
  verdict: Verdict
  /** Compiler warnings, verbatim. */
  warnings: string[]
  /** Positive markers found in the emitted native source. */
  markers: string[]
  /** Framework symbols that survived into the output un-lowered. */
  leaked: string[]
  /** Per-declaration outcomes (audit G2). Only declarations a warning names. */
  declarations: DeclarationVerdict[]
  /**
   * Fields the native SCHEMA of a model leaves out or checks differently from the web (`Order.tags`). An answer is
   * decoded into the model's type, which has them in full: only `Order.parse(…)` in the app's own code differs.
   */
  unchecked?: string[]
  /**
   * The emitted source run through the platform compiler, when it was
   * available: `ok`, the first errors, or why it did not run.
   */
  compiled?: { ok: boolean; errors: string[] } | { skipped: string } | undefined
}

export interface VerifyReport {
  ran: boolean
  /** Why, when `ran` is false. */
  reason?: string
  files: FileVerdict[]
  /**
   * Every native module of one target compiled TOGETHER, as the app builds
   * them. Present only when there are two or more modules and the project's
   * compiler exports a multi-file validator. A per-file compile cannot see a
   * collision BETWEEN files — two modules each declaring the same type
   * compile alone and fail together — so this is a separate answer, and a
   * failure here makes the whole report `broken`.
   */
  modules?: { target: 'swift' | 'kotlin'; compiled: NonNullable<FileVerdict['compiled']> }[]
}

/** Emitted-source markers that prove a real lowering happened. */
const MARKERS: readonly string[] = [
  'PyreonQuery<',
  'PyreonStream<',
  'PyreonMutation<',
  'PyreonFetch<',
  'PyreonHttpRequest(',
  'PyreonZodSchema_',
  'PyreonSchemaError',
]

/**
 * Symbols that must NOT appear in emitted native source.
 *
 * Each is a web-only framework binding. Its presence means PMTC reproduced the
 * call verbatim instead of lowering it — which compiles here and fails at
 * `swiftc` / `kotlinc` time, far from the cause.
 */
const LEAKS: readonly string[] = [
  'useQuery(',
  'useMutation(',
  'createHttp(',
  's.object(',
  's.array(',
  'z.object(',
  'z.array(',
  'zodSchema(',
  'useFetch(',
  'useStream(',
  'openEventStream(',
  'openNdjsonStream(',
]

/** What PMTC says about one field of a SCHEMA (`zodSchema declaration `Order`: field `tags` …`), or about all of them. */
const SCHEMA_FIELD = /^[\w$]+ declaration `([^`]+)`: (?:field `([^`]+)`|every field was dropped)/

/**
 * Warning classes, by what PMTC SAYS happened rather than by one magic phrase.
 *
 * The verifier used to treat only `does NOT compile` as fatal. PMTC reports a
 * verbatim reproduction as "reproduced VERBATIM — the native build then fails
 * on a symbol", and that is exactly as fatal; it was read as advisory, and a
 * module that could not compile reported `lowers` (audit G1).
 */
const WARNING_CLASSES: readonly [Exclude<WarningClass, 'info' | 'unchecked'>, RegExp][] = [
  ['fatal', /does NOT compile|reproduced VERBATIM|fails on a symbol|cannot find|unresolved reference|will not (?:build|link)|so the build fails/i],
  ['unlowered', /no recognized fields|silent-drop|stays web|call stays web|cannot be lowered|not lowered|is OMITTED/i],
  ['dropped', /\bdropping\b|dropping field|\bdropped\b/i],
]

/**
 * Classify one PMTC warning.
 *
 * @example
 * ```ts
 * classifyWarning('null declaration `Pet`: field `tags` … Dropping field.') // 'unchecked'
 * ```
 */
export function classifyWarning(warning: string): WarningClass {
  const said = WARNING_CLASSES.find(([, re]) => re.test(warning))?.[0]
  if (said === undefined) return 'info'

  // The native module builds, and decodes an answer into the model's TYPE, which has the field.
  return said !== 'fatal' && SCHEMA_FIELD.test(warning) ? 'unchecked' : said
}

/** The declaration a PMTC warning is about, when it names one. */
function declarationOf(warning: string): string | undefined {
  return (
    /declaration `([^`]+)`/i.exec(warning)?.[1] ??
    /\bDeclaration ([A-Za-z_$][\w$]*)/.exec(warning)?.[1] ??
    /\bendpoint ([A-Za-z_$][\w$]*)/.exec(warning)?.[1]
  )
}

const CLASS_VERDICT: Record<Exclude<WarningClass, 'info' | 'unchecked'>, Exclude<Verdict, 'skipped' | 'lowers'>> = {
  fatal: 'broken',
  unlowered: 'web-only',
  dropped: 'partial',
}

const RANK: Record<Verdict, number> = { skipped: 0, lowers: 1, partial: 2, 'web-only': 3, broken: 4 }

function worse(a: Verdict, b: Verdict): Verdict {
  return RANK[b] > RANK[a] ? b : a
}

type TransformFn = (source: string, options: { target: 'swift' | 'kotlin' }) => {
  code: string
  warnings: string[]
}

/**
 * The app the native modules are compiled into, for modules that import the
 * app's own code (`nativeAuth` imports its store). Without it each module is
 * transformed and compiled alone, and the store it names exists nowhere.
 */
export interface NativeProject<Index> {
  /** The absolute directory the generated files are written to. */
  outputDir: string
  /** App files the generated modules import, by ABSOLUTE path, compiled with them. */
  companions: readonly GeneratedFile[]
  /**
   * `@pyreon/native-compiler`'s `createModuleIndex`: one index per target over
   * the modules and companions, which is how the compiler resolves an import
   * of another file of the app.
   */
  createModuleIndex: (options: {
    compiledModules: readonly string[]
    readModule: (absolutePath: string) => string | undefined
  }) => Index
  /** The compiler's `transform`, given a file's absolute path and the build's index. */
  transform: (source: string, options: { target: 'swift' | 'kotlin'; filename: string; moduleIndex: Index }) => {
    code: string
    warnings: string[]
  }
  /** Reads any other file the compiler asks for (a `tsconfig.json`); `undefined` when it does not exist. */
  readFile?: ((absolutePath: string) => string | undefined) | undefined
}

/** What `verifyNative` knows besides the files themselves. */
export interface VerifyContext<Index = unknown> {
  /**
   * Per module path, the caller's own warnings, classified like the
   * compiler's (the CLI's: the `nativeAuth` store file does not exist).
   */
  warnings?: ReadonlyMap<string, readonly string[]> | undefined
  project?: NativeProject<Index> | undefined
}

/** A platform compile of emitted native source — `@pyreon/native-compiler`'s validators. */
export type CompileFn = (code: string) => { ok: boolean; skipped?: boolean; skipReason?: string; error?: string }

/** Several emitted files compiled as ONE module (`validateSwiftFilesWithStubs` / `validateKotlinFiles`). */
export type CompileFilesFn = (codes: readonly string[]) => ReturnType<CompileFn>

export interface NativeCompilers {
  swift?: CompileFn | undefined
  kotlin?: CompileFn | undefined
  swiftFiles?: CompileFilesFn | undefined
  kotlinFiles?: CompileFilesFn | undefined
}

/**
 * Verify native modules.
 *
 * `transform` is injected so the verifier is unit-testable without the native
 * compiler installed, and so the CLI can resolve the PROJECT'S copy rather than
 * one bundled here — the version that will actually build the app is the only
 * one whose verdict means anything. `compile`, when given, runs the emitted
 * source through `swiftc` / `kotlinc`: a compile error is the strongest
 * evidence there is, and it outranks every heuristic below; a SUCCESSFUL compile
 * outranks them too (`settle`). The emitted source is read for a field typed
 * `Any` in a `Codable` / `@Serializable` declaration (`undecodableFields`): the
 * compiler's own decision, which it makes without a warning. `context.warnings`
 * adds the caller's warnings per module, and `context.project` compiles the
 * modules as files of the app, with the app files they import.
 */
export function verifyNative<Index = unknown>(
  files: GeneratedFile[],
  transform: TransformFn | undefined,
  compile?: NativeCompilers,
  context: VerifyContext<Index> = {},
): VerifyReport {
  const native = files.filter((f) => f.path.endsWith('.native.tsx'))
  if (native.length === 0) {
    return { ran: false, reason: 'no native modules were generated (target is `web`)', files: [] }
  }
  if (!transform) {
    return {
      ran: false,
      reason:
        '@pyreon/native-compiler is not installed — lowerability was NOT checked. Install it to verify, or generate with `--target web`.',
      files: [],
    }
  }

  const { warnings: extra, project } = context
  const out: FileVerdict[] = []
  const emitted: Record<'swift' | 'kotlin', string[]> = { swift: [], kotlin: [] }
  const app = project ? appBuild(native, project) : undefined
  for (const file of native) {
    for (const target of ['swift', 'kotlin'] as const) {
      const run = () => (app ? app.transform(file, target) : transform(file.contents, { target }))
      const verdict = verifyFile(file, target, run, {
        warnings: extra?.get(file.path) ?? [],
        compileOne: compile?.[target],
        compileWith: target === 'swift' ? compile?.swiftFiles : compile?.kotlinFiles,
        companions: () => app?.companionCode(target) ?? [],
      })
      if (verdict.code !== undefined) emitted[target].push(verdict.code)
      out.push(verdict.file)
    }
  }
  const modules = native.length > 1 ? compileTogether(native.length, emitted, compile, app) : []

  return modules.length > 0 ? { ran: true, files: out, modules } : { ran: true, files: out }
}

/** Every module of a target compiled as ONE, as the app builds them (with the companions, when there are any). */
function compileTogether(
  count: number,
  emitted: Record<'swift' | 'kotlin', string[]>,
  compile: NativeCompilers | undefined,
  app: { companionCode: (target: 'swift' | 'kotlin') => string[] } | undefined,
): NonNullable<VerifyReport['modules']> {
  const modules: NonNullable<VerifyReport['modules']> = []
  for (const target of ['swift', 'kotlin'] as const) {
    const fn = target === 'swift' ? compile?.swiftFiles : compile?.kotlinFiles
    // Only when every module transformed: a transform that threw is already
    // `broken`, and compiling the rest would report a partial set as a module.
    if (emitted[target].length !== count) continue
    const compiled = runCompile(fn, [...emitted[target], ...(app?.companionCode(target) ?? [])])
    if (compiled) modules.push({ target, compiled })
  }

  return modules
}

/** How one module is compiled, and what Lathe adds to its warnings. */
interface FileChecks {
  /** The caller's warnings for this module (`VerifyContext.warnings`). */
  warnings: readonly string[]
  compileOne: CompileFn | undefined
  compileWith: CompileFilesFn | undefined
  /** The companions' emitted code for this target (empty without a project). */
  companions: () => readonly string[]
}

/** One module on one target: its verdict, and its emitted code when the transform ran. */
function verifyFile(
  file: GeneratedFile,
  target: 'swift' | 'kotlin',
  run: () => { code: string; warnings: string[] },
  checks: FileChecks,
): { file: FileVerdict; code?: string } {
  let code: string
  let warnings: string[]
  try {
    const r = run()
    code = r.code
    // A field the compiler typed `Any` is its own decision, made without a warning: read off what it emitted.
    warnings = [...r.warnings, ...undecodableFields(r.code, target), ...checks.warnings]
  } catch (err) {
    return {
      file: {
        path: file.path,
        target,
        verdict: 'broken',
        warnings: [`transform threw: ${(err as Error).message}`, ...(err instanceof RefusedModule ? err.problems : []), ...checks.warnings],
        markers: [],
        leaked: [],
        declarations: [],
      },
    }
  }
  const markers = MARKERS.filter((m) => code.includes(m))
  const leaked = LEAKS.filter((l) => code.includes(l))
  // With companions, a module is compiled WITH them (it names what they declare), never alone.
  const companions = checks.companions()
  const compiled =
    companions.length > 0 ? runCompile(checks.compileWith, [code, ...companions]) : runCompile(checks.compileOne, code)
  const declarations = declarationVerdicts(counted(warnings, compiled))
  const verdict = settle(decide(markers, leaked, warnings, file.contents), declarations, compiled)

  const unchecked = uncheckedFields(warnings)
  const out: FileVerdict = { path: file.path, target, verdict, warnings, markers, leaked, declarations, compiled }

  return { file: unchecked.length > 0 ? { ...out, unchecked } : out, code }
}

/** The fields the native schemas do not check as the web does, as `Model.field`. */
function uncheckedFields(warnings: readonly string[]): string[] {
  const fields = new Set<string>()
  for (const w of warnings) {
    if (classifyWarning(w) !== 'unchecked') continue
    const [, model, field] = SCHEMA_FIELD.exec(w) ?? []
    // Without a field it is the sentence that sums up a model that lost them all; each has its own.
    if (model !== undefined && field !== undefined) fields.add(`${model}.${field}`)
  }

  return [...fields]
}

/** `dir` without its trailing `/`s: a scan, not `/\/+$/`, which backtracks on a long run of `/` (CodeQL js/polynomial-redos). */
export function trimTrailingSlashes(dir: string): string {
  let end = dir.length
  while (end > 0 && dir.charCodeAt(end - 1) === 47) end--

  return dir.slice(0, end)
}

/**
 * The modules transformed as files of the app: each under its real path, with
 * one module index per target over the modules and the companions, reading
 * the generated files from memory (they may not be written yet) and anything
 * else through `readFile`. The companions are transformed once per target; their
 * own warnings are the app's, not the module's, and are not reported here.
 */
function appBuild<Index>(native: readonly GeneratedFile[], project: NativeProject<Index>) {
  const abs = (path: string): string => `${trimTrailingSlashes(project.outputDir)}/${path}`
  const memory = new Map<string, string>()
  for (const f of native) memory.set(abs(f.path), f.contents)
  for (const c of project.companions) memory.set(c.path, c.contents)
  const compiledModules = [...memory.keys()]
  const readModule = (path: string): string | undefined => memory.get(path) ?? project.readFile?.(path)
  const indexes = new Map<'swift' | 'kotlin', Index>()
  const indexFor = (target: 'swift' | 'kotlin'): Index => {
    const cached = indexes.get(target)
    if (cached !== undefined) return cached
    const index = project.createModuleIndex({ compiledModules, readModule })
    indexes.set(target, index)

    return index
  }
  const companions = new Map<'swift' | 'kotlin', string[]>()

  return {
    transform: (file: GeneratedFile, target: 'swift' | 'kotlin') =>
      project.transform(file.contents, { target, filename: abs(file.path), moduleIndex: indexFor(target) }),
    companionCode: (target: 'swift' | 'kotlin'): string[] => {
      let codes = companions.get(target)
      if (codes === undefined) {
        codes = project.companions.map(
          (c) => project.transform(c.contents, { target, filename: c.path, moduleIndex: indexFor(target) }).code,
        )
        companions.set(target, codes)
      }

      return codes
    },
  }
}

function runCompile<T extends string | readonly string[]>(
  fn: ((input: T) => ReturnType<CompileFn>) | undefined,
  input: T,
): FileVerdict['compiled'] {
  if (!fn) return undefined
  try {
    const r = fn(input)
    if (r.skipped) return { skipped: r.skipReason ?? 'compiler not available' }
    const errors = (r.error ?? '')
      .split('\n')
      .filter((l) => /\berror:/.test(l))
      .map((l) => l.replace(/^.*?\berror:\s*/, '').trim())
      .filter((l, i, all) => l.length > 0 && all.indexOf(l) === i)

    return { ok: r.ok, errors: r.ok ? [] : errors.slice(0, 5) }
  } catch (err) {
    return { skipped: `compile threw: ${(err as Error).message}` }
  }
}

/**
 * A fatal warning about what the compile that ran does not check. Kotlin is
 * compiled against stubs WITHOUT the kotlinx.serialization plugin, so what that
 * plugin generates (a serializer, the companion) is invisible to it, and PMTC
 * and Lathe say "does NOT compile on the real build" for exactly that.
 */
const BEYOND_STUB_COMPILE = /on the real build/i

/**
 * The warnings that count towards a verdict. A compile that RAN and SUCCEEDED
 * outranks every fatal warning it could have caught: such a warning predicts a
 * failure the compile just disproved. One it could not have caught
 * (`BEYOND_STUB_COMPILE`) still counts. Every warning is still REPORTED.
 */
function counted(warnings: readonly string[], compiled: FileVerdict['compiled']): readonly string[] {
  if (!compiled || !('ok' in compiled) || !compiled.ok) return warnings

  return warnings.filter((w) => classifyWarning(w) !== 'fatal' || BEYOND_STUB_COMPILE.test(w))
}

/**
 * The ONE place a module's verdict is settled: the lowering checks (`decide`),
 * then each declaration's counted warnings (`counted`), then the compile, whose
 * failure is final.
 */
function settle(
  lowering: Verdict,
  declarations: readonly DeclarationVerdict[],
  compiled: FileVerdict['compiled'],
): Verdict {
  if (compiled && 'ok' in compiled && !compiled.ok) return 'broken'
  let verdict = lowering
  for (const d of declarations) verdict = worse(verdict, d.verdict)

  return verdict
}

const UNDECODABLE_WHY =
  'The native compiler types a value that has no single native type as `Any`: a `oneOf` / `anyOf` of different shapes, or free-form JSON. ' +
  'Give it one shape (a `patches` entry), or keep the operations that carry it web-only.'

/**
 * Every stored field the compiler typed `Any` (alone or inside a generic) in a
 * declaration that must decode: a Swift `Codable` struct or class, a Kotlin
 * `@Serializable` class. Swift's `Any` is not `Codable`, and kotlinx.serialization
 * has no serializer for it, so the module does not build, and the compiler says
 * nothing (#4974).
 *
 * Read off the EMITTED source, so it is exactly the compiler's decision: a union
 * the compiler collapses to one type (`string | uuid`, the same `$ref` twice, two
 * integer enums) is not reported, and needs no prediction here.
 */
export function undecodableFields(code: string, target: 'swift' | 'kotlin'): string[] {
  const found = target === 'swift' ? swiftAnyFields(code) : kotlinAnyFields(code)

  return found.map(({ owner, field, type }) =>
    target === 'swift'
      ? `lathe: declaration \`${owner}\`: field \`${field}\` is \`${type}\` in the emitted Swift, and \`Any\` is not \`Codable\`, so this module does NOT compile. ${UNDECODABLE_WHY}`
      : `lathe: declaration \`${owner}\`: field \`${field}\` is \`${type}\` in the emitted Kotlin, and kotlinx.serialization has no serializer for \`Any\`, so this module does NOT compile on the real build (the stub compile does not run the serialization plugin). ${UNDECODABLE_WHY}`,
  )
}

interface AnyField {
  owner: string
  field: string
  type: string
}

const MENTIONS_ANY = /\bAny\b/

/*
 * The emitted source is read WITHOUT backtracking regular expressions: it can
 * be megabytes and carries spec-controlled identifiers and comments, so every
 * step below is a linear scan (`indexOf`, `split` on one character class,
 * anchored single-token tests).
 */

/** Words of `text`, split on whitespace runs. */
const words = (text: string): string[] => text.split(/\s+/).filter((w) => w.length > 0)

const IDENT = /^\w+$/
const SWIFT_MODIFIERS = new Set(['public', 'internal', 'private', 'fileprivate', 'final'])
const KOTLIN_MODIFIERS = new Set(['public', 'internal', 'private', 'override', 'data'])

/** `text` after its leading `modifiers` and then `keyword`s (one of them), or `undefined` when it does not start so. */
function afterKeyword(text: string, modifiers: ReadonlySet<string>, keywords: readonly string[]): string | undefined {
  let rest = text.trimStart()
  for (;;) {
    const space = rest.search(/\s/)
    if (space < 0) return undefined
    const word = rest.slice(0, space)
    rest = rest.slice(space).trimStart()
    if (keywords.includes(word)) return rest
    if (!modifiers.has(word)) return undefined
  }
}

/** `name: Type = default` -> its name and type (default dropped), or `undefined` when it is not that shape. */
function nameAndType(text: string, name: RegExp): { name: string; type: string } | undefined {
  const colon = text.indexOf(':')
  if (colon < 0) return undefined
  const id = text.slice(0, colon).trim()
  if (!name.test(id)) return undefined
  let type = text.slice(colon + 1)
  const eq = type.indexOf('=')
  if (eq >= 0) type = type.slice(0, eq)
  type = words(type).join(' ')

  return type.length > 0 ? { name: id, type } : undefined
}

/** `Any`-typed stored properties at the top level of a `Codable` / `Decodable` struct or class. */
function swiftAnyFields(code: string): AnyField[] {
  const out: AnyField[] = []
  const lines = code.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] as string).trim()
    if (!line.endsWith('{')) continue
    const declared = afterKeyword(line.slice(0, -1), SWIFT_MODIFIERS, ['struct', 'class'])
    const colon = declared?.indexOf(':') ?? -1
    if (declared === undefined || colon < 0) continue
    const owner = declared.slice(0, colon).trim()
    const conformances = words(declared.slice(colon + 1).replace(/,/g, ' '))
    if (!IDENT.test(owner) || !conformances.some((c) => c === 'Codable' || c === 'Decodable')) continue
    let depth = 1
    for (let j = i + 1; j < lines.length && depth > 0; j++) {
      const body = lines[j] as string
      if (depth === 1) {
        const stored = afterKeyword(body, SWIFT_MODIFIERS, ['var', 'let'])
        const field = stored === undefined ? undefined : nameAndType(stored, /^`?\w+`?$/)
        if (field && MENTIONS_ANY.test(field.type)) out.push({ owner, field: field.name, type: field.type })
      }
      depth += (body.match(/\{/g)?.length ?? 0) - (body.match(/\}/g)?.length ?? 0)
    }
  }

  return out
}

/** `Any`-typed constructor properties of a plain `@Serializable` class (one with no custom serializer). */
function kotlinAnyFields(code: string): AnyField[] {
  const out: AnyField[] = []
  const marker = '@Serializable'
  for (let at = code.indexOf(marker); at >= 0; at = code.indexOf(marker, at + marker.length)) {
    // A plain `@Serializable` only: `@Serializable(with = …)` names its own serializer.
    const after = code.slice(at + marker.length, at + marker.length + 512)
    if (!/^\s/.test(after)) continue
    const open = after.indexOf('(')
    const declared = open < 0 ? undefined : afterKeyword(after.slice(0, open), KOTLIN_MODIFIERS, ['class'])
    const owner = declared?.trim()
    if (owner === undefined || !IDENT.test(owner)) continue
    for (const param of splitTopLevel(code, at + marker.length + open + 1)) {
      // `@Contextual` hands the field to a serializer registered at run time: not this compile's concern.
      let rest = param.trim()
      let contextual = false
      while (rest.startsWith('@')) {
        const end = annotationEnd(rest)
        if (rest.slice(1, end).split('(')[0] === 'Contextual') contextual = true
        rest = rest.slice(end).trimStart()
      }
      const stored = afterKeyword(rest, KOTLIN_MODIFIERS, ['val', 'var'])
      const field = stored === undefined ? undefined : nameAndType(stored, /^(?:`[^`]+`|\w+)$/)
      if (!contextual && field && MENTIONS_ANY.test(field.type)) out.push({ owner, field: field.name, type: field.type })
    }
  }

  return out
}

/** Where the annotation at the start of `text` (`@Name` or `@Name(…)`) ends. */
function annotationEnd(text: string): number {
  let depth = 0
  for (let i = 1; i < text.length; i++) {
    const c = text[i] as string
    if (c === '(') depth++
    else if (c === ')') depth--
    else if (depth === 0 && /\s/.test(c)) return i
  }

  return text.length
}

/** The comma-separated items from `start` to the `)` that closes the list, split at depth 0. */
function splitTopLevel(code: string, start: number): string[] {
  const items: string[] = []
  let depth = 0
  let from = start
  for (let i = start; i < code.length; i++) {
    const c = code[i]
    if (c === '(' || c === '<' || c === '[' || c === '{') depth++
    else if (c === '>' && code[i - 1] === '-') continue
    else if (c === ')' || c === '>' || c === ']' || c === '}') {
      if (depth === 0) {
        items.push(code.slice(from, i))
        break
      }
      depth--
    } else if (c === ',' && depth === 0) {
      items.push(code.slice(from, i))
      from = i + 1
    }
  }

  return items.filter((item) => item.trim().length > 0)
}

/** Group warnings by the declaration they name; each takes its worst class. */
function declarationVerdicts(warnings: readonly string[]): DeclarationVerdict[] {
  const byName = new Map<string, DeclarationVerdict>()
  for (const w of warnings) {
    const cls = classifyWarning(w)
    if (cls === 'info' || cls === 'unchecked') continue
    const name = declarationOf(w) ?? '(module)'
    const entry = byName.get(name) ?? { name, verdict: 'lowers' as const, reasons: [] }
    entry.verdict = worse(entry.verdict, CLASS_VERDICT[cls]) as DeclarationVerdict['verdict']
    entry.reasons.push(w)
    byName.set(name, entry)
  }

  return [...byName.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

/**
 * Reduce one transform to a verdict.
 *
 * Deliberately per-CONCERN rather than "any marker wins". A module whose
 * schemas lowered but whose query did not would otherwise report `lowers`
 * while shipping a native build that cannot decode a response — the schema
 * marker is real, and it is answering a different question.
 *
 * Warning CLASSES are folded in by the caller, per declaration, identically
 * for both targets — so the same warnings yield the same verdict on Swift and
 * Kotlin (audit G4) unless a real compile says otherwise.
 */
function decide(markers: string[], leaked: string[], warnings: string[], source: string): Verdict {
  // A leak outranks everything: the emitted source references a symbol the
  // target does not have, so the native build cannot link.
  if (leaked.length > 0) return 'broken'
  // Expectations are read off the SOURCE, so a file that never asked for a
  // query is not penalised for lacking a query marker.
  // A schema is WANTED only where the module declares one — a top-level
  // `const X = [zodSchema(]s.object(…)`. An operation's `{ response: z.object(…) }`
  // is an argument to `endpoint()`, which lowers through the query/fetch decode
  // rather than a schema struct; matching it here reported a module that
  // lowered and compiled on both targets as `web-only` for lacking a marker
  // nothing ever asked for.
  const wantsSchema = /^(?:export\s+)?const\s+[\w$]+\s*=\s*(?:\w+\(\s*)?[sz]\.object\(/m.test(source)
  const wantsQuery = source.includes('useQuery')
  const wantsStream = source.includes('useStream')
  if (wantsSchema && !markers.some((m) => m.startsWith('PyreonZodSchema_'))) return 'web-only'
  if (wantsQuery && !markers.some((m) => m === 'PyreonQuery<')) return 'web-only'
  if (wantsStream && !markers.some((m) => m === 'PyreonStream<')) return 'web-only'
  const wantsMutation = source.includes('useMutation')
  if (wantsMutation && !markers.some((m) => m === 'PyreonMutation<')) return 'web-only'
  if (markers.length === 0) {
    if (warnings.length > 0) return 'web-only'
    // Endpoints alone (each operation is web-only, or answers nothing) become no native code of their own.
    const onlyEndpoints = source.includes('.endpoint(') && !wantsSchema && !wantsQuery && !wantsStream && !wantsMutation

    return onlyEndpoints ? 'lowers' : 'broken'
  }

  return 'lowers'
}

/** Reduce per-file verdicts to a single exit-worthy answer. */
export function worstVerdict(report: VerifyReport): Verdict {
  if (!report.ran) return 'skipped'
  if (report.files.length === 0) return 'skipped'
  const perFile = report.files.reduce<Verdict>((acc, f) => worse(acc, f.verdict), 'lowers')
  const moduleBroken = (report.modules ?? []).some((m) => 'ok' in m.compiled && !m.compiled.ok)

  return moduleBroken ? 'broken' : perFile
}

/**
 * Resolve the project's own `@pyreon/native-compiler`.
 *
 * Resolved, never fetched — the same rule `pyreon doctor`'s dependency-fabric
 * gate follows. A verdict from a different version of the compiler than the one
 * that will build the app is worse than no verdict.
 */
export async function resolveTransform(): Promise<TransformFn | undefined> {
  return (await resolveNativeCompiler()).transform
}

/**
 * The project's `@pyreon/native-compiler`: its `transform`, and its platform
 * validators when the installed version exports them. The validators SKIP
 * themselves when `swiftc` / `kotlinc` is absent, so this never fails a run
 * on a machine without a toolchain — it reports that the compile did not run.
 *
 * @example
 * ```ts
 * const { transform, compile } = await resolveNativeCompiler()
 * const report = verifyNative(files, transform, compile)
 * ```
 */
export async function resolveNativeCompiler(checks: { nativeAuth?: ResolvedNativeAuth | undefined } = {}): Promise<{
  transform: TransformFn | undefined
  compile: NativeCompilers
  /**
   * The compiler as a cross-file build uses it, for `NativeProject`. Absent on
   * a compiler that predates cross-file builds; the modules are then verified
   * one at a time.
   */
  app?: Pick<NativeProject<unknown>, 'createModuleIndex' | 'transform'> | undefined
}> {
  try {
    const mod = (await import('@pyreon/native-compiler')) as {
      createModuleIndex?: NativeProject<unknown>['createModuleIndex']
      createCompiler?: (config: { discovered: readonly unknown[]; plugins?: readonly unknown[] }) => {
        transform: TransformFn & NativeProject<unknown>['transform']
      }
      transform?: TransformFn
    }
    const validators = await loadValidators()
    // The libraries own their native lowering: each ships a plugin in its OWN package
    // (`@pyreon/http`, `@pyreon/query`, `@pyreon/validate`, `@pyreon/validation`), loaded here from the project's installs — resolved, never
    // fetched — exactly as `pyreon-native` discovers them. A library the project does not have simply
    // contributes nothing, and a lowering that depends on it then reports as unlowered.
    const { plugins, stubs } = await loadLibraryPlugins()
    // `nativeAuth` is checked against the store as the store plugin declared it (`nativeAuthCheck`).
    const own = checks.nativeAuth ? [nativeAuthCheck(checks.nativeAuth)] : []
    const compiler =
      plugins.length > 0 && typeof mod.createCompiler === 'function' ? mod.createCompiler({ discovered: plugins, plugins: own }) : undefined
    const transform = compiler && checks.nativeAuth ? namingNativeAuth(compiler.transform, checks.nativeAuth) : compiler?.transform
    const options = stubs.length > 0 ? { augment: stubs } : undefined

    return {
      app:
        transform !== undefined && typeof mod.createModuleIndex === 'function'
          ? { createModuleIndex: mod.createModuleIndex, transform }
          : undefined,
      transform: transform ?? (typeof mod.transform === 'function' ? mod.transform : undefined),
      compile: {
        swift: (code) => validators.validateSwiftWithStubs(code, options),
        kotlin: (code) => validators.validateKotlin(code, options),
        swiftFiles: (codes) => validators.validateSwiftFilesWithStubs(codes, options),
        kotlinFiles: (codes) => validators.validateKotlinFiles(codes, options),
      },
    }
  } catch {
    return { transform: undefined, compile: {} }
  }
}

type Validator<Input> = (input: Input, options?: unknown) => ReturnType<CompileFn>

interface NativeValidators {
  validateSwiftWithStubs: Validator<string>
  validateKotlin: Validator<string>
  validateSwiftFilesWithStubs: Validator<readonly string[]>
  validateKotlinFiles: Validator<readonly string[]>
}

/**
 * The compile gates, which `@pyreon/native-compiler` ships behind their own entry. When that entry does not load (a
 * compiler older than this package, a broken install) or lacks a gate, the gate answers `skipped` with the reason: the
 * modules still lower, and the report says that nothing compiled them instead of staying silent about it.
 */
async function loadValidators(): Promise<NativeValidators> {
  let loaded: Partial<NativeValidators> = {}
  let reason = 'the installed `@pyreon/native-compiler` has no such check'
  try {
    loaded = (await import('@pyreon/native-compiler/validators')) as Partial<NativeValidators>
  } catch (err) {
    reason = `\`@pyreon/native-compiler/validators\` did not load; install the same version of every \`@pyreon/*\` package (${(err as Error).message})`
  }
  const skip = () => ({ ok: true, skipped: true, skipReason: reason })

  return {
    validateSwiftWithStubs: loaded.validateSwiftWithStubs ?? skip,
    validateKotlin: loaded.validateKotlin ?? skip,
    validateSwiftFilesWithStubs: loaded.validateSwiftFilesWithStubs ?? skip,
    validateKotlinFiles: loaded.validateKotlinFiles ?? skip,
  }
}

/** The native-compiler plugins (and compile-gate stubs) the project's own installs of the libraries ship. */
async function loadLibraryPlugins(): Promise<{ plugins: unknown[]; stubs: unknown[] }> {
  const plugins: unknown[] = []
  const stubs: unknown[] = []
  const loaders: (() => Promise<Record<string, unknown>>)[] = [
    () => import('@pyreon/http/native-plugin' as string),
    () => import('@pyreon/query/native-plugin' as string),
    () => import('@pyreon/validate/native-plugin' as string),
    () => import('@pyreon/validation/native-plugin' as string),
    // The app's own state, which a generated module reads when it sends a token (`nativeAuth`).
    () => import('@pyreon/store/native-plugin' as string),
    () => import('@pyreon/reactivity/native-plugin' as string),
  ]
  for (const load of loaders) {
    try {
      const m = await load()
      if (m.default !== undefined) plugins.push(m.default)
      if (m.queryStubs !== undefined) stubs.push(m.queryStubs)
      // The store's singleton conforms to a runtime protocol the compile stubs declare.
      if (m.storePlugin !== undefined) {
        const own = (m.storePlugin as { stubs?: unknown }).stubs
        if (own !== undefined) stubs.push(own)
      }
    } catch {
      // not installed: that library's lowering is simply absent
    }
  }

  return { plugins, stubs }
}

/**
 * Reconcile the STATIC reach (decided from the IR, before anything compiled)
 * with what the native toolchain actually did.
 *
 * `reachOf` answers "should this lower?" from the spec alone. `verifyNative`
 * answers "did it?". Reporting only the first — `web+native` — beside a module
 * `swiftc` and `kotlinc` both rejected is the dead-gate shape: the headline
 * says the operation reaches native while the same report says it cannot build.
 * An operation whose module failed is `web-only`, and the reason is the first
 * REAL cause — a compiler error, else the warning that decided the verdict —
 * never a generic line borrowed from an unrelated warning.
 *
 * `moduleOps` maps each native module path to the operation ids it carries.
 * A SKIPPED verification (no toolchain) leaves the static answer alone: not
 * having checked is not evidence of failure, and `--strict-native` already
 * refuses to treat it as a pass.
 */
export function reconcileReach<R extends { reach: string; reason?: string }>(
  reach: ReadonlyMap<string, R>,
  moduleOps: ReadonlyMap<string, readonly string[]>,
  report: VerifyReport,
): Map<string, R | { reach: 'web-only'; reason: string }> {
  const out = new Map<string, R | { reach: 'web-only'; reason: string }>(reach)
  if (!report.ran) return out
  for (const [path, ids] of moduleOps) {
    const failing = report.files.filter(
      (f) => f.path === path && (f.verdict === 'broken' || f.verdict === 'web-only'),
    )
    if (failing.length === 0) continue
    const f = failing[0]!
    const compileError =
      f.compiled && 'errors' in f.compiled && f.compiled.errors.length > 0 ? f.compiled.errors[0] : undefined
    const cause =
      compileError ??
      f.declarations.find((d) => d.verdict === f.verdict)?.reasons[0] ??
      f.warnings[0] ??
      (f.leaked.length > 0 ? `un-lowered symbol survived: ${f.leaked.join(', ')}` : 'the native compiler did not lower it')
    const reason = `${f.target} ${compileError !== undefined ? 'compile error' : 'lowering'}: ${cause}`
    for (const id of ids) {
      if (reach.get(id)?.reach !== 'web+native') continue
      out.set(id, { reach: 'web-only', reason })
    }
  }

  return out
}
