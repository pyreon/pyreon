/**
 * Property: whatever stands in front of an async component, the browser gives
 * its range to it (#5483).
 *
 * The server writes into the start marker how many components it entered at
 * that place before the async one. Random pages mix components that render
 * nothing, async ones (on both sides, or on the server only), wrappers, text
 * and whitespace. The string renderer, the stream and compiled templates have
 * to write the same HTML, and after hydration every node is the server's own,
 * follows its signal and answers its click.
 */
import {
  type ComponentFn,
  ErrorBoundary,
  For,
  h,
  lazy,
  Show,
  type Props,
  Suspense,
} from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import * as ssr from '@pyreon/runtime-server'
import { hydrateRoot, onHydrationMismatch } from '../index'
import { mulberry32, pick } from './_hydration-fuzz-grammar'
import { streamedPage } from './_streamed-page'
import { compilePlainModule, lowerResidualJsx } from './plain-harness'

const PROGRAMS = 120
const later = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const name = signal('a')
const closed = signal(false)
const clicks = new Map<string, number>()

const click = (e: MouseEvent) => {
  const { id } = e.currentTarget as Element
  clicks.set(id, (clicks.get(id) ?? 0) + 1)
}

const NOTHING = [
  '() => null',
  '() => false',
  "() => ''",
  '() => []',
  '() => <></>',
  '(p) => p.children',
]

const TEXT = ["{' '}", 'text', '{null}', '{() => null}', '{() => name()}', '{false}']

const WRAPPERS: [open: string, close: string][] = [
  ['<>', '</>'],
  ['<Kids>', '</Kids>'],
  ['<Show when={true}>', '</Show>'],
  ['<Show when={() => closed()} fallback={<>', '</>}><i /></Show>'],
  ['<Suspense fallback="wait">', '</Suspense>'],
  ['<ErrorBoundary fallback={() => <i />}>', '</ErrorBoundary>'],
  ['{() => <>', '</>}'],
  ['<For each={[1]} by={(n) => n}>{() => <>', '</>}</For>'],
]

/** A component: sync, async on both sides, async on the server only, lazy. */
const KINDS = ['', 'both', 'server', 'load']

function program(seed: number): string {
  const random = mulberry32(seed)
  const components: string[] = []
  let ids = 0

  const component = (body: string, kind: string): string => {
    const component = `C${seed}_${components.length}`
    components.push(`const ${component} = ${kind}(${body})`)

    return `<${component} />`
  }
  const element = (inside = ''): string =>
    `<b id="p${seed}_${ids++}" onClick={click}>{() => name()}<u />${inside}</b>`
  const list = (depth: number): string =>
    Array.from({ length: 1 + Math.floor(random() * 3) }, () => node(depth)).join('')

  const node = (depth: number): string => {
    const roll = random()
    if (roll < 0.2) return component(pick(random, NOTHING), '')
    if (roll < 0.3) return pick(random, TEXT)
    if (roll < 0.45 || depth === 0) {
      return element(depth > 0 && random() < 0.3 ? list(depth - 1) : '')
    }
    if (roll < 0.75) return component(`() => <>${list(depth - 1)}</>`, pick(random, KINDS))
    const [open, close] = pick(random, WRAPPERS)

    return open + list(depth - 1) + close
  }
  const page = random() < 0.5 ? `<div>${list(3)}</div>` : `<>${list(3)}</>`

  return `${components.join('\n')}\nconst App${seed} = () => ${page}`
}

const seeds = Array.from({ length: PROGRAMS }, (_, seed) => seed)
const source = `const Kids = (p) => p.children\n${seeds.map(program).join('\n')}`

const names = seeds.map((seed) => `App${seed}`)

function bindings(server: boolean): Record<string, unknown> {
  const both = (C: ComponentFn) => async (props: Props) => {
    await later()

    return C(props)
  }

  return {
    ...ssr,
    ErrorBoundary,
    For,
    Show,
    Suspense,
    click,
    closed,
    name,
    both,
    server: server ? both : (C: ComponentFn) => C,
    load: (C: ComponentFn) => lazy(async () => ({ default: C })),
  }
}

type Pages = Record<string, ComponentFn>

const compile = (server: boolean): Pages =>
  compilePlainModule<Pages>(source, names, bindings(server), { ssr: server, ssrTemplate: server })
    .exports

/** The same pages without Pyreon's compiler: every element is a vnode. */
function uncompiled(): Pages {
  const { js, extra } = lowerResidualJsx(source)
  const scope = { ...bindings(true), ...extra }

  return new Function(...Object.keys(scope), `${js}\nreturn { ${names.join(', ')} }`)(
    ...Object.values(scope),
  )
}

describe('random components in front of async ones', () => {
  const server = compile(true)
  const vnodes = uncompiled()
  const browser = compile(false)

  it.each(seeds)('page %i', async (seed) => {
    name.set('a')
    const page = document.createElement('div')
    document.body.append(page)
    page.innerHTML = await ssr.renderToString(h(server[`App${seed}`]!, null))
    const html = page.innerHTML
    expect(await streamedPage(h(server[`App${seed}`]!, null))).toBe(html)
    expect(await ssr.renderToString(h(vnodes[`App${seed}`]!, null))).toBe(
      await ssr.renderToString(h(server[`App${seed}`]!, null)),
    )

    const nodes = [...page.querySelectorAll('b')]
    const reports: unknown[] = []
    const stopReports = onHydrationMismatch((mismatch) => void reports.push(mismatch))
    const stop = hydrateRoot(page, h(browser[`App${seed}`]!, null))
    for (let i = 0; i < 12; i++) await later()
    stopReports()
    name.set('b')

    expect(reports).toEqual([])
    expect(page.querySelectorAll('b')).toHaveLength(nodes.length)
    for (const node of nodes) {
      expect(page.contains(node)).toBe(true)
      expect(node.firstChild?.textContent).toBe('b')
      clicks.clear()
      node.dispatchEvent(new Event('click', { bubbles: true }))
      expect(clicks.get(node.id)).toBe(1)
    }
    stop()
    expect(page.querySelector('*')).toBeNull()
    page.remove()
  })
})
