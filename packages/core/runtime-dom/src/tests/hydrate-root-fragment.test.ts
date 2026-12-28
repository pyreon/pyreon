/**
 * A component or a `<For>` row that returns a fragment: every element in it takes its own
 * node of the server's page, also when a component in front of it has the same tag.
 */
import * as core from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { renderToString } from '@pyreon/runtime-server'
import { hydrateRoot } from '../index'
import { backends, type Compile, evalApp } from './_compiled-app'

const LABEL = '<b>{() => name()}<u /></b>'

/** Each page shows `<b>` elements that follow `name`, some of them in a component. */
const PAGES: [what: string, jsx: string, count: number][] = [
  ['a row: an element', `<For each={[1, 2]} by={(n) => n}>{() => <>${LABEL}</>}</For>`, 2],
  ['a row: an element and a component', `<For each={[1, 2]} by={(n) => n}>{() => <>${LABEL}<Tag /></>}</For>`, 4],
  ['a row: a component and an element', `<For each={[1, 2]} by={(n) => n}>{() => <><Tag />${LABEL}</>}</For>`, 4],
  ['a row: two elements', `<For each={[1]} by={(n) => n}>{() => <>${LABEL}${LABEL}</>}</For>`, 2],
  ['a row: an element in a condition', `<For each={[1]} by={(n) => n}>{(n) => <><Tag />{n && ${LABEL}}</>}</For>`, 2],
  ['a row: an element behind a list', `<For each={[1]} by={(n) => n}>{() => <>{[1, 2].map(() => <Tag />)}${LABEL}</>}</For>`, 3],
  ['a row: a fragment in the fragment', `<For each={[1]} by={(n) => n}>{() => <><Tag /><>${LABEL}</></>}</For>`, 2],
  ['a row: behind a comment and a blank line', `<For each={[1]} by={(n) => n}>{() => <>\n{/* first */}\n${LABEL}<Tag /></>}</For>`, 2],
  ['a component: an element and a component', '<ElementFirst />', 2],
  ['a component: a component and an element', '<ElementBehind />', 2],
  ['a component: an element in a condition', '<InCondition on={true} />', 2],
]

const source = (jsx: string): string => `
const Tag = () => ${LABEL}
const ElementFirst = () => <>${LABEL}<Tag /></>
const ElementBehind = () => <><Tag />${LABEL}</>
const InCondition = (props) => <><Tag />{props.on ? ${LABEL} : null}</>
const App = () => <main>${jsx}</main>`

describe.each(backends)('%s: a fragment as the root', (_name, compile: Compile) => {
  it.each(PAGES)('%s', async (_what, jsx, count) => {
    const name = signal('a')
    const page = document.createElement('div')
    page.innerHTML = await renderToString(core.h(evalApp(compile(source(jsx), 'templates'), { name }) as core.ComponentFn, null))
    const nodes = [...page.querySelectorAll('b')]
    expect(nodes).toHaveLength(count)

    const stop = hydrateRoot(page, core.h(evalApp(compile(source(jsx), 'client'), { name }) as core.ComponentFn, null))
    name.set('new')

    const after = [...page.querySelectorAll('b')]
    expect(after.map((node) => nodes.indexOf(node))).toEqual(nodes.map((_, i) => i))
    expect(after.map((node) => node.textContent)).toEqual(nodes.map(() => 'new'))

    stop()
    expect(page.querySelector('*')).toBeNull()
  })
})
