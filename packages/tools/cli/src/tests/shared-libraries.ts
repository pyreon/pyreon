/**
 * TypeScript for tests that make a program per case. Each program parses the declarations of the language and the DOM
 * again (lib.es*.d.ts, lib.dom.d.ts), which is nearly all of its time, and coverage makes that several times slower. These
 * programs share the parsed files, as the ones of an editor do.
 */
import { dirname } from 'node:path'
import type ts from 'typescript'

type TS = typeof ts

export function sharingLibraries(typescript: TS): TS {
  const parsed = new Map<string, ts.SourceFile | undefined>()

  return {
    ...typescript,
    createCompilerHost(options, setParentNodes) {
      const host = typescript.createCompilerHost(options, setParentNodes)
      const libraries = dirname(typescript.getDefaultLibFilePath(options))
      const { getSourceFile } = host
      host.getSourceFile = (file, version, ...rest) => {
        if (dirname(file) !== libraries) return getSourceFile(file, version, ...rest)
        const key = `${typeof version === 'object' ? version.languageVersion : version} ${setParentNodes} ${file}`
        if (!parsed.has(key)) parsed.set(key, getSourceFile(file, version, ...rest))

        return parsed.get(key)
      }

      return host
    },
  }
}
