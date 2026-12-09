/**
 * The full-corpus backend parity sweep (see `scripts/corpus-parity.ts` for the
 * CLI and what the corpus is). Shared by the CLI and `corpus-parity.test.ts`.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transformJSX_JS } from '../jsx'
import { detectPlain, transformPlain } from '../plain'

export type NativeModule = {
  transformJsx: (code: string, filename: string, ssr: boolean, known: string[] | null) => { code: string }
  transformPlain?: (code: string, filename: string, known: string[] | null) => { code: string } | null
}

type JsBackend = typeof transformJSX_JS

export interface CorpusResult {
  files: number
  plainFiles: number
  compilations: number
  /** Compilations where the JS backend threw (each side's throw text is compared too). */
  jsThrows: number
  headVsJs: string[]
  baseVsHead: string[]
  baseJsVsJs: string[]
  /** Informational: the native Plain Mode pre-pass differs from the JS one. */
  plainPrepass: string[]
}

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '..', '..', '..', '..', '..')

/** The tracked files the vite-plugin would transform. */
export function corpusFiles(): string[] {
  return execFileSync('git', ['ls-files', '--', 'docs/src', 'examples', 'packages'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\n')
    .filter((f) => /\.(tsx|jsx|pyreon)$/.test(f))
}

function run(fn: () => string): string {
  try {
    return fn()
  } catch (e) {
    return `THROW ${String(e).split('\n')[0]}`
  }
}

export function corpusParity(head: NativeModule, base: NativeModule | null, baseJs: JsBackend | null): CorpusResult {
  const files = corpusFiles()
  const r: CorpusResult = {
    files: files.length,
    plainFiles: 0,
    compilations: 0,
    jsThrows: 0,
    headVsJs: [],
    baseVsHead: [],
    baseJsVsJs: [],
    plainPrepass: [],
  }
  for (const f of files) {
    let src = readFileSync(join(repoRoot, f), 'utf8')
    if (detectPlain(src)) {
      const js = transformPlain(src, f)
      if (js) {
        r.plainFiles++
        if (head.transformPlain && head.transformPlain(src, f, null)?.code !== js.code) r.plainPrepass.push(f)
        src = js.code
      }
    }
    for (const ssr of [false, true]) {
      r.compilations++
      const js = run(() => transformJSX_JS(src, f, { ssr }).code)
      if (js.startsWith('THROW ')) r.jsThrows++
      const rs = run(() => head.transformJsx(src, f, ssr, null).code)
      if (rs !== js) r.headVsJs.push(`${f} ssr=${ssr}`)
      if (baseJs && run(() => baseJs(src, f, { ssr }).code) !== js) r.baseJsVsJs.push(`${f} ssr=${ssr}`)
      if (base && run(() => base.transformJsx(src, f, ssr, null).code) !== rs) r.baseVsHead.push(`${f} ssr=${ssr}`)
    }
  }

  return r
}
