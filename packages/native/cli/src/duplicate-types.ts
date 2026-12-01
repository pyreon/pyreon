// Two app files whose output declares the same top-level type do not build: every emitted file of an app compiles
// into ONE Swift module and ONE Kotlin package ("invalid redeclaration" / "Redeclaration"). A type copied from a sibling
// `.tsx` is declared only by that sibling (#4949), but a type in a module the native build does not compile (a `.ts`
// types file) has nowhere else to live, so each file that imports it declares it — fine for one importer, a
// redeclaration for two. Each file is compiled alone, so only the build or check of the whole tree can see it; this
// names it there, before the native build fails on it.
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
      warning: `\`${name}\` is declared by ${files.length} files (${files.join(', ')}), and an app's files compile into one ${target === 'swift' ? 'Swift module' : 'Kotlin package'}, so the native build fails with a redeclaration. A type imported from a module the native build does not compile (a \`.ts\` file) is declared by each file that imports it: move it into a \`.tsx\` module (which declares it once) or import it in one file only.`,
    })
  }

  return out
}
