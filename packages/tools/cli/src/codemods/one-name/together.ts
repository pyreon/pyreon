import type ts from 'typescript'
import { specifiersOf } from './project'

type TS = typeof ts

/**
 * Which packages of a workspace can be in one running program: two of them are when some package brings in both, itself or
 * over others. What an app reads never reaches a server that only shares a package of types with it, so a question like
 * "could such a value get here?" is asked among these packages and not in the whole workspace.
 */
export class Together {
  private readonly groups = new Map<string, Set<string>>()

  constructor(
    ts: TS,
    checker: ts.TypeChecker,
    files: readonly ts.SourceFile[],
    private readonly packageOf: (fileName: string) => string,
  ) {
    const imports = new Map(files.map(({ fileName }) => [packageOf(fileName), new Set<string>()]))
    if (imports.size > 1) for (const sf of files) for (const name of importedBy(ts, checker, sf, packageOf)) imports.get(packageOf(sf.fileName))!.add(name)
    for (const name of imports.keys()) {
      const program = broughtIn(name, imports)
      for (const member of program) this.groups.set(member, new Set([...(this.groups.get(member) ?? []), ...program]))
    }
  }

  /** The packages that can run together with the one of this file, itself among them. */
  of(fileName: string): ReadonlySet<string> {
    return this.groups.get(this.packageOf(fileName)) ?? new Set()
  }

  has(fileName: string, other: string): boolean {
    return this.of(fileName).has(this.packageOf(other))
  }
}

/** The packages a file imports from: by name, for one whose types are not built yet, and by the file a path leads to. */
function importedBy(ts: TS, checker: ts.TypeChecker, sf: ts.SourceFile, packageOf: (fileName: string) => string): string[] {
  return specifiersOf(ts, sf).flatMap((s) => [
    namedIn(s.text),
    ...(checker.getSymbolAtLocation(s)?.declarations ?? []).map((d) => packageOf(d.getSourceFile().fileName)),
  ])
}

/** `@acme/ui/button` is of `@acme/ui`, `ui/button` of `ui`. */
function namedIn(specifier: string): string {
  return specifier.split('/', specifier.startsWith('@') ? 2 : 1).join('/')
}

/** A package and all that comes with it, as far as it is code of the project. */
function broughtIn(name: string, imports: ReadonlyMap<string, ReadonlySet<string>>): Set<string> {
  const found = new Set([name])
  for (const member of found) for (const next of imports.get(member)!) if (imports.has(next)) found.add(next)

  return found
}
