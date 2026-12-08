// Two app files that declare the same top-level VALUE name do not build when either declaration is visible to the
// whole app: every emitted file compiles into ONE Swift module and ONE Kotlin package, and a module-visible `let` /
// `func` / component clashes with a same-named declaration in any other file ("invalid redeclaration" /
// "Conflicting declarations" — even with a file-private one there). An exported binding another compiled file imports
// is module-visible natively (so that file can reach it, #4968; an export nobody imports stays file-private), and so
// are helper functions and components. TypeScript modules
// never clash, so the source is fine and only the native build fails; each file compiles alone, so only the build or
// check of the whole tree can see it. This names it there.
import type { TargetLanguage } from '@pyreon/native-compiler'

/** Top-level value declarations the emitters write at column 0, with their visibility. */
const DECLARATION: Record<TargetLanguage, RegExp> = {
  // `let` / `var` / `func`, and a component's view (`struct X: View`).
  swift: /^(private |fileprivate )?(?:(?:let|var|func) ([A-Za-z_]\w*)|struct ([A-Za-z_]\w*)\s*:\s*View\b)/gm,
  // `val` / `var` / `fun` — an extension (`val <T> List<T>.length`, `fun Foo.bar()`) is not a top-level name.
  kotlin: /^(private |internal )?(?:val|var|fun) (?!<)([A-Za-z_]\w*)(?![\w.<])/gm,
}

/** One warning per value name declared by several emitted files when at least one of them is module-visible. */
export function duplicateBindingWarnings(
  target: TargetLanguage,
  outputs: readonly { file: string; code: string }[],
): { file: string; warning: string }[] {
  const declaredBy = new Map<string, { file: string; visible: boolean }[]>()
  for (const { file, code } of outputs) {
    for (const m of code.matchAll(DECLARATION[target])) {
      const name = (m[2] ?? m[3])!
      const list = declaredBy.get(name) ?? []
      // Swift `private` / `fileprivate` and Kotlin `private` are file-scoped; bare and `internal` are module-visible.
      const visible = m[1] === undefined || m[1] === 'internal '
      const seen = list.find((d) => d.file === file)
      if (seen) seen.visible ||= visible
      else list.push({ file, visible })
      declaredBy.set(name, list)
    }
  }
  const out: { file: string; warning: string }[] = []
  for (const [name, decls] of declaredBy) {
    if (decls.length < 2 || !decls.some((d) => d.visible)) continue
    const files = decls.map((d) => d.file)
    const visibleIn = decls.filter((d) => d.visible).map((d) => d.file)
    out.push({
      file: files[1]!,
      warning: `\`${name}\` is declared at the top level of ${files.length} files (${files.join(', ')}) and is visible to the whole app in ${visibleIn.join(', ')} (an exported binding another file imports, a helper function or a component is); an app's files compile into one ${target === 'swift' ? 'Swift module' : 'Kotlin package'}, so the native build fails with a redeclaration even though the TypeScript modules do not clash. Rename one of them.`,
    })
  }

  return out
}
