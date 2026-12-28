export interface CompiledFile {
  code: string
  map: { mappings: string } | null
}

export declare const readCompiler: () => { code: string; version: string }

export declare function ownJsx(): {
  name: string
  enforce: 'pre'
  transform: { filter: { id: RegExp }; handler: (code: string, id: string) => Promise<CompiledFile> }
}

export declare const packagesWithOwnJsx: (root: string) => string[]

export declare const usesOwnJsx: (folder: string) => boolean
