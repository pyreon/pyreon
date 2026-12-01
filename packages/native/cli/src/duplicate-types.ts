// Two app files whose output declares the same top-level type do not build: every emitted file of an app compiles
// into ONE Swift module and ONE Kotlin package ("invalid redeclaration" / "Redeclaration"). A type one file imports
// from another is declared once per build (#4949, `compiledSet`), so what is left is two files each declaring their
// OWN type of one name (a local `type Row` is module-level natively). Each file is compiled alone, so only the build
// or check of the whole tree can see it; this names it there, before the native build fails on it.
import type { TargetLanguage } from '@pyreon/native-compiler'

/** Top-level type declarations the emitters write at column 0. */
const DECLARATION: Record<TargetLanguage, RegExp> = {
  swift: /^(?:struct|enum|final class|class|actor|protocol) ([A-Za-z_]\w*)\b/gm,
  kotlin: /^(?:data class|enum class|sealed class|sealed interface|class|interface|object) ([A-Za-z_]\w*)\b/gm,
}

/** One warning per type name that more than one emitted file declares. */
export function duplicateTypeWarnings(
  target: TargetLanguage,
  outputs: readonly { file: string; code: string }[],
): { file: string; warning: string }[] {
  const declaredBy = new Map<string, string[]>()
  for (const { file, code } of outputs) {
    for (const m of code.matchAll(DECLARATION[target])) {
      // A component's view is the component, not a type an import carries: two same-named components are a separate
      // matter, and the case this names is a copied model type.
      if (target === 'swift' && /^[^{\n]*:\s*View\b/.test(code.slice(m.index!, code.indexOf('\n', m.index!)))) continue
      const files = declaredBy.get(m[1]!) ?? []
      if (!files.includes(file)) files.push(file)
      declaredBy.set(m[1]!, files)
    }
  }
  const out: { file: string; warning: string }[] = []
  for (const [name, files] of declaredBy) {
    if (files.length < 2) continue
    out.push({
      file: files[1]!,
      warning: `\`${name}\` is declared by ${files.length} files (${files.join(', ')}), and an app's files compile into one ${target === 'swift' ? 'Swift module' : 'Kotlin package'}, so the native build fails with a redeclaration. Each of these files declares its own type of that name (a local \`interface Props\` / \`type Row\` is a module-level type natively): rename one, or declare it once in one \`.tsx\` file and import it from there`,
    })
  }

  return out
}
