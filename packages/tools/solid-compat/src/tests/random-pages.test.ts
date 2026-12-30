/**
 * Random pages in `solid-js` 1.9 and in this layer, from the same source: see `fixtures/random-page.ts`. After each step both show
 * the same, in the elements that were there before and in new ones, and the same components, effects and rows have come, run and
 * gone. The second time the layer starts from the page of a server and has to keep all of its elements.
 *
 * Not compared is the order inside of a step: `as-in-solid.test.ts` does that, and says where it differs.
 *
 * A failure prints the page. `PYREON_FUZZ_SEEDS=<n>` runs so many, and `PYREON_FUZZ_FIRST=<n>` begins with that one.
 */
import { compileSolid } from 'virtual:compile-solid'
import { transformSync } from '@babel/core'
import { renderToString } from '@pyreon/runtime-server'
import solidPreset from 'babel-preset-solid'
import { transformSync as transformJsx } from 'esbuild'
import * as Solid from 'solid-js/dist/solid.js'
import * as SolidStore from 'solid-js/store/dist/store.js'
import * as SolidWeb from 'solid-js/web/dist/web.js'
import * as Layer from '../index'
import * as devRuntime from '../jsx-dev-runtime'
import * as runtime from '../jsx-runtime'
import { printer } from './fixtures/printer'
import { randomPage } from './fixtures/random-page'

const env = process.env as Record<string, string | undefined>
const FIRST = Number(env.PYREON_FUZZ_FIRST) || 0
const SEEDS = Math.max(1, Number(env.PYREON_FUZZ_SEEDS) || 300)

interface Page {
  App: Layer.Component
  steps: (() => void)[]
  log: string[]
}

/** A compiled module as a function: each call is a new page. */
function moduleOf(code: string, modules: Record<string, object>): () => Page {
  const imports: string[] = []
  // They count from the first line on, wherever they stand.
  const body = code.replaceAll(/^import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["'];?$/gm, (_, names: string, from: string) => {
    imports.push(`const {${names.replaceAll(' as ', ': ')}} = modules['${from}'];`)

    return ''
  })

  return () => new Function('modules', `${imports.join('\n')}\n${body}\nreturn { App, steps, log }`)(modules) as Page
}

const forSolid = (source: string): (() => Page) =>
  moduleOf(String(transformSync(source, { babelrc: false, configFile: false, presets: [[solidPreset, { generate: 'dom' }]] })?.code), {
    'solid-js': Solid,
    'solid-js/store': SolidStore,
    'solid-js/web': SolidWeb,
  })

function forLayer(source: string): () => Page {
  const { code } = transformJsx(compileSolid(source, '/random.jsx', true).code, {
    loader: 'jsx',
    jsx: 'automatic',
    jsxDev: true,
    jsxImportSource: '@pyreon/solid-compat',
    sourcefile: '/random.jsx',
  })

  return moduleOf(code, {
    'solid-js': Layer,
    'solid-js/store': Layer,
    '@pyreon/solid-compat/jsx-runtime': runtime,
    '@pyreon/solid-compat/jsx-dev-runtime': devRuntime,
  })
}

interface Shown {
  dom: string
  log: string[]
}

let root: HTMLElement
let said: string[]

beforeEach(() => {
  root = document.body.appendChild(document.createElement('div'))
  said = []
  for (const kind of ['error', 'warn'] as const) vi.spyOn(console, kind).mockImplementation((...args) => void said.push(args.join(' ')))
})

afterEach(() => {
  root.remove()
  vi.restoreAllMocks()
})

function run({ log, steps }: Page, show: () => () => void): Shown[] {
  const print = printer()
  const note = (): Shown => ({ dom: print(root), log: log.splice(0).toSorted() })
  const end = show()
  const shown = [note()]
  for (const step of steps) {
    step()
    shown.push(note())
  }
  end()
  shown.push(note())

  return shown
}

const isComing = (line: string): boolean => /^(?:\w+|row \d+)$/.test(line)

/**
 * Solid makes a component for content that the same step takes away again, and the layer makes only what stays. So what such a
 * component says is no difference. When the layer makes one more, it is.
 */
function withoutPassing(solid: string[], layer: string[]): string[] {
  const others = [...layer]
  const alone = solid.filter((line) => {
    const at = others.indexOf(line)
    if (at >= 0) others.splice(at, 1)

    return at < 0
  })
  for (const name of new Set(alone.map((line) => line.split(' ')[0] as string))) {
    const own = alone.filter((line) => line.split(' ')[0] === name)
    const gone = own.filter((line) => line.startsWith(`${name} gone`))
    if (gone.length === 0 || gone.length !== own.filter(isComing).length) continue
    solid = solid.filter((line) => !own.includes(line) || own.splice(own.indexOf(line), 1).length === 0)
  }

  return solid
}

function expectSame(layer: Shown[], solid: Shown[], source: string): void {
  expect(layer, source).toEqual(solid.map(({ dom, log }, at) => ({ dom, log: withoutPassing(log, layer[at]?.log ?? []) })))
}

it.each(Array.from({ length: SEEDS }, (_, at) => FIRST + at))('page %i is what it is in Solid', async (seed) => {
  const source = randomPage(seed)
  const theirs = forSolid(source)()
  const solid = run(theirs, () => SolidWeb.render(() => SolidWeb.createComponent(theirs.App as never, {}), root))
  const make = forLayer(source)

  const ours = make()
  const app = ({ App }: Page) => runtime.jsx(App, {})
  expectSame(run(ours, () => Layer.render(() => app(ours), root)), solid, source)

  root.innerHTML = await renderToString(app(make()))
  const sent = [...root.querySelectorAll('*')]
  const taken = make()
  const made: string[] = []
  const start = (): (() => void) => {
    const end = Layer.hydrate(() => app(taken), root)
    made.push(...[...root.querySelectorAll('*')].filter((it) => !sent.includes(it)).map((it) => it.outerHTML))

    return end
  }
  const shown = run(taken, start)
  expect({ said, made }, source).toEqual({ said: [], made: [] })
  expectSame(shown, solid, source)
})
