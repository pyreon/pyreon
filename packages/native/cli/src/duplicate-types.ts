// Two app files whose output declares the same top-level type do not build: every emitted file of an app compiles
// into ONE Swift module and ONE Kotlin package ("invalid redeclaration" / "Redeclaration"). A type one file imports
// from another is declared once per build, by ONE file per type (#4949, `compiledSet`), so what is left is two different
// types of one name: two files each declaring their OWN (a local `type Row` is module-level natively), or a file's own
// type next to a type of that name another file imports. The advice differs, so the source says which it is. Each file is compiled alone, so only the build
// or check of the whole tree can see it; this names it there, before the native build fails on it.
import { readFileSync } from 'node:fs'
import type { TargetLanguage } from '@pyreon/native-compiler'

/** Top-level type declarations the emitters write at column 0. */
const DECLARATION: Record<TargetLanguage, RegExp> = {
  swift: /^(?:struct|enum|final class|class|actor|protocol) ([A-Za-z_]\w*)\b/gm,
  kotlin: /^(?:data class|enum class|sealed class|sealed interface|class|interface|object) ([A-Za-z_]\w*)\b/gm,
}

/**
 * Whether the source at `file` declares the type `name` itself (`interface` / `type` / `enum` at its top level), as
 * opposed to its output declaring a COPY of a type it imports (`inline-hooks.ts`). Unreadable: treated as its own.
 */
function declaresOwn(file: string, name: string, readSource: (file: string) => string | undefined): boolean {
  const source = readSource(file)
  if (source === undefined) return true

  return new RegExp(`^\\s*(?:export\\s+)?(?:declare\\s+)?(?:interface|type|(?:const\\s+)?enum|class)\\s+${name}\\b`, 'm').test(source)
}

const readSourceFile = (file: string): string | undefined => {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}

/** One warning per type name that more than one emitted file declares. */
export function duplicateTypeWarnings(
  target: TargetLanguage,
  outputs: readonly { file: string; code: string }[],
  readSource: (file: string) => string | undefined = readSourceFile,
): { file: string; warning: string }[] {
  const declaredBy = new Map<string, string[]>()
  for (const { file, code } of outputs) {
    for (const m of code.matchAll(DECLARATION[target])) {
      // A component's view is the component, not a type an import carries: two same-named components are a separate
      // matter, and the case this names is a model type.
      if (target === 'swift' && /^[^{\n]*:\s*View\b/.test(code.slice(m.index!, code.indexOf('\n', m.index!)))) continue
      const files = declaredBy.get(m[1]!) ?? []
      if (!files.includes(file)) files.push(file)
      declaredBy.set(m[1]!, files)
    }
  }
  const out: { file: string; warning: string }[] = []
  const unit = target === 'swift' ? 'Swift module' : 'Kotlin package'
  for (const [name, files] of declaredBy) {
    if (files.length < 2) continue
    const own = files.filter((f) => declaresOwn(f, name, readSource))
    const copied = files.filter((f) => !own.includes(f))
    out.push({
      file: files[1]!,
      warning:
        copied.length === 0
          ? `\`${name}\` is declared by ${files.length} files (${files.join(', ')}), and an app's files compile into one ${unit}, so the native build fails with a redeclaration. Each of these files declares its own type of that name (a local \`interface Props\` / \`type Row\` is a module-level type natively): rename one, or declare it once in one \`.tsx\` file and import it from there`
          : `\`${name}\` is declared by ${files.length} files (${files.join(', ')}), and an app's files compile into one ${unit}, so the native build fails with a redeclaration. ${own.length > 0 ? `${own.join(', ')} declare${own.length === 1 ? 's' : ''} a type \`${name}\` of ${own.length === 1 ? 'its' : 'their'} own, and ` : ''}${copied.join(', ')} import${copied.length === 1 ? 's' : ''} a DIFFERENT type \`${name}\` from another module (each declaration of an imported type is that one type): two types share one name natively. Rename one of them`,
    })
  }

  return out
}
