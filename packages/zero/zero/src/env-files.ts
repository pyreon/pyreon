/**
 * `process.env` for server code on the developer's machine: `zero dev`,
 * `zero build` and `zero preview` fill it from Vite's `.env` files, which Vite
 * itself reads for `import.meta.env` only. A deployed server has the values of
 * its host.
 *
 * Vite is imported inside the function, for the reason in `public-env.ts`.
 */
import { readFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { parseEnv } from 'node:util'
import type { InlineConfig } from 'vite'

/** Vite's rule for the folder that has the files; `false` when the app reads none. */
export function envFolder(config: Pick<InlineConfig, 'envDir' | 'envFile'>, root: string): string | false {
  if (config.envDir === false || config.envFile === false) return false

  return resolve(root, config.envDir ?? '.')
}

/** Whether `file` is one of the files of the folder. */
export function isEnvFile(file: string, folder: string | false): boolean {
  return basename(file).startsWith('.env') && resolve(dirname(file)) === folder
}

type Entries = [key: string, value: string][]

/**
 * What `process.env` has from the files, by folder: one entry for each app of
 * the process. On `globalThis`, because a restart of the dev server can load
 * this module again while the process keeps its variables.
 */
const FROM_FILES = Symbol.for('pyreon.zero.envFiles')
const shared = globalThis as { [FROM_FILES]?: Map<string, Entries> }

/**
 * Fills `process.env` for `mode`. A variable that the process has already, from
 * the shell or the host, wins. Called again, it first takes back what it had
 * set: `loadEnv` prefers what is in `process.env`, so a value that was changed
 * or removed in a file would stay.
 */
export async function fillFromEnvFiles(
  mode: string,
  folder: string | false,
  bun = process.versions.bun !== undefined,
): Promise<void> {
  if (folder === false) return
  const { loadEnv } = await import('vite')
  const fromFiles = (shared[FROM_FILES] ??= new Map())
  const earlier = fromFiles.get(folder) ?? (bun ? readByBun(mode, folder, loadEnv) : [])
  for (const [key, value] of earlier) {
    // Vite has settled `NODE_ENV` before any plugin runs.
    if (key !== 'NODE_ENV' && process.env[key] === value) delete process.env[key]
  }
  const own = Object.entries(loadEnv(mode, folder, '')).filter(([key]) => process.env[key] === undefined)
  for (const [key, value] of own) process.env[key] = value
  fromFiles.set(folder, own)
}

/**
 * Bun fills `process.env` from these files before any code runs, in an order
 * of its own, and from `.env.development` also for a build. A variable that has
 * the value of a file is therefore not the shell's: it is set again in Vite's
 * order, and taken back when the file changes.
 */
function readByBun(mode: string, folder: string, loadEnv: typeof import('vite').loadEnv): Entries {
  const modes = [...new Set([mode, 'development'])]
  const names = ['.env', '.env.local', ...modes.flatMap((name) => [`.env.${name}`, `.env.${name}.local`])]
  const written = names.flatMap((name) => entriesOf(join(folder, name)))
  const keys = new Set(written.map(([key]) => key))
  const { env } = process
  process.env = Object.fromEntries(Object.entries(env).filter(([key]) => !keys.has(key)))
  try {
    // As written, and with a `${…}` in it replaced.
    const replaced = modes.flatMap((name) => Object.entries(loadEnv(name, folder, '')))

    return [...written, ...replaced.filter(([key]) => keys.has(key))]
  } finally {
    process.env = env
  }
}

function entriesOf(file: string): Entries {
  try {
    return Object.entries(parseEnv(readFileSync(file, 'utf8'))) as Entries
  } catch {
    // Most apps have only one or two of the files.
    return []
  }
}
