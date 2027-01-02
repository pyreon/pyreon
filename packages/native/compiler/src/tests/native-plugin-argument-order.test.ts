// The values of an options object run in the order the source writes them, each once, although the native call takes them
// in the order the runtime declares. Both targets evaluate a call's arguments as written, so the order of the calls in
// the emitted code is the order in which they run.

import { describe, expect, it } from 'vitest'
import { FIRST_PARTY_PLUGINS } from '../../../../../scripts/native-first-party-plugins'
import { createCompiler } from '../compiler'
import { inSourceOrder } from '../evaluation-order'
import { madeIdentifier } from '../binding'
import type { CompilerPlugin } from '../plugin-api'
import type { ExprIR } from '../types'
import { isKotlincAvailable, isSwiftcAvailable, isSwiftUIAvailable } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
import { runtimeSwiftSources, swiftErrorLines, typecheckAgainstRealRuntime } from './real-runtime-swift'

const TOP = `import { signal } from '@pyreon/reactivity'
import { createFlow, getBezierPath, getEdgePath, getWaypointPath } from '@pyreon/flow'
import { createChartHandle } from '@pyreon/charts'
import { PlotChart, bars } from '@pyreon/charts/engine'
import { useDatabase, useMap } from '@pyreon/hooks'
import { Button, Stack, Text } from '@pyreon/primitives'
type Double = number
function n1(): Double { console.log('n1'); return 1 }
function n2(): Double { console.log('n2'); return 2 }
function n3(): Double { console.log('n3'); return 3 }
function n4(): Double { console.log('n4'); return 4 }
function s1(): string { console.log('s1'); return 'a' }
function s2(): string { console.log('s2'); return 'b' }
function s3(): string { console.log('s3'); return 'c' }
function yes(): boolean { console.log('yes'); return true }
interface Place { name?: string; tag: string }
const SALES = [{ sold: 1 }]
const PLACES: Place[] = [{ name: 'A', tag: 'a' }]
function place(): Place | undefined { console.log('place'); return PLACES[0] }
`

/** The functions print their name and are called once each: their order in the call is the order in which they run. */
type Row = readonly [name: string, call: string]

const FLOW: readonly Row[] = [
  ['a node', "flow.addNode({ data: { label: s1() }, position: { y: n1(), x: n2() }, id: s2() })"],
  ['a node with a size', "flow.addNode({ height: n1(), width: n2(), id: s1(), position: { x: 0, y: 0 }, data: { label: 'A' } })"],
  ['a node whose layer comes first', "flow.addNode({ zIndex: n1(), hidden: yes(), id: s1(), position: { x: 0, y: 0 }, data: { label: 'A' } })"],
  ['a list of nodes', "flow.addNodes([{ data: { label: s1() }, id: s2(), position: { x: 0, y: 0 } }])"],
  ['an edge', 'flow.addEdge({ label: s1(), target: s2(), source: s3() })'],
  ['an edge without an id, whose id is made from its ends', 'flow.addEdge({ source: s1(), target: s2() })'],
  ['an edge with an id', "flow.addEdge({ target: s1(), source: s2(), id: s3() })"],
  ['an edge with path options', "flow.addEdge({ id: 'e', source: 'a', target: 'b', pathOptions: { offset: n1(), borderRadius: n2() }, label: s1() })"],
  ['an edge with a marker', "flow.addEdge({ id: 'e', source: 'a', target: 'b', markerEnd: { type: 'arrow', width: n1(), color: s1() }, label: s2() })"],
  ['an edge with waypoints', "flow.addEdge({ waypoints: [{ y: n1(), x: n2() }], id: s1(), source: 'a', target: 'b' })"],
  ['the viewport', 'flow.setViewport({ zoom: n1(), y: n2(), x: n3() }, { duration: n4() })'],
  ['the viewport signal', 'flow.viewport.set({ zoom: n1(), y: n2(), x: n3() })'],
  ['the viewport from the one before', 'flow.viewport.update((v) => ({ ...v, zoom: n1(), x: n2() }))'],
  ['the size of the container', 'flow.containerSize.set({ height: n1(), width: n2() })'],
  ['an animated viewport', 'flow.animateViewport({ zoom: n1(), x: n2() }, n3())'],
  ['a centre', 'flow.setCenter(n1(), n2(), { duration: n3(), zoom: n4() })'],
  ['a layout', "flow.layout('tree', { layerSpacing: n1(), nodeSpacing: n2() })"],
  ['a reconnected edge', 'flow.reconnectEdge(s1(), { target: s2(), source: s3() })'],
  ['a connection', 'flow.isValidConnection({ target: s1(), source: s2() })'],
  ['a point', 'flow.panTo({ y: n1(), x: n2() })'],
  ['an area', 'flow.getIntersectingNodes({ height: n1(), width: n2(), y: n3(), x: n4() })'],
  ['a curve', 'console.log(getBezierPath({ curvature: n1(), targetY: n2(), targetX: n3(), sourceY: 0, sourceX: n4() }).path)'],
  ['a path of a kind', "console.log(getEdgePath('step', n1(), 0, 'right', n2(), 0, 'left', { offset: n3(), borderRadius: n4() }).path)"],
  ['a value read through a missing one', "flow.addEdge({ label: place()?.name ?? 'none', target: s1(), source: s2() })"],
  ['a value that may be missing', 'flow.addEdge({ label: yes() ? s1() : undefined, target: s2(), source: s3() })'],
  ['a number that may be missing', "flow.addNode({ height: yes() ? n1() : undefined, id: s1(), position: { x: 0, y: 0 }, data: { label: 'A' } })"],
  ['a value made with a callback', "flow.addNode({ data: { label: PLACES.filter((p) => p.tag === s1()).map((p) => p.tag).join(' ') }, id: s2(), position: { x: 0, y: 0 } })"],
  ['a callback in a number', "flow.addNode({ height: PLACES.filter((p) => p.tag !== s1()).length + 0.5, id: s2(), position: { x: 0, y: 0 }, data: { label: 'A' } })"],
  ['a path with waypoints', 'console.log(getWaypointPath({ waypoints: [{ y: n1(), x: n2() }], sourceX: n3(), sourceY: 0, targetX: 5, targetY: 5 }).path)'],
]

const HOOKS: readonly Row[] = [
  ['a map marker', "map.addMarker({ title: s1(), longitude: n1(), latitude: n2(), id: s2() })"],
  ['a list of map markers', "map.setMarkers([{ longitude: n1(), latitude: n2(), id: 'a' }])"],
  ['the camera of a map', 'map.setCamera({ zoom: n1(), longitude: n2(), latitude: n3() })'],
  ['a copy of the camera of a map', 'map.setCamera({ ...map.camera(), zoom: n1(), latitude: n2() })'],
  ['a copy of a map marker', 'map.addMarker({ ...map.markers()[0]!, title: s1(), id: s2() })'],
  ['a record of the database', "db.insert('notes', { fields: { title: s1() }, id: s2() })"],
  ['a map marker without a title', 'map.addMarker({ longitude: n1(), latitude: n2(), id: s1() })'],
  ['a map marker whose title may be missing', 'map.addMarker({ title: place()?.name, longitude: n1(), latitude: n2(), id: s1() })'],
  ['a record whose fields come first', "db.insert('notes', { fields: { title: s1(), body: s2() }, id: s3() })"],
]

const CHARTS: readonly Row[] = [
  ['a chart action', "chart.dispatch({ type: 'dataZoom', end: n1(), start: n2() })"],
  ['a chart action whose series comes first', "chart.dispatch({ series: n1(), index: n2(), type: 'select' })"],
]

const press = (calls: readonly Row[]): string => calls.map(([, call]) => `    <Button onPress={() => { ${call} }}>x</Button>`).join('\n')

const flowPanel = (calls: readonly Row[], at = 0): string =>
  `export function Board${at}() {\n  const flow = createFlow({ nodes: [{ id: '1', position: { x: 0, y: 0 }, data: { label: 'A' } }], edges: [] })\n  return <Stack>\n${press(calls)}\n  </Stack>\n}\n`

const hooksPanel = (calls: readonly Row[], at = 0): string =>
  `export function Places${at}() {\n  const map = useMap()\n  const db = useDatabase()\n  return <Stack>\n${press(calls)}\n  </Stack>\n}\n`

const chartsPanel = (calls: readonly Row[], at = 0): string =>
  `export function Sales${at}() {\n  const chart = createChartHandle()\n  return <Stack>\n${press(calls)}\n    <PlotChart data={SALES} marks={[bars((d) => d.sold)]} height={200} handle={chart} />\n  </Stack>\n}\n`

const TARGETS = ['swift', 'kotlin'] as const
const running = (code: string): string[] => [...code.matchAll(/\b(n[1-4]|s[1-3]|yes|place)\(\)/g)].map((m) => m[1]!)

describe.each(TARGETS)('the values of an options object run in the order written, each once, on %s', (target) => {
  it.each([
    ...FLOW.map((row) => [...row, flowPanel] as const),
    ...HOOKS.map((row) => [...row, hooksPanel] as const),
    ...CHARTS.map((row) => [...row, chartsPanel] as const),
  ])('%s', (name, call, panel) => {
    const { code, warnings } = transform(`${TOP}${panel([[name, call]])}`, { target })
    expect(warnings).toEqual([])
    const body = code.slice(code.indexOf('onPress') === -1 ? code.search(/Button\b/) : code.indexOf('onPress'))
    expect(running(body)).toEqual(running(call))
  })
})

// Every way a call can look in the emitted code: `pick?()`, `(pick)!()`, `makers[0]()`, a name in backticks.
const MAKERS = `const makers: (() => string)[] = [() => 'a', () => 'b']
function guard(): string { console.log('guard'); return 'a' }
function protocol(): string { console.log('protocol'); return 'b' }
function volné(): string { console.log('volné'); return 'a' }
function celé(): string { console.log('celé'); return 'b' }
`

type Form = readonly [name: string, first: string, second: string, names: RegExp]

const FORMS: readonly Form[] = [
  ['a function that may be missing', "props.pick?.() ?? 'a'", "props.other?.() ?? 'b'", /\b(?:pick|other)\b/g],
  ['a function known to be there', 'props.pick!()', 'props.other!()', /\b(?:pick|other)\b/g],
  ['a function of a list', 'makers[0]!()', 'makers[1]!()', /makers\[\d\]/g],
  ['a name that is a word of Swift', 'guard()', 'protocol()', /guard|protocol/g],
  ['a name with a letter outside ASCII', 'volné()', 'celé()', /voln|cel/g],
  ['a function chosen in the call', '(props.pick ?? guard)()', '(props.other ?? protocol)()', /\b(?:pick|other)\b/g],
]

const ACME: CompilerPlugin = {
  name: '@acme/thing',
  apiVersion: 2,
  modules: ['@acme/thing'],
  services: {
    useAcme: {
      swift: 'AcmeClient()',
      kotlin: ['val {id} = remember { AcmeClient() }'],
      methodParams: { configure: [{ type: { kind: 'typeRef', name: 'AcmeOptions', args: [] } }] },
      structs: [{ name: 'AcmeOptions', fields: [{ name: 'name', type: { kind: 'string' } }, { name: 'size', type: { kind: 'string' } }] }],
    },
  },
}

const withAcme = createCompiler({ discovered: FIRST_PARTY_PLUGINS, plugins: [ACME] })

const formsPanel = (call: string, at = 0): string =>
  `export function Forms${at}(props: { pick?: () => string; other?: () => string }) {
  const flow = createFlow({ nodes: [{ id: '1', position: { x: 0, y: 0 }, data: { label: 'A' } }], edges: [] })
  const db = useDatabase()
  return <Button onPress={() => { ${call} }}>x</Button>
}
`

const FORM_CALLS = [
  ['an edge without an id', (a: string, b: string) => `flow.addEdge({ target: ${a}, source: ${b} })`, 'addEdge('],
  ['a record of the database', (a: string, b: string) => `db.insert('notes', { fields: { title: ${a} }, id: ${b} })`, 'insert('],
] as const

describe.each(TARGETS)('however a call is written, it runs once and in its turn, on %s', (target) => {
  const order = (code: string, call: string, names: RegExp): string[] => {
    const line = code.split('\n').find((l) => l.includes(call)) ?? ''

    return [...line.slice(line.indexOf(call)).matchAll(names)].map((m) => m[0])
  }

  it.each(FORMS.flatMap(([name, a, b, names]) => FORM_CALLS.map(([what, write, call]) => [name, what, write(a, b), call, names] as const)))(
    '%s, in %s',
    (_name, _what, written, call, names) => {
      const { code, warnings } = transform(`${TOP}${MAKERS}${formsPanel(written)}`, { target })
      expect(warnings).toEqual([])
      expect(order(code, call, names)).toEqual([...written.matchAll(names)].map((m) => m[0]))
    },
  )

  it.each(FORMS)('%s, in the options of a service', (_name, a, b, names) => {
    const source = `import { useAcme } from '@acme/thing'\n${TOP}${MAKERS}export function Panel(props: { pick?: () => string; other?: () => string }) {
  const acme = useAcme()
  return <Button onPress={() => { acme.configure({ size: ${a}, name: ${b} }) }}>x</Button>
}`
    expect(order(withAcme.transform(source, { target }).code, 'configure(', names)).toEqual([...`${a} ${b}`.matchAll(names)].map((m) => m[0]))
  })
})

describe('a copy reads what it copies before it runs the new values', () => {
  const emit = (call: string, target: 'swift' | 'kotlin'): string => transform(`${TOP}${hooksPanel([['', call]])}`, { target }).code

  it.each([
    ['a camera', 'map.setCamera({ ...map.camera(), zoom: n1(), latitude: n2() })', /map\.camera\b/],
    ['a marker', "map.addMarker({ ...map.markers()[0]!, title: s1(), id: s2() })", /map\.markers\b/],
  ])('%s', (_name, call, read) => {
    for (const target of TARGETS) {
      const code = emit(call, target)
      const at = code.search(read)
      expect(at, target).toBeGreaterThan(-1)
      expect(at, target).toBeLessThan(code.slice(code.search(/Button\b/)).search(/\b[ns][12]\(\)/) + code.search(/Button\b/))
    }
  })

  it('a copy whose new values are in the order of the runtime is written as before', () => {
    expect(emit('map.setCamera({ ...map.camera(), latitude: n1(), zoom: n2() })', 'kotlin')).toContain('map.setCamera(map.camera.value.copy(latitude = n1(), zoom = n2()))')
  })
})

describe('a call whose order makes no difference is written as before', () => {
  const emit = (call: string, target: 'swift' | 'kotlin'): string => transform(`${TOP}${flowPanel([['', call]])}`, { target }).code
  it.each([
    ['values without an effect', "flow.addNode({ data: { label: 'B' }, id: 'b', position: { y: 2, x: 1 } })"],
    ['one value with an effect', "flow.addNode({ data: { label: 'B' }, id: s1(), position: { y: 2, x: 1 } })"],
    ['values in the order of the runtime', "flow.addNode({ id: s1(), position: { x: n1(), y: n2() }, data: { label: s2() } })"],
  ])('%s', (_name, call) => {
    for (const target of TARGETS) expect(emit(call, target)).not.toContain('__arg')
  })

  it('reading signals is not an effect', () => {
    const source = `${TOP}export function Board() {
  const flow = createFlow({ nodes: [{ id: '1', position: { x: 0, y: 0 }, data: { label: 'A' } }], edges: [] })
  const left = signal(1)
  const top = signal(2)
  const name = signal('a')
  return <Button onPress={() => {
    flow.panTo({ y: top(), x: left() })
    flow.addEdge({ label: \`\${name()} \${top()}\`, target: String(top()), source: name().trim() })
    flow.addEdge({ interactionWidth: top() + 1, target: name() + '!', source: top() > 1 ? 'a' : name() })
  }}>x</Button>
}`
    for (const target of TARGETS) {
      const { code, warnings } = transform(source, { target })
      expect(warnings).toEqual([])
      expect(code).toContain('PyreonFlowEdge(')
      expect(code).not.toContain('__arg')
    }
  })
})

describe('inSourceOrder', () => {
  const call = (name: string): ExprIR => ({ kind: 'call', callee: madeIdentifier(name), args: [] })
  const source = [{ key: 'b', value: call('f') }, { key: 'a', value: call('g') }]

  it('gives a bound value the type of its parameter', () => {
    const values = inSourceOrder('swift', source)
    expect(values.call(`Point(a: ${values.of('a', 'g() ? 1 : 2', 'Double')}, b: ${values.of('b', 'f()')})`)).toBe(
      '({ let __arg0 = f(); let __arg1: Double = g() ? 1 : 2; return Point(a: __arg1, b: __arg0) }())',
    )
  })

  it('marks a closure that waits or throws', () => {
    const values = inSourceOrder('swift', source)
    expect(values.call(`Point(a: ${values.of('a', 'try await g()')}, b: ${values.of('b', 'f()')})`)).toMatch(/^try await \(\{ let __arg0/)
  })

  it('binds a value that reads when another one has an effect, which could change what it reads', () => {
    const values = inSourceOrder('kotlin', source)
    expect(values.call(`Point(a = ${values.of('a', 'count.value')}, b = ${values.of('b', 'f()')})`)).toBe(
      'run { val __arg0 = f(); val __arg1 = count.value; Point(a = __arg1, b = __arg0) }',
    )
  })

  it.each(['"\\(count) \\(name)"', 'String(count)', '(count.value).toString()', '"${name}"', 'PyreonURL.encodePathParam(id)', 'if (n > 1L) "a" else "b"', 'PyreonJSON.stringify(Item(id: name))', 'Item(id = name.value)', '!(a && b)', '(a ?? (b))', 'a > (b)', '-(count)', '"(" + name + ")"'])('%s only reads', (text) => {
    const values = inSourceOrder('swift', source)
    expect(values.call(`Point(a: ${values.of('a', text)}, b: ${values.of('b', text)})`)).not.toContain('__arg')
  })

  it.each(['next()', 'rows.filter { it.on }', '"\\(next())"', '"${next()}"', 'String(next())', 'make()()', 'Next()', 'Item(id: next())', 'pick?()', '(pick)!()', '(pick)!!()', '!pick!()', 'pick?.invoke()', '`guard`()', 'makers[0]()', 'celé()', 'next<Int>()', 'trim()', 'toString()', '{ next() }()'])('%s may have an effect', (text) => {
    const values = inSourceOrder('swift', source)
    expect(values.call(`Point(a: ${values.of('a', text)}, b: ${values.of('b', text)})`)).toContain('__arg')
  })

  it('says what the closure makes when the plugin does', () => {
    const values = inSourceOrder('swift', source)
    expect(values.call(`path(a: ${values.of('a', 'g()')}, b: ${values.of('b', 'f()')})`, 'Path')).toBe(
      '({ () -> Path in let __arg0 = f(); let __arg1 = g(); return path(a: __arg1, b: __arg0) }())',
    )
  })

  it('leaves the text alone when a value is not in the source', () => {
    const values = inSourceOrder('kotlin', source)
    expect(values.call(`Point(a = ${values.of('a', 'g()')}, c = ${values.of('c', '0.0')})`)).toBe('Point(a = g(), c = 0.0)')
  })
})

/** A component for each call: a compiler names only the first fault of a component. */
const each = (rows: readonly Row[], panel: (calls: readonly Row[], at: number) => string): string => rows.map((row, i) => panel([row], i)).join('')
const FORM_PANELS = FORMS.flatMap(([, a, b]) => FORM_CALLS.map(([, write]) => write(a, b))).map(formsPanel).join('')
const ALL = `${TOP}${MAKERS}${each(FLOW, flowPanel)}${each(HOOKS, hooksPanel)}${each(CHARTS, chartsPanel)}${FORM_PANELS}`

describe('the emitted calls compile', () => {
  it.skipIf(!isSwiftcAvailable())('Swift, against the stubs', () => {
    const r = validateSwiftWithStubs(transform(ALL, { target: 'swift' }).code)
    expect(r.ok, r.error ?? '').toBe(true)
  }, 120_000)

  it.runIf(isSwiftUIAvailable())('Swift, against the real SDK and runtime', () => {
    const diagnostics = typecheckAgainstRealRuntime([{ name: 'App.swift', code: transform(ALL, { target: 'swift' }).code }], {
      sources: runtimeSwiftSources(),
    })
    if (diagnostics !== null) expect.fail(swiftErrorLines(diagnostics))
  }, 300_000)

  it.skipIf(!isKotlincAvailable())('Kotlin', () => {
    const r = validateKotlin(transform(ALL, { target: 'kotlin' }).code)
    expect(r.ok, r.error ?? '').toBe(true)
  }, 180_000)
})
