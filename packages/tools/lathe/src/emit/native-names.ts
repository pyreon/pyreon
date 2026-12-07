/**
 * How the `swift` / `kotlin` plugins name a model: the native rule applied to
 * the spec's name, claims that never take a spec's exact name from it, and the
 * class-file limit. Split from `native-models.ts`, which lowers and prints.
 */
import type { IrModel, IrType } from '../core/ir'
import { typeStem } from '../core/naming'
import { COMPANION_CLASS, fitClassFile, SERIALIZABLE_CLASS, type ClassFileShape } from './native-types'

/**
 * Types an iOS / Android app module routinely names. The generated file lives
 * IN that module, so a model called `Data`, `URL`, `View` or `Result` would
 * shadow Foundation's / SwiftUI's / Kotlin's own across the whole app, not
 * just in this file. Renamed like a printer name (`<Name>Model`).
 *
 * `Function`, `Math` and `Record` are IMPLICITLY in scope in every Kotlin file
 * (`kotlin.Function`; `java.lang.Math` and `java.lang.Record` through the
 * default `java.lang.*` import), and an app that imports the models with a
 * wildcard (`import com.example.api.*`) resolves the bare name to the model
 * first, so `Math.max(a, b)` stops compiling. Only names in scope WITHOUT an
 * import belong here (Kotlin's default imports, Swift's standard library and
 * Foundation), not a library's (`Request` / `Response` stay as spelled).
 */
export const PLATFORM_TYPES = [
  'Any', 'AnyObject', 'Array', 'Bool', 'Boolean', 'Button', 'Byte', 'Calendar', 'Char', 'Character',
  'Collection', 'Color', 'Comparable', 'Data', 'Date', 'Decimal', 'Dictionary', 'Double', 'Error', 'Float',
  'Function', 'Image', 'Int', 'Int64', 'Iterable', 'List', 'Locale', 'Long', 'Map', 'Math', 'Never', 'Nothing',
  'Notification', 'Number', 'Object', 'Optional', 'Pair', 'Protocol', 'Record', 'Result', 'Self', 'Sequence', 'Set',
  'Short', 'String', 'Task', 'Text', 'Throwable', 'TimeZone', 'Triple', 'Type', 'URL', 'UUID', 'Unit', 'View', 'Void',
]

/** One namespace for every top-level declaration, so nothing shadows anything. */
export class Namer {
  private readonly taken = new Set<string>()

  constructor(reserved: Iterable<string>) {
    for (const r of reserved) this.taken.add(r.toLowerCase())
  }

  /**
   * Claim `want`, or the first free `want2`, `want3`…. Compared
   * case-insensitively: two Swift types differing only in case are legal, but
   * a reader confuses them and a case-insensitive file system does not care.
   *
   * Shortened first when `shape` is given (`fitClassFile`): Kotlin writes each
   * class to a file named after it, and a spec component named with 260
   * characters made `kotlinc` fail writing `<Name>$$serializer.class` (#4974).
   * Without a shape (a `typealias`, which is no class) the name is never
   * shortened.
   */
  claim(want: string, shape?: ClassFileShape): string {
    const fit = (n: string): string => (shape ? fitClassFile(n, shape) : n)
    let name = fit(want)
    for (let i = 2; this.taken.has(name.toLowerCase()); i++) name = fit(`${want}${i}`)
    this.taken.add(name.toLowerCase())

    return name
  }
}

/**
 * The longest class file Kotlin writes for a model's declaration, as
 * `Lowerer.model` declares it: a struct is `@Serializable`, an enum and a union
 * have a companion, and anything else is a `typealias`, which is no class.
 */
function modelShape(t: IrType): ClassFileShape | undefined {
  if (t.kind === 'object') return t.fields.length === 0 && t.additional ? undefined : SERIALIZABLE_CLASS
  if (t.kind === 'union') return COMPANION_CLASS
  if (t.kind === 'enum') {
    const present = t.values.filter((v) => v !== null)
    const ints = present.every((v) => typeof v === 'number' && Number.isSafeInteger(v))
    const strings = present.every((v) => typeof v === 'string')

    return present.length === t.values.length && present.length > 0 && (strings || ints) ? COMPANION_CLASS : undefined
  }

  return undefined
}

/**
 * Each model's native name, by its IR name. The rule, from the name BEFORE the
 * TypeScript one (`IrModel.stem`: `Error`, not `Error_`, #4943): a name the
 * printers write or an app module has in scope gets `Model` (`ErrorModel`);
 * any other keeps its spelling (`Promise`, `Endpoint`). A `naming.model` rename is
 * the name the app asked for, and claims first like an exact spec name.
 *
 * Claimed in three passes, so a name the spec spells EXACTLY is never taken
 * from it by a rename (a spec's own `ErrorModel` stays `ErrorModel`, and its
 * `Error` takes the next free number, `ErrorModel2`, whichever schema the spec
 * declares first):
 *  1. a spec name that IS its native name (`ErrorModel`, `Pet`);
 *  2. a spec name already in PascalCase that the rule renames (`Error`);
 *  3. every other (`error`, `ERROR`, `Error_`, a synthesized model).
 * Within a pass, in IR order (models sorted by spec name), each takes the first
 * free `want`, `want2`, `want3`… (`Namer.claim`).
 */
export function nativeModelNames(models: readonly IrModel[], reserved: ReadonlySet<string>, namer: Namer): Map<string, string> {
  const wanted = models.map((m) => {
    const stem = m.stem ?? m.name
    const want = reserved.has(stem) ? `${stem}Model` : stem
    const spec = m.source?.name
    const chosen = spec !== undefined && m.stem !== undefined && m.stem !== typeStem(spec)
    const pass = spec === want || (chosen && want === stem) ? 0 : spec === stem ? 1 : 2

    return { model: m.name, want, pass, shape: modelShape(m.type) }
  })
  const out = new Map<string, string>()
  for (const pass of [0, 1, 2]) {
    for (const w of wanted) if (w.pass === pass) out.set(w.model, namer.claim(w.want, w.shape))
  }

  return out
}
