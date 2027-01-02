/**
 * What takes over the markup of a server comes with `hydrateRoot` and not with
 * `mount`. These are built files, because that is where the difference is: an
 * app that never hydrates does not carry it, and one that starts with `mount`
 * and loads `hydrateRoot` later adopts as one that starts with it. The same for the
 * templates that need their namespace: icons in a page do not bring their code.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { constants, runInThisContext } from 'node:vm'
import { transformJSX_JS } from '@pyreon/compiler'
import { renderToString } from '@pyreon/runtime-server'
import { build, type BuildOptions, type Plugin } from 'esbuild'
import { rolldown } from 'rolldown'
import { evalApp } from './_compiled-app'

/** Text, an event, a list, a condition, a component as a child and a value that is an element. */
const COUNTER = `
  import { For } from '@pyreon/core'
  import { signal } from '@pyreon/reactivity'
  const Row = (props) => <li class={props.on() ? 'on' : 'off'}>{props.name}</li>
  export function App() {
    const count = signal(0)
    const rows = signal(['a', 'b'])
    const icon = <i>*</i>
    const more = () => { count.set(count() + 1); rows.set([...rows(), 'r' + count()]) }
    return (
      <section>
        <button onClick={more}>{icon} Clicked {count()} times</button>
        <ul><For each={rows()} by={(name) => name}>{(name) => <Row name={name} on={() => count() % 2 === 1} />}</For></ul>
        <div>{count() > 1 ? <b>many</b> : <em>few</em>}</div>
        <p>{rows().map((name) => <span>{name}</span>)}</p>
      </section>
    )
  }
`

const ENTRY = `
  import { mount } from '@pyreon/runtime-dom'
  import { App } from './app.tsx'
  export const start = (el) => mount(<App />, el)
  export const island = () => import('./island.tsx')
`

const ISLAND = `
  import { hydrateRoot } from '@pyreon/runtime-dom'
  import { App } from './app.tsx'
  export const take = (el) => hydrateRoot(el, <App />)
`

const MOUNTED = `
  import { mount } from '@pyreon/runtime-dom'
  import { App } from './app.tsx'
  mount(<App />, document.body)
`

const ICON = `
  import { mount } from '@pyreon/runtime-dom'
  const Icon = (props) => <svg {...props}><title>Save</title><path d="M0 0h8" /></svg>
  const App = (props) => <button onClick={props.save}><svg class={props.tone}><path d="M0 0h8" /></svg> Save <Icon /></button>
  mount(<App />, document.body)
`

/** `<g>` in a file of its own is SVG content that does not say so. */
const DRAWING = `
  import { mount } from '@pyreon/runtime-dom'
  const Edge = (props) => <g><path d={props.d} /></g>
  mount(<Edge d="M0 0h8" />, document.querySelector('svg'))
`

/** Hydrates as `island.tsx` does, and the compiler makes no template of it. */
const BY_HAND = `
  import { For, h } from '@pyreon/core'
  import { signal } from '@pyreon/reactivity'
  import { hydrateRoot } from '@pyreon/runtime-dom'
  const rows = signal(['a', 'b'])
  const App = () => h('section', null,
    h('button', { onClick: () => rows.set([...rows(), 'c']) }, () => rows().length, ' rows'),
    h('ul', null, h(For, { each: rows, by: (name) => name }, (name) => h('li', null, name))),
  )
  hydrateRoot(document.body, h(App, null))
`

/** Written by hand too, and a part of it that has templates comes later, in a file of its own. */
const LATE = `
  import { h, lazy, Suspense } from '@pyreon/core'
  import { hydrateRoot } from '@pyreon/runtime-dom'
  const Part = lazy(() => import('./app.tsx').then(({ App }) => ({ default: App })))
  hydrateRoot(document.body, h(Suspense, { fallback: null }, h(Part, null)))
`

const source: Record<string, string> = {
  'app.tsx': COUNTER,
  'by-hand.tsx': BY_HAND,
  'drawing.tsx': DRAWING,
  'entry.tsx': ENTRY,
  'icon.tsx': ICON,
  'island.tsx': ISLAND,
  'late.tsx': LATE,
  'mounted.tsx': MOUNTED,
}

const packages = resolve(import.meta.dirname, '../../..')
let dir: string

const compiled: Plugin = {
  name: 'compiled',
  setup(b) {
    b.onResolve({ filter: /^(\.\/)?(app|by-hand|drawing|entry|icon|island|mounted)\.tsx$/ }, ({ path }) => ({ path: path.replace('./', ''), namespace: 'app' }))
    b.onResolve({ filter: /^@pyreon\// }, ({ path }) => {
      const [, name, sub = 'index'] = path.split('/') as [string, string, string?]

      return { path: `${packages}/${name}/src/${sub}.ts` }
    })
    // `import { version } from '../package.json'`: a module that says what is not exported is an error here.
    b.onLoad({ filter: /package\.json$/ }, ({ path }) => {
      const { name, version } = JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>

      return { contents: `export const name = ${JSON.stringify(name)}, version = ${JSON.stringify(version)}`, loader: 'js' }
    })
    b.onLoad({ filter: /.*/, namespace: 'app' }, ({ path }) => ({
      contents: transformJSX_JS(source[path] as string, path, { templatizeComponentChildren: true }).code,
      loader: 'tsx',
    }))
  },
}

const options = {
  bundle: true,
  format: 'esm',
  minify: true,
  jsx: 'automatic',
  jsxImportSource: '@pyreon/core',
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [compiled],
} satisfies BuildOptions

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'pyreon-on-demand-'))
  // Two copies of the framework in one process are an error, but these pages are apart.
  vi.stubEnv('PYREON_SINGLE_INSTANCE', 'silent')
  await build({ ...options, entryPoints: ['entry.tsx', 'island.tsx'], splitting: true, outdir: dir, outExtension: { '.js': '.mjs' } })
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}')
})

afterAll(() => {
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

const html = async (): Promise<string> => {
  const out = transformJSX_JS(COUNTER.replace(/^ *import.*/gm, '').replace('export function', 'function'), 'app.tsx', { ssr: true, templatizeComponentChildren: true }).code

  return renderToString(evalApp(out, {})() as never)
}

interface Page {
  start: (el: Element) => () => void
  island: () => Promise<{ take: (el: Element) => () => void }>
}

/** The import of Node: that of the test runner looks for the file in the project. */
const load = runInThisContext('(file) => import(file)', {
  importModuleDynamically: constants.USE_MAIN_CONTEXT_DEFAULT_LOADER,
}) as (file: string) => Promise<Page>

const open = (): Promise<Page> => load(pathToFileURL(join(dir, 'entry.mjs')).href)

const shown = (el: Element): string => el.innerHTML.replace(/<!--.*?-->/g, '')

/** The files that the page of `entry` has code of, and its code. */
const built = async (entry: string): Promise<{ has: (file: string) => boolean; text: string }> => {
  const { metafile, outputFiles } = await build({ ...options, entryPoints: [entry], metafile: true, write: false })
  const used = Object.values(metafile.outputs).flatMap(({ inputs }) => Object.keys(inputs).filter((file) => (inputs[file]?.bytesInOutput ?? 0) > 0))

  return { has: (file) => used.some((path) => path.endsWith(`src/${file}`)), text: outputFiles[0]?.text ?? '' }
}

it('an app that only mounts does not carry it', async () => {
  const files = ['hydrate.ts', 'hydration-plan.ts', 'parked-text.ts', 'regions.ts', 'template-adopt.ts']
  // Names of properties stay in a minified file: the code of a template that waits for its server node.
  const names = ['__adoptAt', '__deferred']
  const carried = async (entry: string): Promise<string[]> => {
    const { has, text } = await built(entry)

    return [...files.filter(has), ...names.filter((name) => text.includes(name))]
  }
  expect(await carried('island.tsx')).toEqual([...files, ...names])
  expect(await carried('mounted.tsx')).toEqual([])
})

/**
 * The code of a page as Rolldown builds it, all its files together, with the
 * names of its functions. It is the bundler that is asked because only a
 * minifier that drops a write to a variable nothing reads can leave this code
 * out. esbuild and Bun keep it.
 */
const rolled = async (entry: string): Promise<string> => {
  const pages = ['app.tsx', 'by-hand.tsx', 'island.tsx', 'late.tsx']
  const bundle = await rolldown({
    input: entry,
    transform: { define: options.define, jsx: { runtime: 'automatic', importSource: '@pyreon/core' } },
    plugins: [
      {
        name: 'compiled',
        resolveId: (id) => {
          const page = pages.find((file) => id === file || id === `./${file}`)
          if (page !== undefined) return `\0${page}`
          if (!id.startsWith('@pyreon/')) return null
          const [, name, sub = 'index'] = id.split('/') as [string, string, string?]

          return `${packages}/${name}/src/${sub}.ts`
        },
        load: (id) =>
          id.startsWith('\0') && pages.includes(id.slice(1))
            ? { code: transformJSX_JS(source[id.slice(1)] as string, id.slice(1), { templatizeComponentChildren: true }).code, moduleType: 'tsx' }
            : null,
      },
    ],
  })
  const { output } = await bundle.generate({ format: 'es', minify: { compress: true, mangle: false, codegen: { removeWhitespace: false } } })
  await bundle.close()

  return output.map((file) => (file.type === 'chunk' ? file.code : '')).join('\n')
}

it('an app that hydrates and has no compiled template does not carry what only a template asks for', async () => {
  const names = ['adoptTpl', 'tplAdoptVerify', 'templateSignature', 'matchDomAgainstTemplate']
  const carried = async (entry: string): Promise<string[]> => {
    const code = await rolled(entry)
    expect(code).toContain('hydrateRoot')

    return names.filter((name) => code.includes(name))
  }
  expect(await carried('island.tsx')).toEqual(names)
  expect(await carried('by-hand.tsx')).toEqual([])
  // Without them the page would be right and its elements new, and nothing would say so.
  expect(await carried('late.tsx')).toEqual(names)
})

it('only an app with a template that needs its namespace carries the code for one', async () => {
  const files = ['template-ns.ts', 'template-foreign.ts']
  const carried = async (entry: string): Promise<string[]> => files.filter((await built(entry)).has)
  expect(await carried('drawing.tsx')).toEqual(files)
  expect(await carried('icon.tsx')).toEqual([])
  expect(await carried('mounted.tsx')).toEqual([])
})

it('`hydrateRoot` from a file that is loaded later adopts what the server sent', async () => {
  const { start, island } = await open()
  const [own, sent] = [document.createElement('div'), document.createElement('div')]
  document.body.append(own, sent)
  const stop = start(own)
  sent.innerHTML = await html()
  const nodes = [...sent.querySelectorAll('*')]
  expect(shown(sent)).toBe(shown(own))

  const { take } = await island()
  const end = take(sent)
  expect([...sent.querySelectorAll('*')].map((el) => nodes.indexOf(el))).toEqual(nodes.map((_, at) => at))

  // The page that was mounted before goes on, and both do the same from here.
  for (const el of [own, sent]) {
    el.querySelector('button')?.click()
    el.querySelector('button')?.click()
  }
  expect(shown(sent)).toBe(shown(own))
  expect(sent.querySelectorAll('li').length).toBe(4)
  // The other half of the condition, and the list without keys. All else is what the server sent.
  expect(nodes.filter((el) => !el.isConnected).map((el) => el.localName)).toEqual(['em', 'span', 'span'])

  // What is mounted after it is made new, and does not look for a server node.
  const third = document.body.appendChild(document.createElement('div'))
  const stopThird = start(third)
  expect(third.querySelectorAll('li').length).toBe(2)
  for (const run of [stop, end, stopThird]) run()
  expect([own, sent, third].map((el) => el.textContent)).toEqual(['', '', ''])
})
