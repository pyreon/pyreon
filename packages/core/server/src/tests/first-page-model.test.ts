// @vitest-environment happy-dom
/**
 * First pages in random apps, with random answers, times and steps of the visitor, against what the answers alone say:
 * the page that the first address leads to is there in the end, no refused page has run, `afterEach` has heard of the page that
 * shows, and what comes next works.
 */
import { h, onMount } from '@pyreon/core'
import { createRouter, notFound, preloadRoute, redirect, RouterProvider, RouterView, type RouteRecord, useRouter } from '@pyreon/router'
import { renderToString } from '@pyreon/runtime-server'
import { startClient } from '../client'

const NAMES = ['a', 'b', 'c', 'd', 'e']
type Answer = 'yes' | 'no' | 'throws' | 'not found' | `returns ${string}` | `throws ${string}`

const ran = new Set<string>()
/** The pages that `afterEach` has heard of. */
let told: string[] = []

const pageOf = (name: string) => () => {
  onMount(() => void ran.add(name))

  return h('p', { id: name }, `PAGE ${name}`)
}

const Page = () => h('main', null, h(RouterView, null))

const App = () => {
  useRouter().afterEach((to) => void told.push(to.path.slice(1)))

  return Page()
}

const later = (ms: number) => vi.advanceTimersByTimeAsync(ms)

/** Where a visitor who opens `name` ends: a page, or the answer that stops the way. */
function endOf(answers: Record<string, Answer>, name: string, hops = 0): string {
  const answer = answers[name]!
  if (answer === 'yes') return name
  const [, to] = answer.split(' ')
  if (to === undefined || to === 'found') return answer

  return hops > 9 ? 'no' : endOf(answers, to, hops + 1)
}

function visit(url: string): void {
  window.history.pushState(null, '', url)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

beforeEach(() => {
  vi.useFakeTimers()
  for (const kind of ['warn', 'error'] as const) vi.spyOn(console, kind).mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

/** A generator of random numbers that starts the same each time. */
let state = 7919
const next = (): number => (state = (state * 48_271) % 2_147_483_647) / 2_147_483_647
const pick = <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!

/** One app: what each page answers, after how long, and how often it was asked. */
function randomApp() {
  const answers: Record<string, Answer> = {}
  for (const name of NAMES) answers[name] = pick<Answer>(['yes', 'yes', 'no', 'no', 'throws', 'not found', `returns ${pick(NAMES)}`, `throws ${pick(NAMES)}`])
  answers.e = 'yes'
  const asked: Record<string, number> = {}
  const give = (name: string): boolean | string => {
    const answer = answers[name]!
    if (answer === 'throws') throw new Error(`${name} is down`)
    if (answer === 'not found') notFound()
    if (answer.startsWith('throws ')) redirect(`/${answer.slice(7)}`)

    return answer === 'yes' || (answer !== 'no' && `/${answer.slice(8)}`)
  }
  const routes = NAMES.map((name): RouteRecord => {
    const ms = pick([0, 0, 1, 4, 9])
    const beforeEnter = async (): Promise<boolean | string> => {
      asked[name] = (asked[name] ?? 0) + 1
      if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms))

      return give(name)
    }

    return { path: `/${name}`, component: pageOf(name), beforeEnter, ...(next() < 0.3 && { loader: async () => (await new Promise((resolve) => setTimeout(resolve, 2)), 1) }) }
  })

  return { answers, asked, routes }
}

/** What is wrong with the page that shows, once nothing moves any more. */
function complaints({ answers, asked }: ReturnType<typeof randomApp>, container: HTMLElement, drawn: Element | null, steps: number): string[] {
  const at = window.location.pathname.slice(1)
  const text = container.textContent ?? ''
  const first = endOf(answers, 'a')
  const isKept = drawn === container.querySelector('#a')
  const rules: [boolean, string][] = [
    [[...ran].some((name) => answers[name] !== 'yes'), `a refused page ran: ${[...ran].join()}`],
    [text === '', 'nothing on the screen'],
    [NAMES.includes(first) && ran.size === 0, `page ${first} is not there`],
    [ran.size > 0 && !text.includes(`PAGE ${at}`), `${text} at /${at}`],
    // The not-found page is a page at its address.
    [ran.size === 0 && at !== 'a' && answers[at] !== 'not found', `the address is /${at}`],
    [drawn !== null && first === 'no' && steps === 0 && !isKept, 'the page of the server is gone'],
    [drawn !== null && [...ran].join() === 'a' && at === 'a' && !isKept, 'built again, not taken over'],
    [Object.values(asked).some((times) => times > 25), 'asked for ever'],
    [text.includes(`PAGE ${at}`) && ran.size > 0 && told.at(-1) !== at, `/${at} shows, and afterEach heard of ${told.join() || 'nothing'}`],
    [told.some((name) => answers[name] !== 'yes' && answers[name] !== 'not found'), `afterEach heard of a refused page: ${told.join()}`],
    [steps === 0 && told.length > 1, `afterEach ran more than once: ${told.join()}`],
  ]

  return rules.flatMap(([isBroken, what]) => (isBroken ? [what] : []))
}

it('random first pages end where their answers lead', async () => {
  const server = createRouter({ mode: 'history', routes: NAMES.map((name) => ({ path: `/${name}`, component: pageOf(name) })), url: '/a' })
  await preloadRoute(server, '/a')
  const html = await renderToString(h(RouterProvider, { router: server }, h(Page, null)) as never)
  // It would follow the visitor, too.
  server.destroy()
  const wrong: string[] = []

  for (let run = 0; run < 400; run++) {
    const app = randomApp()
    ran.clear()
    told = []
    window.history.replaceState(null, '', '/a')
    const container = document.body.appendChild(document.createElement('div'))
    container.innerHTML = next() < 0.75 ? html : ''
    const drawn = container.querySelector('#a')
    const stop = startClient({ App, routes: app.routes, container })
    const steps: string[] = []
    for (let left = pick([0, 1, 1, 2, 3]); left > 0; left--) {
      const [ms, to] = [pick([0, 1, 3, 6, 12]), pick(NAMES.slice(1))]
      await later(ms)
      steps.push(`${ms} ms: ${to}`)
      visit(`/${to}`)
    }
    await later(400)
    // The client loads the code for a `notFound()` when it needs it, and no clock of a test waits for that.
    await vi.dynamicImportSettled()
    await later(40)
    const found = complaints(app, container, drawn, steps.length)
    visit('/e?next=1')
    await later(40)
    if (told.at(-1) !== 'e') found.push('afterEach did not hear of /e')
    if (!container.textContent?.includes('PAGE e')) found.push(`then /e shows ${container.textContent}`)
    if (found.length > 0) wrong.push(`run ${run}${drawn ? ', drawn' : ''} ${JSON.stringify(app.answers)} [${steps.join(', ')}] asked ${JSON.stringify(app.asked)}: ${found.join('; ')}`)
    stop()
    container.remove()
  }
  expect(wrong).toEqual([])
})
