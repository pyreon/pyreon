/**
 * Every prop of the components follows a value that changes after mount: the page then looks like a page mounted with the
 * new value, written as JSX (through the real compiler) and with `h()` (`@pyreon/test-utils/follows`).
 */
import { h } from '@pyreon/core'
import { queryAll } from '@pyreon/test-utils'
import { follows, followsActs, type Samples, summary } from '@pyreon/test-utils/follows'
import { expect, it, vi } from 'vitest'
import { APICard, type APICardProps } from '../components/APICard'
import { Breadcrumbs, type BreadcrumbsProps } from '../components/Breadcrumbs'
import { Callout, type CalloutProps } from '../components/Callout'
import { CodeBlock, type CodeBlockProps } from '../components/CodeBlock'
import { CodeGroup, type CodeGroupProps } from '../components/CodeGroup'
import { CompatMatrix, type CompatMatrixProps } from '../components/CompatMatrix'
import { Details, type DetailsProps } from '../components/Details'
import { Example, type ExampleProps } from '../components/Example'
import { registerExamples } from '../components/example-registry'
import { Math as Formula, type MathProps } from '../components/Math'
import { Mermaid, type MermaidProps } from '../components/Mermaid'
import { PackageBadge, type PackageBadgeProps } from '../components/PackageBadge'
import { Playground, type PlaygroundProps } from '../components/Playground'
import { PrevNext, type PrevNextProps } from '../components/PrevNext'
import { PropTable, type PropTableProps } from '../components/PropTable'
import { getOrCreateSharedSignal } from '../components/shared-signal-registry'
import { Sidebar, type SidebarProps } from '../components/Sidebar'
import { Tabs, type TabsProps } from '../components/Tabs'
import { Toc, type TocProps } from '../components/Toc'

const sweep = async <P>(component: unknown, samples: Samples<P>, props: Record<string, unknown> = {}): Promise<string[]> =>
  summary(await follows<P>(component, samples, { props }))

const names = ['one', 'two'] as const

const entries = [
  { title: 'First steps', url: '/docs/start', group: 'Guide' },
  { title: 'Next', url: '/docs/next', group: 'Guide' },
  { title: 'Last', url: '/docs/last', group: 'More' },
]

const more = [{ title: 'Before', url: '/docs/before', group: 'Guide' }, ...entries]
const pathPages = [() => '/docs/start', () => '/docs/next'] as const
/** The value that it starts with. */
const start = { once: [0, 1] } as const

it('<APICard> and <Callout>', async () => {
  const card: Samples<APICardProps> = {
    name: { values: names, optional: false },
    signature: names,
    summary: names,
    stability: ['stable', 'experimental'],
    since: names,
    id: names,
    children: names,
    class: names,
  }
  expect(await sweep(APICard, card, { name: 'one' })).toEqual([])
  const callout: Samples<CalloutProps> = { type: { values: ['tip', 'danger'], optional: false }, title: names, children: names }
  expect(await sweep(Callout, callout, { type: 'tip' })).toEqual([])
})

it('<Breadcrumbs>, <PrevNext> and <Sidebar>', async () => {
  const crumbs: Samples<BreadcrumbsProps> = {
    currentPath: { values: pathPages, optional: false },
    homeLabel: names,
    homeUrl: names,
    entries: [entries, []],
  }
  expect(await sweep(Breadcrumbs, crumbs, { currentPath: pathPages[0] })).toEqual([])
  const near: Samples<PrevNextProps> = {
    entries: { values: [entries, more], optional: false },
    currentPath: { values: pathPages, optional: false },
    labels: [{ next: 'one' }, { next: 'two' }],
  }
  expect(await sweep(PrevNext, near, { entries, currentPath: pathPages[0] })).toEqual([])
  const bar: Samples<SidebarProps> = {
    entries: [entries, more],
    config: [{ groups: [{ label: 'one', items: [] }] }, { groups: [{ label: 'two', items: [] }] }],
    currentPath: { values: pathPages, with: { entries }, optional: false },
    title: names,
  }
  expect(await sweep(Sidebar, bar, { currentPath: pathPages[0] })).toEqual([])
})

it('<CodeBlock> and <CodeGroup>', async () => {
  const html = { __html: '<pre><code>one</code></pre>' }
  const block: Samples<CodeBlockProps> = {
    lang: names,
    filename: names,
    showLineNumbers: { values: [true, false], with: { lineCount: 3 } },
    highlightLines: [[1], [2]],
    lineCount: { values: [2, 3], with: { showLineNumbers: true } },
    source: 'copied by the button',
    copyable: { values: [true, false], with: { source: 'one' } },
    dangerouslySetInnerHTML: { values: [html, { __html: '<pre><code>two</code></pre>' }], optional: false },
  }
  expect(await sweep(CodeBlock, block, { dangerouslySetInnerHTML: html })).toEqual([])
  const group: Samples<CodeGroupProps> = {
    labels: { values: [names, ['three', 'four']], optional: false },
    initial: start,
    children: names,
  }
  expect(await sweep(CodeGroup, group, { labels: names })).toEqual([])
})

it('<CompatMatrix> and <PropTable>', async () => {
  const cells = { one: { web: true } }
  const matrix: Samples<CompatMatrixProps> = {
    features: { values: [['one'], names], optional: false },
    platforms: { values: [['web'], ['web', 'ios']], optional: false },
    cells: { values: [cells, { one: { web: false } }], optional: false },
    caption: names,
    class: names,
  }
  expect(await sweep(CompatMatrix, matrix, { features: ['one'], platforms: ['web'], cells })).toEqual([])
  const rows = [{ name: 'one', type: 'string' }]
  const table: Samples<PropTableProps> = {
    rows: { values: [rows, [{ name: 'two', type: 'number' }]], optional: false },
    class: names,
    labels: [{ name: 'one' }, { name: 'two' }],
  }
  expect(await sweep(PropTable, table, { rows })).toEqual([])
})

it('<Details>, <Example>, <Tabs> and <Toc>', async () => {
  const details: Samples<DetailsProps> = { summary: names, open: [true, false], class: names, children: names }
  expect(await sweep(Details, details)).toEqual([])
  // Without one, an example loads at once.
  vi.stubGlobal('IntersectionObserver', undefined)
  registerExamples({ './shown.tsx': async () => ({ default: (props: { shared: () => string }) => h('b', null, props.shared) }) })
  for (const name of names) getOrCreateSharedSignal(name, name)
  const example: Samples<ExampleProps> = {
    file: { values: names, optional: false },
    share: { once: names, with: { file: './shown' } },
    shareInitial: 'the value that this signal starts with',
    class: names,
    title: names,
  }
  expect(await sweep(Example, example, { file: 'one' })).toEqual([])
  vi.unstubAllGlobals()
  const tabs: Samples<TabsProps> = {
    labels: { values: [names, ['three', 'four']], with: { children: names } },
    children: { values: [names, ['three', 'four']], with: { labels: names } },
    items: [[{ label: 'one', content: 'one' }], [{ label: 'two', content: 'two' }]],
    initial: { ...start, with: { labels: names, children: names } },
    class: names,
  }
  expect(await sweep(Tabs, tabs)).toEqual([])
  const headings = [
    { level: 2, text: 'one', slug: 'one' },
    { level: 3, text: 'two', slug: 'two' },
  ]
  const toc: Samples<TocProps> = {
    headings: { values: [headings, headings.slice(0, 1)], optional: false },
    class: names,
    minLevel: [2, 3],
    maxLevel: [2, 3],
    activeSlug: [() => 'one', () => 'two'],
    smoothScroll: 'asked for at a click',
    scrollOffset: 'asked for at a click',
  }
  expect(await sweep(Toc, toc, { headings })).toEqual([])
})

it('<Math> and <Mermaid>', async () => {
  const formula: Samples<MathProps> = { children: names, inline: [true, false], class: names }
  expect(await sweep(Formula, formula)).toEqual([])
  const drawing: Samples<MermaidProps> = { children: names, class: names, id: 'names the drawing' }
  expect(await sweep(Mermaid, drawing)).toEqual([])
})

it('<PackageBadge> and <Playground>', async () => {
  const badge: Samples<PackageBadgeProps> = {
    name: { values: names, optional: false },
    version: names,
    description: names,
    managers: [{ npm: 'one' }, { npm: 'two' }],
    hideInstall: [true, false],
  }
  expect(await sweep(PackageBadge, badge, { name: 'one' })).toEqual([])
  const playground: Samples<PlaygroundProps> = {
    title: names,
    html: { once: names },
    css: { once: names },
    js: { once: names },
    tabs: 'not used any more',
    height: [100, 200],
    class: names,
  }
  expect(await sweep(Playground, playground)).toEqual([])
})

it('a tab that is clicked and a text that is typed are shown', async () => {
  const click = (root: HTMLElement) => queryAll(root, '[role=tab]')[1]!.click()
  const type = (index: number) => (root: HTMLElement) => {
    const field = queryAll(root, 'textarea')[index]!
    field.value = 'new'
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const files = { html: 'one', css: 'two', js: 'three' }
  const tabs = { labels: [...names], children: [...names] }
  expect(
    await followsActs({
      Tabs: { page: () => h(Tabs, tabs), act: click, like: () => h(Tabs, { ...tabs, initial: 1 }) },
      CodeGroup: { page: () => h(CodeGroup, tabs), act: click, like: () => h(CodeGroup, { ...tabs, initial: 1 }) },
      'Playground, HTML': { page: () => h(Playground, files), act: type(0), like: () => h(Playground, { ...files, html: 'new' }) },
      'Playground, CSS': { page: () => h(Playground, files), act: type(1), like: () => h(Playground, { ...files, css: 'new' }) },
      'Playground, JS': { page: () => h(Playground, files), act: type(2), like: () => h(Playground, { ...files, js: 'new' }) },
    }),
  ).toEqual([])
})
