// @vitest-environment node
/**
 * What a page is made of, when only the server runs it: which files of a route
 * file count. Each case is a small server build, so Vite and the compiler write
 * the imports as they do in an app.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { build } from 'vite'
import { afterAll, describe, expect, it } from 'vitest'
import { transformServerActions } from '../actions-transform'
import { ROUTE_EXPORT_NAMES } from '../route-exports'
import { ShownModules } from '../shown-modules'

const TIMEOUT_MS = 60_000
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-shown-')))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

/** The files of `src/files`. Every one has the same exports. */
const FILES = ['own.svg', 'other.svg', 'server.svg', 'server.ts', 'part.tsx', 'post.tsx', 'icon.ts', 'side.ts']

/** The files in `src/files` that the page `src/routes/page.tsx` shows. `adds` is the code that a plugin puts into the page, before or after all others. */
async function shownFiles(page: string, lib = '', adds = '', enforce: 'pre' | 'post' = 'pre'): Promise<string[]> {
  const root = mkdtempSync(join(scratch, 'app-'))
  for (const dir of ['routes', 'files']) mkdirSync(join(root, 'src', dir), { recursive: true })
  const pageFile = join(root, 'src/routes/page.tsx')
  writeFileSync(pageFile, page)
  writeFileSync(join(root, 'src/lib.ts'), lib)
  for (const file of FILES) writeFileSync(join(root, 'src/files', file), '')
  const shown = new ShownModules(new Set([pageFile]))
  let found: string[] = []
  await build({
    cacheDir: join(root, '.cache'),
    root,
    configFile: false,
    logLevel: 'error',
    resolve: { alias: { '~': join(root, 'src') } },
    build: { ssr: pageFile, write: false, rolldownOptions: { external: /^@pyreon\// } },
    plugins: [
      pyreon(),
      {
        name: 'test:app',
        enforce: 'pre',
        load: (id) => (id.includes('/src/files/') ? 'export const [own, server, guard, middleware] = []; export default 1' : null),
        transform: (code, id) => transformServerActions(code, id, id, true),
        async buildEnd() {
          for (const id of this.getModuleIds()) await shown.read(this.getModuleInfo(id)?.code ?? '', id, (specifier, importer) => this.resolve(specifier, importer))
        },
        generateBundle() {
          found = [...shown.all((id) => this.getModuleInfo(id))]
        },
      },
      { name: 'test:adds', enforce, transform: (code, id) => (id === pageFile ? `${code}\n${adds}` : null) },
    ],
  })

  return found.filter((id) => id.includes('/src/files/')).map((id) => basename(id)).sort()
}

const VALUES: Partial<Record<(typeof ROUTE_EXPORT_NAMES)[number], string>> = {
  action: 'defineAction(() => server)',
  middleware: '[() => server]',
  search: '{ parse: () => server }',
}

const OWN = `import own from '../files/own.svg'\n`
const SERVER = `import server from '../files/server.svg'\n`
const ACTIONS = `import { defineAction } from '@pyreon/zero/actions'\n`
const PAGE = `\nexport default () => <img src={own} />`
const FORM = `\nexport default () => <Form action={action}><img src={own} /></Form>`

describe('a page shows', { timeout: TIMEOUT_MS }, () => {
  it.each(ROUTE_EXPORT_NAMES.map((name) => [name, ['error', 'loader', 'meta'].includes(name)] as const))(
    'what its component uses; the files of `%s`: %s',
    async (name, isShown) => {
      const page = `${ACTIONS}${OWN}${SERVER}export const ${name} = ${VALUES[name] ?? '() => server'}${PAGE}`
      expect(await shownFiles(page)).toEqual(isShown ? ['own.svg', 'server.svg'] : ['own.svg'])
    },
  )

  it.each<[what: string, files: string[], page: string, lib?: string]>([
    [
      'what a layout, a helper and a part that loads on demand use',
      ['other.svg', 'own.svg', 'part.tsx'],
      `${OWN}import other from '../files/other.svg'
const helper = () => own
const Part = lazy(() => import('../files/part.tsx'))
export const guard = () => helper()
export function layout() { return <img src={helper()} alt={other}><Part /></img> }`,
    ],
    ['a file that its component names in another way than its guard', ['own.svg'], `${OWN}import again from '~/files/own.svg'\nexport const guard = () => own\nexport default () => <img src={again} />`],
    ['nothing of a guard in a list of exports', ['own.svg'], `${OWN}${SERVER}const check = () => server\nfunction Page() { return <img src={own} /> }\nexport { Page as default, check as guard }`],
    ['nothing of a guard or a middleware from another file', ['own.svg'], `${OWN}export { guard, middleware } from '../files/server.ts'${PAGE}`],
    ['nothing of a file that is a middleware', ['own.svg'], `${OWN}export * as middleware from '../files/server.ts'${PAGE}`],
    ['nothing of a file of which it uses a type', ['own.svg'], `${OWN}import type { Kind } from '../lib'\nimport { file } from '../lib'\nexport const middleware = () => file()\nconst alt: Kind = 'a'\nexport default () => <img src={own} alt={alt} />`, `${SERVER.replace('../', './')}export type Kind = 'a'\nexport const file = () => server`],
    ['nothing of a file of which it uses a type beside a value of the guard', ['own.svg'], `${OWN}import { type Kind, file } from '../lib'\nexport const guard = () => file()\nconst alt: Kind = 'a'\nexport default () => <img src={own} alt={alt} />`, `${SERVER.replace('../', './')}export type Kind = 'a'\nexport const file = () => server`],
    ['a file that it only loads', ['own.svg', 'side.ts'], `${OWN}import '../files/side.ts'\nexport const guard = () => 1${PAGE}`],
    ['a helper file as a whole, also when its guard uses the other half', ['own.svg', 'server.svg'], `import { own, server } from '../lib'\nexport const guard = () => server${PAGE}`, `export { default as own } from './files/own.svg'\nexport { default as server } from './files/server.svg'`],
  ])('%s', async (_what, files, page, lib) => {
    expect(await shownFiles(page, lib)).toEqual(files)
  })

  it.each<[how: string, page: string, lib?: string]>([
    ['in place', `${ACTIONS}${OWN}${SERVER}export const action = defineAction(async () => server)${FORM}`],
    ['by name', `${ACTIONS}${OWN}${SERVER}async function save() { return server }\nexport const action = defineAction(save)${FORM}`],
    ['by name, with a helper and a constant', `${ACTIONS}${OWN}${SERVER}const target = make(server)\nconst send = () => target\nconst save = async () => send()\nexport const action = defineAction(save)${FORM}`],
    ['that calls a function', `${ACTIONS}${OWN}${SERVER}function send() { return server }\nexport const action = defineAction(() => send())${FORM}`],
    ['of another file', `${OWN}import { action } from '../lib'${FORM}`, `${ACTIONS}${SERVER.replace('../', './')}const save = () => server\nexport const action = defineAction(save)`],
  ])('nothing of the handler of an action %s', async (_how, page, lib) => {
    expect(await shownFiles(page, lib)).toEqual(['own.svg'])
  })

  it('what its component and the handler of its action share', async () => {
    const shared = `const image = () => own\nexport const action = defineAction(() => [image(), server])\nexport default () => <Form action={action}><img src={image()} /></Form>`
    expect(await shownFiles(`${ACTIONS}${OWN}${SERVER}${shared}`)).toEqual(['own.svg'])
    const lib = `${ACTIONS}import own from './files/own.svg'\nimport icon from './files/icon.ts'\nexport const action = defineAction(() => own)\nexport const sign = icon`
    expect(await shownFiles(`import { action } from '../lib'\nexport default () => <Form action={action} />`, lib)).toEqual(['icon.ts'])
  })

  it.each<[what: string, files: string[], page: string]>([
    ['of a glob in its component', ['own.svg'], `export default () => <Gallery all={import.meta.glob('../files/ow*.svg')} />`],
    ['of a glob beside a guard', ['own.svg'], `${SERVER}export const guard = () => server\nconst all = import.meta.glob('../files/ow*.svg')\nexport default () => <Gallery all={all} />`],
    ['of its own glob, not those of the guard', ['own.svg'], `export const guard = () => import.meta.glob('../files/server.*', { eager: true })\nexport default () => <Gallery all={import.meta.glob('../files/ow*.svg', { eager: true })} />`],
    ['none of a glob in its guard', [], `export const guard = () => import.meta.glob('../files/server.*')\nexport default () => <p />`],
    [
      'of the template import in its component, beside the paths of a glob',
      ['part.tsx', 'post.tsx'],
      `export const getStaticPaths = () => Object.keys(import.meta.glob('../files/*.tsx')).map((file) => ({ params: { file } }))
const Text = lazy(() => import(\`../files/\${slug()}.tsx\`))
export default () => <Text />`,
    ],
    [
      'of the template import in its component, beside the files of a glob in its guard',
      ['part.tsx', 'post.tsx'],
      `export const guard = () => import.meta.glob('../files/server.*')
const Text = lazy(() => import(\`../files/\${slug()}.tsx\`))
export default () => <Text />`,
    ],
  ])('the files %s', async (_what, files, page) => {
    expect(await shownFiles(page)).toEqual(files)
  })

  it.each(['pre', 'post'] as const)('a file that a plugin imports for it (enforce: %s)', async (enforce) => {
    const adds = `import Card from '../files/icon.ts'\nCard.shown = true`
    expect(await shownFiles(`export const getStaticPaths = () => Object.keys(import.meta.glob('../files/*.ts'))\nexport default () => <p />`, '', adds, enforce)).toEqual(['icon.ts'])
    expect(await shownFiles(`${SERVER}export const guard = () => server\nexport default () => <p />`, '', adds, enforce)).toEqual(['icon.ts'])
  })
})
