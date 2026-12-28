/**
 * Hydrated `<For>` rows of more than one element: the first element takes the server node
 * that waits for the row, and the rest of the row is hydrated all the same.
 */
import * as core from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { hydrateRoot } from '../index'
import { backends, type Compile, evalApp } from './_compiled-app'

const TERM = '<b>{id}</b>'
const TEXT = '<i>{() => text()}</i>'

const ROWS: [what: string, row: string][] = [
  ['a fragment', `<>${TERM}${TEXT}</>`],
  ['a fragment whose first element follows a signal', `<><b title={text()}>{id}</b>${TEXT}</>`],
  ['a fragment that ends with a component', `<>${TERM}<Text /></>`],
  ['an array', `[${TERM}, ${TEXT}]`],
  ['a component with an element in a prop', `<Row term={${TERM}} />`],
  ['a fragment with an element in a const', `{ const term = ${TERM}; return <>{term}${TEXT}</> }`],
  ['a fragment or one element', `id === 1 ? <>${TERM}${TEXT}</> : <section>${TERM}${TEXT}</section>`],
]

const source = (row: string): string => `
const Text = () => ${TEXT}
const Row = (props) => <>{props.term}${TEXT}</>
const App = () => <main><For each={() => ids()} by={(id) => id}>{(id) => ${row.startsWith('{') ? row : `(${row})`}}</For></main>`

describe.each(backends)('%s: hydrated rows of more than one element', (_name, compile: Compile) => {
  async function start(row: string) {
    const scope = { ids: signal([1, 2, 3]), text: signal('a') }
    const App = (target: 'templates' | 'client') =>
      core.h(evalApp(compile(source(row), target), scope) as core.ComponentFn, null)
    const page = document.createElement('div')
    page.innerHTML = await renderToString(App('templates'))
    const shown = () => [...page.querySelectorAll('b, i')].map((node) => node.textContent)
    const nodes = [...page.querySelectorAll('b, i')]
    const stop = hydrateRoot(page, App('client'))
    expect([...page.querySelectorAll('b, i')].map((node) => nodes.indexOf(node))).toEqual([0, 1, 2, 3, 4, 5])

    return { ...scope, page, nodes, shown, stop }
  }

  it.each(ROWS)('%s: follows its text', async (_what, row) => {
    const { text, shown, stop } = await start(row)
    text.set('b')
    expect(shown()).toEqual(['1', 'b', '2', 'b', '3', 'b'])
    stop()
  })

  it.each(ROWS)('%s: rows move, go and come', async (_what, row) => {
    const { ids, nodes, page, shown, stop } = await start(row)
    ids.set([3, 1, 4])
    expect(shown()).toEqual(['3', 'a', '1', 'a', '4', 'a'])
    const after = [...page.querySelectorAll('b, i')]
    expect(after.slice(0, 4)).toEqual([nodes[4], nodes[5], nodes[0], nodes[1]])
    stop()
  })

  it.each(ROWS)('%s: the page can go', async (_what, row) => {
    const { page, stop, text } = await start(row)
    stop()
    expect(page.querySelector('*')).toBeNull()
    expect(text.debug().subscriberCount).toBe(0)
  })
})
