// Every emitted file of an app compiles into ONE Swift module and ONE Kotlin package. The app's own types each have one
// name there (`type-names.ts` of the compiler). What is left are the types that native code makes for something else and
// names after it: the class of a store or model (its id), the type of a schema, a feature or a component's inline props.
// Each file is compiled alone, so only the build or check of the whole tree sees that two files make the same one; this
// names it there, before the native build fails on it.
import type { TargetLanguage } from '@pyreon/native-compiler'

/** Top-level type declarations the emitters write at column 0. */
const DECLARATION: Record<TargetLanguage, RegExp> = {
  swift: /^(?:struct|enum|final class|class|actor|protocol) ([A-Za-z_]\w*)\b/gm,
  kotlin: /^(?:data class|enum class|sealed class|sealed interface|class|interface|object) ([A-Za-z_]\w*)\b/gm,
}

/** One warning per type name that more than one emitted file declares. */
export function duplicateTypeWarnings(target: TargetLanguage, outputs: readonly { file: string; code: string }[]): { file: string; warning: string }[] {
  const declaredBy = new Map<string, Set<string>>()
  for (const { file, code } of outputs) {
    for (const { 1: name, index } of code.matchAll(DECLARATION[target])) {
      // A component's view is a value of the app: `duplicate-bindings.ts`.
      if (target === 'swift' && /^[^{\n]*:\s*View\b/.test(code.slice(index, code.indexOf('\n', index)))) continue
      declaredBy.set(name!, (declaredBy.get(name!) ?? new Set()).add(file))
    }
  }

  return [...declaredBy].flatMap(([name, by]) => {
    if (by.size < 2) return []
    const files = [...by]
    const madeFor = /^Pyreon[A-Za-z]+_(.+)$/.exec(name)?.[1]
    const unit = target === 'swift' ? 'Swift module' : 'Kotlin package'

    return [{
      file: files[1]!,
      warning: `\`${name}\` is declared by ${by.size} files (${files.join(', ')}), and an app's files compile into one ${unit}, so the native build fails with a redeclaration. ${madeFor === undefined ? 'Native code makes a type for a prop with an inline type, and names it after the component and the prop (`CardItem` for `item` of `Card`). Give the type of that prop a name of its own, or rename the component or the type of that name' : `It is made for \`${madeFor}\`, which each of them declares (a store or model of that id, or a schema or feature of that name): give one another id or name`}`,
    }]
  })
}
