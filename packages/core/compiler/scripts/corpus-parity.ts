/**
 * Full-corpus backend parity: compile every file the repo's own builds feed the
 * JSX transform, through the JS backend and the native binary, and report
 * every file whose emit differs. Optionally compare a second native binary
 * (a build of the base branch) against this one: a walker rewrite must not
 * change the emit of any existing code.
 *
 *   bun packages/core/compiler/scripts/corpus-parity.ts
 *   bun packages/core/compiler/scripts/corpus-parity.ts --base=/path/to/main/pyreon-compiler.node
 *   bun packages/core/compiler/scripts/corpus-parity.ts --base-js=/path/to/main/compiler/src/jsx.ts
 *
 * Get a base binary by building the base commit's crate
 * (`bun scripts/build-native.ts` in a worktree of it) and copying its
 * `native/pyreon-compiler.node` somewhere outside the tree. For the base JS
 * backend, extract the base commit's compiler sources
 * (`git archive <base> packages/core/compiler/src | tar -x -C <dir>`) and pass
 * its `jsx.ts`.
 *
 * Corpus: the TRACKED `.tsx`, `.jsx` and `.pyreon` files under `docs/src`,
 * `examples` and `packages` (the extensions `@pyreon/vite-plugin` transforms;
 * a `.ts` file never reaches it and parses differently as TSX). Each file is
 * compiled client and SSR, through each backend's OWN pipeline: a Plain Mode
 * file goes through that backend's pre-pass first, so a pre-pass change shows
 * up in the base comparisons (the native-vs-JS pre-pass list is printed too).
 *
 * Exit code 1 on any output difference or a backend throw on one side only. A
 * base comparison that differs is the change's own effect on existing code:
 * judge each listed file.
 * The JS ≡ native half also runs as a test (`src/tests/corpus-parity.test.ts`,
 * a few seconds) wherever the binary is built.
 */
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { corpusParity, type JsBackend, type NativeModule } from '../src/tests/_corpus-parity'

const pkgDir = dirname(dirname(fileURLToPath(import.meta.url)))

const requireAddon = createRequire(import.meta.url)

const arg = (name: string): string | undefined =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)

const head = requireAddon(join(pkgDir, 'native', 'pyreon-compiler.node')) as NativeModule
const baseArg = arg('base')
const base = baseArg ? (requireAddon(resolve(baseArg)) as NativeModule) : null
if (base === head) throw new Error('[Pyreon] [corpus-parity] --base resolved to the same binary as the package')
const baseJsArg = arg('base-js')

// The base JS backend: its `jsx.ts` and the `plain.ts` beside it.
const baseJs: JsBackend | null = baseJsArg
  ? {
      transformJSX_JS: ((await import(resolve(baseJsArg))) as JsBackend).transformJSX_JS,
      transformPlain: ((await import(join(dirname(resolve(baseJsArg)), 'plain.ts'))) as JsBackend).transformPlain,
    }
  : null

const started = performance.now()
const r = corpusParity(head, base, baseJs)
const seconds = ((performance.now() - started) / 1000).toFixed(1)

const report = (label: string, list: string[]): void => {
  console.log(`${label}: ${list.length} differ`)
  for (const l of list) console.log(`  ${l}`)
}

console.log(
  `[corpus-parity] ${r.files} files (${r.plainFiles} Plain Mode), ${r.compilations} compilations (JS threw on ${r.jsThrows}), ${seconds}s`,
)

report('native (this tree) vs JS', r.headVsJs)
if (base) report('native base vs native (this tree)', r.baseVsHead)
if (baseJs) report('JS base vs JS (this tree)', r.baseJsVsJs)
report('Plain Mode pre-pass, native vs JS', r.plainPrepass)
if (r.headVsJs.length > 0 || r.baseVsHead.length > 0 || r.baseJsVsJs.length > 0) process.exit(1)
