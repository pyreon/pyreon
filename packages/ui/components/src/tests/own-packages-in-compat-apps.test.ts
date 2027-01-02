/**
 * The components of the packages that our own compiler compiles (`scripts/own-jsx.mjs`), in an app that is written for React or
 * Preact. The body of such a component runs once. The layers run every body again with each render, if it is not marked with
 * `nativeCompat`: then each `{props.children}` is new content, and a typed text, the focus and the state in it are gone.
 *
 * Each exported component of these packages needs a row here, so a package that comes onto the list needs its rows too.
 */
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createCalendar, type ViewName } from '@pyreon/calendar'
import * as calendar from '@pyreon/calendar/components'
import * as code from '@pyreon/code'
import { createCommands, createPalette, type Palette } from '@pyreon/command'
import * as command from '@pyreon/command/components'
import type { VNodeChild } from '@pyreon/core'
import { isNativeCompat } from '@pyreon/core/compat'
import * as flow from '@pyreon/flow'
import type * as react from '@pyreon/react-compat'
import { signal } from '@pyreon/reactivity'
import { RichText } from '@pyreon/rich-text'
import { createRouter, RouterProvider } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'
import { query, queryAll } from '@pyreon/test-utils'
import { toast, Toaster } from '@pyreon/toast'
import * as upload from '@pyreon/upload/components'
import * as content from '@pyreon/zero-content'
import * as blog from '@pyreon/zero-content/blog'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { packagesWithOwnJsx } from '../../../../../scripts/own-jsx.mjs'

type Props = Record<string, unknown>
type Make = (type: unknown, props: Props) => VNodeChild
type Layer = Pick<typeof react, 'useEffect' | 'useState'> & { jsx: Make }
/** What the app shows in its render `n`. What is made in it is new with each render, as in the JSX of an app. */
type View = (n: number) => VNodeChild

/** The layer that is loaded last is the one that the framework asks. So each is loaded in front of its tests. */
const layers: [string, () => Promise<Layer>][] = [
  ['React', async () => {
    const { jsx } = await import('@pyreon/react-compat/jsx-runtime')

    return { ...(await import('@pyreon/react-compat')), jsx: jsx as Make }
  }],
  ['Preact', async () => {
    const { jsx } = await import('@pyreon/preact-compat/jsx-runtime')

    return { ...(await import('@pyreon/preact-compat/hooks')), jsx } as unknown as Layer
  }],
]

const path = (): string => '/docs/next'
const entries = ['start', 'next', 'last'].map((name) => ({ title: name, url: `/docs/${name}`, group: 'Guide' }))
const headings = [{ level: 2, text: 'one', slug: 'one' }]

const first: blog.BlogPost = {
  slug: 'post',
  url: '/blog/post',
  title: 'one',
  description: 'about',
  date: new Date('2026-11-16T12:00:00Z'),
  updated: undefined,
  tags: [{ name: 'tag', slug: 'tag', url: '/blog/tags/tag' }],
  cover: { src: '/one.png', alt: 'one' },
  authors: [{ name: 'Ada', url: '/ada' }],
  canonical: undefined,
  excerpt: 'about',
  wordCount: 100,
  readingMinutes: 1,
  entry: {} as blog.BlogPost['entry'],
}

const posts = [first]

const commands = createCommands()

commands.register([
  { id: 'copy', title: 'Copy' },
  { id: 'slow', title: 'Slow', children: () => new Promise(() => {}) },
  { id: 'broken', title: 'Broken', children: () => Promise.reject(new Error('offline')) },
])

const paletteOn = (page?: string, typed = ''): Palette => {
  const palette = createPalette({ commands, hotkey: false, debounceMs: 0 })
  palette.open(page)
  palette.setQuery(typed)

  return palette
}

const flowOf = () =>
  flow.createFlow({
    nodes: [
      { id: 'a', position: { x: 0, y: 0 }, data: { label: 'A' } },
      { id: 'b', position: { x: 200, y: 100 }, data: { label: 'B' } },
    ],
    edges: [{ id: 'ab', source: 'a', target: 'b' }],
  })

const DAY = '2026-11-18'

const calendarOn = (view: ViewName, ids = ['one'], title = (id: string) => id) =>
  createCalendar({
    events: () => ids.map((id) => ({ id, title: title(id), start: `${DAY}T09:00`, end: `${DAY}T12:00`, resourceId: 'a' })),
    monthCapacity: 2,
    resources: () => [{ id: 'a', title: 'A' }],
    date: DAY,
    view,
    now: () => Date.UTC(2026, 10, 18, 8),
  })

/** A view of each component. The first word is its name. `panel()` is a component of the app, with a field and a state. */
const views = (jsx: Make, panel: () => VNodeChild): [string, () => View][] => {
  const inFlow = (part: View) => (): View => {
    const instance = flowOf()

    return (n) => jsx(flow.Flow, { instance, children: part(n) })
  }
  const inPalette = (part: View, page?: string, typed?: string) => (): View => {
    const palette = paletteOn(page, typed)

    return (n) => jsx(command.CommandPalette, { palette, children: part(n) })
  }

  /** A view of a calendar on `view`. `own` are functions of the app, so they are new ones with each render. */
  const ofCalendar = (component: unknown, view: ViewName, own: () => Props, ids?: string[]) => (): View => {
    const instance = calendarOn(view, ids)

    return (n) => jsx(component, { calendar: instance, class: `t${n}`, ...own() })
  }

  return [
    ['Calendar', ofCalendar(calendar.Calendar, 'month', () => ({ renderEvent: () => panel(), views: ['month', 'week'] }))],
    ['Calendar on the timeline', ofCalendar(calendar.Calendar, 'timeline', () => ({ renderEvent: () => panel() }))],
    ['CalendarToolbar', ofCalendar(calendar.CalendarToolbar, 'month', () => ({ views: ['month', 'week'] }))],
    ['MonthView', ofCalendar(calendar.MonthView, 'month', () => ({ renderEvent: () => panel(), onMore: () => {} }))],
    ['MonthView with days of the app', ofCalendar(calendar.MonthView, 'month', () => ({ renderDay: ({ date }: calendar.DayCell) => (date === DAY ? panel() : date) }))],
    ['MonthView with a button of the app for more events', ofCalendar(calendar.MonthView, 'month', () => ({ renderMore: () => panel() }), ['one', 'two', 'three'])],
    ['TimeGridView', ofCalendar(calendar.TimeGridView, 'week', () => ({ renderEvent: () => panel() }))],
    ['WeekView', ofCalendar(calendar.WeekView, 'week', () => ({ renderEvent: () => panel() }))],
    ['DayView', ofCalendar(calendar.DayView, 'day', () => ({ renderEvent: () => panel() }))],
    ['AgendaView', ofCalendar(calendar.AgendaView, 'agenda', () => ({ renderEvent: () => panel() }))],
    ['TimelineView', ofCalendar(calendar.TimelineView, 'timeline', () => ({ renderEvent: () => panel() }))],
    ['YearView', ofCalendar(calendar.YearView, 'year', () => ({ onDayClick: () => {} }))],
    ['DayPopover', () => {
      const instance = calendarOn('month')
      const state = { date: DAY, anchor: document.body, left: 0, top: 0 }

      return (n) => jsx('div', { title: `t${n}`, children: jsx(calendar.DayPopover, { calendar: instance, state, view: { calendar: instance, renderEvent: () => panel() }, onClose: () => {} }) })
    }],

    ['CodeEditor', () => {
      const instance = code.createEditor({ value: 'one' })

      return (n) => jsx(code.CodeEditor, { instance, class: `t${n}` })
    }],
    ['DiffEditor', () => (n) => jsx(code.DiffEditor, { original: 'one', modified: 'two', class: `t${n}` })],
    ['TabbedEditor', () => {
      const instance = code.createTabbedEditor({ tabs: [{ name: 'a.ts', value: 'a' }, { name: 'b.ts', value: 'b' }] })

      return (n) => jsx(code.TabbedEditor, { instance, class: `t${n}` })
    }],

    ['CommandPalette', () => {
      const palette = paletteOn()

      return (n) => jsx(command.CommandPalette, { palette, class: `t${n}` })
    }],
    ['CommandPalette with a layout of the app', inPalette((n) => jsx('div', { title: `t${n}`, children: panel() }))],
    ['CommandInput', inPalette((n) => jsx(command.CommandInput, { class: `t${n}` }))],
    ['CommandList', inPalette((n) => jsx(command.CommandList, { class: `t${n}` }))],
    ['CommandList with rows of the app', inPalette((n) => jsx(command.CommandList, { class: `t${n}`, children: panel() }))],
    ['CommandEmpty', inPalette((n) => jsx(command.CommandEmpty, { class: `t${n}`, children: panel() }), undefined, 'nothing like it')],
    ['CommandLoading', inPalette((n) => jsx(command.CommandLoading, { class: `t${n}`, children: panel() }), 'slow')],
    ['CommandError', inPalette((n) => jsx(command.CommandError, { class: `t${n}`, retry: true, children: panel() }), 'broken')],
    ['CommandGroup', () => {
      const palette = paletteOn()

      return (n) => jsx(command.CommandPalette, { palette, children: jsx(command.CommandGroup, { group: palette.groups()[0], class: `t${n}`, children: panel() }) })
    }],
    ['CommandItem', () => {
      const palette = paletteOn()

      return (n) => jsx(command.CommandPalette, { palette, children: jsx(command.CommandItem, { item: palette.results()[0], class: `t${n}`, children: panel() }) })
    }],
    ['CommandShortcut', () => (n) => jsx(command.CommandShortcut, { class: `t${n}`, children: panel() })],
    ['Highlight', () => (n) => jsx('p', { title: `t${n}`, children: jsx(command.Highlight, { text: 'copy', ranges: [[0, 2]] }) })],

    ['Flow', () => {
      const instance = flowOf()

      return (n) => jsx(flow.Flow, { instance, class: `t${n}`, children: panel() })
    }],
    ['Flow with a node in its JSX', () => {
      const instance = flowOf()

      return (n) => jsx(flow.Flow, { instance, class: `t${n}`, nodeTypes: { default: ({ id }: { id: string }) => jsx('b', { children: id }) }, children: jsx(flow.Panel, { children: panel() }) })
    }],
    ['Flow with an edge in its JSX', () => {
      const instance = flow.createFlow({ nodes: flowOf().nodes(), edges: [{ id: 'ab', source: 'a', target: 'b', type: 'own' }] })

      return (n) => jsx(flow.Flow, { instance, class: `t${n}`, edgeTypes: { own: () => jsx('path', { d: 'M0 0' }) }, children: jsx(flow.Panel, { children: panel() }) })
    }],
    ['Background', inFlow((n) => jsx(flow.Background, { color: `t${n}` }))],
    ['MiniMap', inFlow((n) => jsx(flow.MiniMap, { class: `t${n}` }))],
    ['Controls', inFlow((n) => jsx(flow.Controls, { showLock: true, children: jsx('div', { title: `t${n}`, children: panel() }) }))],
    ['Panel', inFlow((n) => jsx(flow.Panel, { class: `t${n}`, children: panel() }))],
    ['NodeToolbar', inFlow((n) => jsx(flow.NodeToolbar, { nodeId: 'a', showOnSelect: false, class: `t${n}`, children: panel() }))],
    ['NodeToolbar inside its node', () => (n) => jsx(flow.NodeToolbar, { showOnSelect: false, class: `t${n}`, children: panel() })],
    ['NodeResizer', () => {
      const instance = flowOf()

      return (n) => jsx(flow.Flow, { instance, class: `t${n}`, children: jsx(flow.NodeResizer, { nodeId: 'a', instance }) })
    }],
    ['Handle', inFlow((n) => jsx(flow.Handle, { type: 'source', position: flow.Position.Left, class: `t${n}` }))],
    ['BaseEdge', () => (n) => jsx('svg', { children: jsx(flow.BaseEdge, { path: 'M0 0', class: `t${n}` }) })],
    ['EdgeText', () => (n) => jsx('svg', { children: jsx(flow.EdgeText, { x: 1, y: 1, label: `t${n}` }) })],
    ['EdgeLabelRenderer', inFlow((n) => jsx(flow.EdgeLabelRenderer, { children: jsx('div', { title: `t${n}`, children: panel() }) }))],
    ['ViewportPortal', inFlow((n) => jsx(flow.ViewportPortal, { children: jsx('div', { title: `t${n}`, children: panel() }) }))],

    ['RichText', () => {
      const instance = { _mount: async (el: HTMLElement) => el.append('text') }

      return (n) => jsx(RichText, { instance, class: `t${n}` })
    }],
    ['Toaster', () => {
      toast('one', { duration: 0 })

      return (n) => jsx(Toaster, { label: `t${n}` })
    }],
    ['FileDrop', () => (n) => jsx(upload.FileDrop, { class: `t${n}`, children: panel() })],
    ['FileDrop with a function', () => (n) => jsx(upload.FileDrop, { class: `t${n}`, children: () => panel() })],
    ['FilePicker', () => (n) => jsx(upload.FilePicker, { class: `t${n}`, children: panel() })],

    ['APICard', () => (n) => jsx(content.APICard, { name: 'one', summary: `t${n}`, children: panel() })],
    ['Breadcrumbs', () => (n) => jsx('div', { title: `t${n}`, children: jsx(content.Breadcrumbs, { currentPath: path }) })],
    ['Callout', () => (n) => jsx(content.Callout, { type: 'tip', title: `t${n}`, children: panel() })],
    ['CodeBlock', () => (n) => jsx(content.CodeBlock, { filename: `t${n}`, source: 'one', dangerouslySetInnerHTML: { __html: '<pre>one</pre>' } })],
    ['CodeGroup', () => (n) => jsx('div', { title: `t${n}`, children: jsx(content.CodeGroup, { labels: ['one', 'two'], children: [jsx('pre', {}), panel()] }) })],
    ['CodeGroup with other labels', () => (n) => jsx(content.CodeGroup, { labels: [`t${n}`], children: panel() })],
    ['CompatMatrix', () => (n) => jsx(content.CompatMatrix, { features: ['one'], platforms: ['web'], cells: { one: { web: true } }, caption: `t${n}` })],
    ['Details', () => (n) => jsx(content.Details, { summary: `t${n}`, children: panel() })],
    ['Example', () => {
      content.registerExamples({ './shown.tsx': async () => ({ default: () => jsx('b', { children: 'shown' }) as never }) })

      return (n) => jsx(content.Example, { file: './shown', class: `t${n}` })
    }],
    ['Math', () => (n) => jsx(content.Math, { class: `t${n}`, children: 'a + b' })],
    ['Mermaid', () => (n) => jsx(content.Mermaid, { class: `t${n}`, children: 'graph TD' })],
    ['PackageBadge', () => (n) => jsx(content.PackageBadge, { name: 'one', description: `t${n}` })],
    ['Playground', () => (n) => jsx(content.Playground, { html: 'one', css: 'two', js: 'three', class: `t${n}` })],
    ['PrevNext', () => (n) => jsx(content.PrevNext, { entries, currentPath: path, labels: { next: `t${n}` } })],
    ['PropTable', () => (n) => jsx(content.PropTable, { rows: [{ name: 'one', type: 'string' }], class: `t${n}` })],
    ['Search', () => (n) => jsx('div', { title: `t${n}`, children: jsx(content.Search, { shortcut: 'none' }) })],
    ['Sidebar', () => (n) => jsx(content.Sidebar, { entries, currentPath: path, title: `t${n}` })],
    ['Tabs', () => (n) => jsx(content.Tabs, { labels: ['one', 'two'], class: `t${n}`, children: [panel(), 'two'] })],
    ['Tabs with items', () => (n) => jsx(content.Tabs, { items: [{ label: `t${n}`, content: panel() }, { label: 'two', content: 'two' }] })],
    ['Tabs with other labels', () => (n) => jsx(content.Tabs, { labels: [`t${n}`], children: panel() })],
    ['Toc', () => (n) => jsx(content.Toc, { headings, class: `t${n}` })],

    ['Byline', () => (n) => jsx('div', { title: `t${n}`, children: jsx(blog.Byline, { authors: first.authors }) })],
    ['CallToAction', () => (n) => jsx(blog.CallToAction, { heading: 'one', text: `t${n}` })],
    ['CoverImage', () => (n) => jsx(blog.CoverImage, { cover: { src: '/one.png', alt: 'one' }, class: `t${n}` })],
    ['NewsletterForm', () => (n) => jsx(blog.NewsletterForm, { action: '/subscribe', heading: `t${n}` })],
    ['Pagination', () => (n) => jsx('div', { title: `t${n}`, children: jsx(blog.Pagination, { page: 2, pageCount: 3, href: (page: number) => `/${page}` }) })],
    ['PostCard', () => (n) => jsx('div', { title: `t${n}`, children: jsx(blog.PostCard, { post: first }) })],
    ['PostDate', () => (n) => jsx('p', { title: `t${n}`, children: jsx(blog.PostDate, { date: new Date('2026-11-16T12:00:00Z') }) })],
    ['PostEnd', () => (n) => jsx(blog.PostEnd, { url: '/one', title: 'one', newsletter: { action: '/subscribe', heading: `t${n}` } })],
    ['PostHeader', () => (n) => jsx('div', { title: `t${n}`, children: jsx(blog.PostHeader, { post: first }) })],
    ['PostList', () => (n) => jsx('div', { title: `t${n}`, children: jsx(blog.PostList, { posts }) })],
    ['PostMeta', () => (n) => jsx('div', { title: `t${n}`, children: jsx(blog.PostMeta, { post: first }) })],
    ['PostNav', () => (n) => jsx('div', { title: `t${n}`, children: jsx(blog.PostNav, { next: first }) })],
    ['RelatedPosts', () => (n) => jsx('div', { title: `t${n}`, children: jsx(blog.RelatedPosts, { posts }) })],
    ['ShareLinks', () => (n) => jsx(blog.ShareLinks, { url: '/one', title: 'one', label: `t${n}` })],
    ['TagList', () => (n) => jsx('div', { title: `t${n}`, children: jsx(blog.TagList, { tags: first.tags }) })],
  ]
}

const settled = (): Promise<void> => new Promise((done) => setTimeout(done, 15))

/** What a person can focus or type in, and what loads anew when it is made anew. */
const OWN = 'main > *, a, button, input, textarea, summary, iframe, [tabindex]'

/** An optional library that is not installed here, and the styles of the flow that no test needs. */
const EXPECTED = /"katex"|"mermaid"|`flowStyles`/

/** The exported components in the JSX of the packages on the list. */
const exported = async (): Promise<[string, unknown][]> => {
  const files = packagesWithOwnJsx(resolve(import.meta.dirname, '../../../../..')).flatMap((folder) =>
    readdirSync(join(folder, 'src'), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.tsx') && !/tests\/|\.test\./.test(file))
      .map((file) => join(folder, 'src', file)),
  )
  const modules = await Promise.all(files.map((file) => import(/* @vite-ignore */ file) as Promise<object>))

  return modules.flatMap((module) => Object.entries(module)).filter(([name, value]) => /^[A-Z]/.test(name) && typeof value === 'function')
}

/** Parts that only their own package shows. No app gives them to a layer. */
const inside = ['Handles', 'Present', 'Virtual']

/** Their children can be a function, and for a new one a layer mounts a marked component again. What they make lasts over the runs. */
const unmarked = ['FileDrop', 'FilePicker']

it('each exported component of these packages has a row, and is marked', async () => {
  const components = (await exported()).filter(([name]) => !inside.includes(name))
  const rows = new Set(views(() => null, () => null).map(([name]) => name.split(' ')[0]))
  expect(components.length).toBeGreaterThan(50)
  expect(components.filter(([name]) => !rows.has(name)).map(([name]) => name)).toEqual([])
  expect(components.filter(([, component]) => !isNativeCompat(component)).map(([name]) => name).toSorted()).toEqual(unmarked)
})

describe.each(layers)('in a %s app', (_, load) => {
  let layer: Layer
  beforeAll(async () => {
    layer = await load()
  })
  beforeEach(() => {
    // Without one, an example loads at once.
    vi.stubGlobal('IntersectionObserver', undefined)
  })
  const jsx: Make = (type, props) => layer.jsx(type, props)
  const stops: (() => void)[] = []
  let made = 0
  let log: string[] = []
  let round = 0

  afterEach(() => {
    for (const stop of stops.splice(0)) stop()
    for (const { id } of toast.list()) toast.remove(id)
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  const Panel = ({ text }: { text?: string }) => {
    const [own] = layer.useState(() => ++made)
    layer.useEffect(() => {
      log.push(`+${own}`)

      return () => log.push(`-${own}`)
    }, [])

    return jsx('label', { id: 'panel', children: [jsx('input', {}), `${own} in ${text}`] })
  }
  const panel = (): VNodeChild => jsx(Panel, { text: `${round}` })

  it.each(views(jsx, panel))('what a person uses stays when the app renders again: %s', async (_name, make) => {
    const said = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')]
    made = round = 0
    log = []
    let next = (): void => {}
    const view = make()
    const App = () => {
      const [n, setN] = layer.useState(0)
      round = n
      next = () => setN(n + 1)

      return jsx('main', { children: view(n) })
    }
    const router = createRouter({ routes: [{ path: '*', component: (() => jsx(App, {})) as never }], mode: 'history' })
    const box = document.body.appendChild(document.createElement('div'))
    stops.push(mount(jsx(RouterProvider, { router, children: jsx(App, {}) }), box))
    await settled()
    await settled()
    const fields = queryAll<HTMLInputElement>(document.body, 'textarea, input:not([type=hidden], [type=file])')
    for (const field of fields) {
      field.value = 'typed'
      field.dispatchEvent(new Event('input', { bubbles: true }))
    }
    await settled()
    const shown = queryAll(document.body, OWN)
    const hasPanel = document.querySelector('#panel') !== null
    for (const n of [1, 2, 3]) {
      next()
      await settled()
      expect(document.body.innerHTML).toContain(`t${n}`)
      if (hasPanel) expect(query(document.body, '#panel').textContent).toBe(`1 in ${n}`)
    }
    expect(shown.filter((el) => !el.isConnected).map((el) => el.outerHTML)).toEqual([])
    expect(fields.map((field) => field.value)).toEqual(fields.map(() => 'typed'))
    expect(said.flatMap(({ mock }) => mock.calls).filter(([text]) => !EXPECTED.test(String(text)))).toEqual([])
    for (const stop of stops.splice(0)) stop()
    await settled()
    expect(log).toEqual(hasPanel ? ['+1', '-1'] : [])
  })

  it('what the app draws in an event follows the event, and keeps its state', async () => {
    const title = signal('one')
    const instance = calendarOn('month', undefined, () => title())
    const Chip = ({ text }: { text: string }) => jsx('i', { id: 'chip', children: `${layer.useState(() => ++made)[0]} ${text}` })
    made = 0
    stops.push(mount(jsx(calendar.Calendar, { calendar: instance, renderEvent: (event: calendar.EventSlotContext) => jsx(Chip, { text: event.label }) }), document.body.appendChild(document.createElement('div'))))
    await settled()
    expect(query(document.body, '#chip').textContent).toMatch(/^1 one/)
    title.set('another')
    await settled()
    expect(query(document.body, '#chip').textContent).toMatch(/^1 another/)
  })

  it.each<[string, unknown]>([
    ['CodeEditor', code.CodeEditor],
    ['RichText', RichText],
  ])('%s shows another editor when it gets one', async (_name, component) => {
    const [one, two] = ['one', 'two'].map((name) => ({ _themeExplicit: true, _mount: async (el: HTMLElement) => el.append(name) }))
    let next = (): void => {}
    const App = () => {
      const [instance, setInstance] = layer.useState(one)
      next = () => setInstance(two)

      return jsx(component, { instance })
    }
    stops.push(mount(jsx(App, {}), document.body.appendChild(document.createElement('div'))))
    await settled()
    expect(document.body.textContent).toBe('one')
    next()
    await settled()
    expect(document.body.textContent).toBe('two')
  })

  it.each([
    ['FileDrop', upload.FileDrop],
    ['FilePicker', upload.FilePicker],
  ])('%s keeps the files that it refused, when the app renders again for those that it took', async (_name, component) => {
    const App = () => {
      const [taken, setTaken] = layer.useState<File[]>([])

      return jsx(component, {
        accept: ['.png'],
        onFiles: (files: File[]) => setTaken([...taken, ...files]),
        rejected: (list: readonly upload.RejectedFile[]) => jsx('p', { children: list.map(({ file }) => file.name) }),
        children: ({ rejections }: upload.FileIntakeState) => `${taken.length} taken, ${rejections().length} refused`,
      })
    }
    stops.push(mount(jsx(App, {}), document.body.appendChild(document.createElement('div'))))
    await settled()
    const input = query<HTMLInputElement>(document.body, 'input[type=file]')
    // A screen reader says a new text only in a region that was there before.
    const region = query(document.body, '[data-pyreon-live]')
    for (const round of [1, 2]) {
      Object.defineProperty(input, 'files', { value: [new File(['1'], 'a.png'), new File(['1'], 'b.pdf')], configurable: true })
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await settled()
      expect(document.body.textContent).toContain(`${round} taken, 1 refused`)
      expect(query(document.body, 'p').textContent).toBe('b.pdf')
      expect(region.isConnected).toBe(true)
      expect(region.textContent).toContain('1 file added')
    }
  })
})
