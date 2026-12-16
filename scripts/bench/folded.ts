/**
 * Runs a bench from a production bundle instead of from source: `bun scripts/bench/folded.ts <bench file> [bench args]`.
 *
 * From source, every dev gate in Pyreon (`process.env.NODE_ENV !== 'production'`) reads the environment on each call, about
 * 20 ns under bun. No app ships that: its bundler replaces the expression with a constant. Rivals resolved from
 * `node_modules` mostly arrive pre-built, so running from source charges that read to Pyreon alone. Bundling folds it on
 * both sides alike.
 *
 * The bundle is written next to the bench's own package, so its imports resolve as they do for the source file, and a
 * bench that re-enters itself per cell re-enters the bundle.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

const [entry, ...args] = process.argv.slice(2)

if (!entry || !existsSync(entry)) {
  console.error('[Pyreon] usage: bun scripts/bench/folded.ts <bench file> [bench args]')
  process.exit(2)
}

const env = { ...process.env, NODE_ENV: 'production' }
let pkg = dirname(resolve(entry))

while (!existsSync(join(pkg, 'package.json'))) pkg = dirname(pkg)
const outDir = join(pkg, 'node_modules', '.bench')
const out = join(outDir, `${basename(entry).replace(/\.ts$/, '')}.folded.mjs`)

mkdirSync(outDir, { recursive: true })
const built = spawnSync(process.execPath, ['build', entry, '--target=bun', `--outfile=${out}`], { env, stdio: ['ignore', 'ignore', 'inherit'] })

if (built.status !== 0) process.exit(built.status ?? 1)
console.log(`bundled with NODE_ENV=production folded: ${out}`)
process.exit(spawnSync(process.execPath, [out, ...args], { env, stdio: 'inherit' }).status ?? 1)
