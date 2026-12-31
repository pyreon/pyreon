/**
 * `globalThis.__PYREON_HYDRATES__`: whether a page of the app may bring data
 * from a server that the browser takes over.
 *
 * With `false` a package leaves out the code that takes it, and an app that only
 * mounts is smaller. Nobody has to say so: when the chunks of a build are
 * finished, before they are minified, the bundler lists which exports of each
 * module are in them, and an app without `hydrateRoot` has no page to take over.
 *
 * Every doubt answers `true`, and then all works as without the plugin. So does
 * a server in the project: `mount()` on a page that came from it draws the page
 * again, with the data that is in it. The name stays as it is where the app is
 * not known (`buildsAnApp`), and in the dev server and in tests.
 */
import type { Plugin, ResolvedConfig } from 'vite'
import { findInDependencies } from './project-files'
import { packageNameOf } from './pyreon-package-file'
import { buildsAnApp, projectDir, sharesPyreon } from './users-flag'

export const HYDRATES_FLAG = 'globalThis.__PYREON_HYDRATES__'

type RenderChunk = Extract<NonNullable<Plugin['renderChunk']>, { handler: unknown }>
type Chunks = Parameters<RenderChunk['handler']>[3]['chunks']

/** Writes the answer into the chunks that ask for it. Before other plugins change them: what they make of the code no list says. */
export const answerHydrates: RenderChunk = {
  order: 'pre',
  filter: { code: HYDRATES_FLAG },
  handler(code, _chunk, _options, { chunks }) {
    const { config } = this.environment
    if (!buildsAnApp(config)) return null
    const answer = String(isOpen(config) || hasCopy(chunks) || mayHydrate(chunks) || mayHaveServer(projectDir(config)))

    // As long as the name was, so the source map stays right.
    return { code: code.replaceAll(HYDRATES_FLAG, answer.padEnd(HYDRATES_FLAG.length)), map: null }
  },
}

/** Whether something else may run on the page than what is in these chunks, or no minifier takes the code out. */
function isOpen({ build: { minify, rolldownOptions }, plugins }: ResolvedConfig): boolean {
  return !minify || rolldownOptions.external !== undefined || (Array.isArray(rolldownOptions.output) && rolldownOptions.output.length > 1) || sharesPyreon(plugins)
}

/**
 * Whether the file of another package has a copy of Pyreon in it: a widget that
 * was built with all it needs. The answer would be written into that copy too,
 * and what it calls has names of its own there, or none.
 */
function hasCopy(chunks: Chunks): boolean {
  return Object.values(chunks)
    .flatMap(({ modules }) => Object.entries(modules))
    .some(([id, { code }]) => code?.includes(HYDRATES_FLAG) && !packageNameOf(id).startsWith('@pyreon/'))
}

/**
 * Whether `hydrateRoot` is in one of the chunks, under whatever name the app
 * calls it. An app that mounts has `mount` in the list: without it the list does
 * not say what is in the chunks (a copy of Pyreon that was bundled before).
 */
export function mayHydrate(chunks: Chunks): boolean {
  let mounts = false
  for (const { modules } of Object.values(chunks)) {
    for (const [id, module] of Object.entries(modules)) {
      const names: readonly string[] | undefined = module.renderedExports
      if (!names || names.includes('hydrateRoot')) return true
      mounts ||= names.includes('mount') && /[\\/]runtime-dom[\\/]/.test(id)
    }
  }

  return !mounts
}

/** What writes data into a page: `@pyreon/server`, and what is built on it. */
const SERVER = /^@pyreon\/(?:server|zero)\b/

/** Whether the project, or a package it uses at any depth, depends on a server of Pyreon. One that cannot be read may. */
function mayHaveServer(root: string): boolean {
  return findInDependencies(
    root,
    (name) => name.startsWith('@pyreon/'),
    (found) => found === null || found.names.some((name) => SERVER.test(name)),
  )
}
