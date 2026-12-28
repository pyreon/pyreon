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

/** A JS compiler build: its JSX transform and its Plain Mode pre-pass. */
export type JsBackend = { transformJSX_JS: typeof transformJSX_JS; transformPlain: typeof transformPlain }

export interface CorpusResult {
  files: number
  plainFiles: number
  compilations: number
  /** Compilations where the JS backend threw (each side's throw text is compared too). */
  jsThrows: number
  headVsJs: string[]
  baseVsHead: string[]
  baseJsVsJs: string[]
  /** The native Plain Mode pre-pass differs from the JS one (also counted in `headVsJs`). */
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

/** One backend's whole pipeline for a file: its own pre-pass, then its own JSX transform. */
function pipelineJs(b: JsBackend, src: string, f: string, ssr: boolean): string {
  return run(() => {
    const plained = detectPlain(src) ? b.transformPlain(src, f) : null
    return b.transformJSX_JS(plained ? plained.code : src, f, { ssr }).code
  })
}

function pipelineNative(b: NativeModule, src: string, f: string, ssr: boolean): string {
  return run(() => {
    const plained = detectPlain(src) && b.transformPlain ? b.transformPlain(src, f, null) : null
    return b.transformJsx(plained ? plained.code : src, f, ssr, null).code
  })
}

/**
 * Every backend compiles every file through its OWN pipeline (pre-pass + JSX),
 * so a Plain Mode file's output reflects each backend's pre-pass too. `files`
 * defaults to the whole corpus; the test passes one part of it at a time.
 */
export function corpusParity(
  head: NativeModule,
  base: NativeModule | null,
  baseJs: JsBackend | null,
  files: readonly string[] = corpusFiles(),
): CorpusResult {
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
  const headJs: JsBackend = { transformJSX_JS, transformPlain }
  for (const f of files) {
    const src = readFileSync(join(repoRoot, f), 'utf8')
    if (detectPlain(src)) {
      const js = transformPlain(src, f)
      if (js) {
        r.plainFiles++
        if (head.transformPlain && head.transformPlain(src, f, null)?.code !== js.code) r.plainPrepass.push(f)
      }
    }
    for (const ssr of [false, true]) {
      r.compilations++
      const js = pipelineJs(headJs, src, f, ssr)
      if (js.startsWith('THROW ')) r.jsThrows++
      const rs = pipelineNative(head, src, f, ssr)
      if (rs !== js) r.headVsJs.push(`${f} ssr=${ssr}`)
      if (baseJs && pipelineJs(baseJs, src, f, ssr) !== js) r.baseJsVsJs.push(`${f} ssr=${ssr}`)
      if (base && pipelineNative(base, src, f, ssr) !== rs) r.baseVsHead.push(`${f} ssr=${ssr}`)
    }
  }

  return r
}
