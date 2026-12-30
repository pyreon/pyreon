// An option of a hook either reaches iOS and Android or the build names it. The table below takes its keys from the web
// hooks' own types, so an option added on the web does not type-check here until somebody says what it does natively.
import { describe, expect, it } from 'vitest'
import { hooksPlugin, transform, transformOrRefusal, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'

type Hooks = typeof import('../../../../fundamentals/hooks/src/index')
type Plugin = typeof hooksPlugin
type NativeHook = keyof Hooks & (keyof Plugin['services'] | keyof Plugin['calls'] | keyof Plugin['statementCalls'])

type NoOptions = string | number | boolean | undefined | null | PromiseLike<unknown> | ((...args: never[]) => unknown)

/** The member names of every parameter that is an options object. */
type OptionNames<Hook> = Hook extends (...args: infer Args) => unknown
  ? { [I in keyof Args]: Args[I] extends infer A ? (A extends NoOptions ? never : keyof A) : never }[number] & string
  : never

type WithOptions = { [H in NativeHook]: [OptionNames<Hooks[H]>] extends [never] ? never : H }[NativeHook]

/**
 * `kept`: the output changes with the option. `named`: a warning or the stopped build names it. `always`: the platform does
 * it without being told.
 */
type Native = 'kept' | 'named' | 'always'

const OPTIONS: { readonly [H in WithOptions]: { readonly [O in OptionNames<Hooks[H]>]: readonly [value: string, native: Native] } } = {
  useClipboard: { timeoutMs: ['500', 'kept'] },
  useCounter: { min: ['0', 'kept'], max: ['9', 'kept'] },
  useDatabase: { perUser: ['true', 'named'] },
  useFetch: { method: ["'POST'", 'kept'], headers: ["{ 'x-a': 'b' }", 'kept'], body: ["'text'", 'kept'] },
  useGeolocation: { enableHighAccuracy: ['true', 'kept'], timeout: ['5000', 'kept'], maximumAge: ['60_000', 'kept'] },
  // A focused native text field takes its own keys before a shortcut sees them.
  useKeyboard: { event: ["'keyup'", 'named'], target: ['window', 'named'], ignoreInputs: ['true', 'always'] },
  useMap: {
    camera: ['{ latitude: 50, longitude: 14.4, zoom: 12 }', 'kept'],
    markers: ["[{ id: 'a', latitude: 50, longitude: 14.4 }]", 'kept'],
  },
  useSecureStorage: { accessibility: ["'whenUnlocked'", 'kept'] },
  useWebSocket: { autoConnect: ['false', 'kept'], maxMessages: ['50', 'kept'] },
}

/** How each hook is called, and what must use it for an option to show. */
const CALLS: Readonly<Record<WithOptions, (options: string) => string>> = {
  useClipboard: (o) => `const x = useClipboard(${o})`,
  useCounter: (o) => `const x = useCounter(1, ${o}); const more = () => { x.inc() }`,
  useDatabase: (o) => `const x = useDatabase(${o})`,
  useFetch: (o) => `const x = useFetch<{ a: string }>('https://example.com/a', ${o})`,
  useGeolocation: (o) => `const x = useGeolocation(${o})`,
  useKeyboard: (o) => `const x = signal(0); useKeyboard('a', () => { x.set(1) }, ${o})`,
  useMap: (o) => `const x = useMap(${o})`,
  useSecureStorage: (o) => `const x = useSecureStorage(${o})`,
  useWebSocket: (o) => `const x = useWebSocket('wss://example.com', ${o})`,
}

const TARGETS = ['swift', 'kotlin'] as const
type Target = (typeof TARGETS)[number]

const component = (body: string, { props = '', module = '', jsx = '<Text>ok</Text>' } = {}): string => `import { signal, computed, effect } from '@pyreon/reactivity'
import { onMount } from '@pyreon/core'
import { Button, Stack, Text } from '@pyreon/primitives'
import { useClipboard, useCounter, useDatabase, useFetch, useGeolocation, useKeyboard, useMap, useSecureStorage, useWebSocket } from '@pyreon/hooks'
${module}
export function App(${props}) {
  ${body}
  return <Stack>${jsx}</Stack>
}`

const compile = (target: Target, body: string, rest?: Parameters<typeof component>[1]) => transformOrRefusal(component(body, rest), { target })

/** The one line of the output that holds `text`. */
function lineOf(target: Target, text: string, body: string, rest?: Parameters<typeof component>[1]): string {
  const result = compile(target, body, rest)
  expect(result.refused, 'the build must not stop').toBeUndefined()
  expect(result.warnings).toEqual([])
  const lines = result.code.split('\n').filter((l) => l.includes(text))
  expect(lines, `lines with ${text}`).toHaveLength(1)

  return lines[0]!.trim()
}

const stops = (target: Target, body: string, rest?: Parameters<typeof component>[1]): string => compile(target, body, rest).refused ?? 'the build did not stop'

describe('every option of every hook with a native version', () => {
  const cases = Object.entries(OPTIONS).flatMap(([hook, options]) =>
    Object.entries(options as Record<string, readonly [string, Native]>).flatMap(([option, [value, native]]) =>
      TARGETS.map((target) => ({ hook: hook as WithOptions, option, value, native, target })),
    ),
  )

  it.each(cases)('$hook `$option` is $native on $target', ({ hook, option, value, native, target }) => {
    const without = compile(target, CALLS[hook]('{}'))
    const result = compile(target, CALLS[hook](`{ ${option}: ${value} }`))
    const named = [...result.warnings, result.refused ?? ''].some((text) => text.includes(option))
    expect(without.refused).toBeUndefined()
    expect(named ? 'named' : result.code === without.code ? 'always' : 'kept').toBe(native)
  })

  it.each(cases)('$hook `$option` from a constant of the file is the same on $target', ({ hook, option, value, native, target }) => {
    const module = `const GIVEN = { ${option}: ${value} }`
    const written = compile(target, CALLS[hook](`{ ${option}: ${value} }`), { module })
    for (const options of ['GIVEN', '{ ...GIVEN }', '{ ...{ ...GIVEN } }']) {
      const result = compile(target, CALLS[hook](options), { module })
      if (native === 'named') expect([...result.warnings, result.refused ?? ''].join('\n'), options).toContain(option)
      else expect(result, options).toEqual(written)
    }
  })

  it.each(Object.keys(CALLS).flatMap((hook) => TARGETS.map((target) => ({ hook: hook as WithOptions, target }))))(
    'a spread that only exists while the app runs stops the $target build of $hook',
    ({ hook, target }) => {
      const text = stops(target, CALLS[hook]('{ ...props.given }'), { props: 'props: { given: Record<string, never> }' })
      expect(text).toContain(`${hook}()`)
      expect(text).toContain('write each option by name. A spread can only be a constant object of this file')
    },
  )
})

describe('where an option gets its value from', () => {
  it('a literal, or a constant of the file, holding one option or all of them', () => {
    const module = 'const LIMIT = 5000\nconst FIND = { enableHighAccuracy: true, timeout: 1500 } as const'
    expect(lineOf('swift', 'PyreonGeolocation(', 'const geo = useGeolocation({ maximumAge: 60_000, timeout: LIMIT })', { module })).toBe(
      '@State private var geo = PyreonGeolocation(timeout: Double(LIMIT), maximumAge: 60000.0)',
    )
    expect(lineOf('kotlin', 'rememberPyreonGeolocation(', 'const geo = useGeolocation({ maximumAge: 60_000, timeout: LIMIT })', { module })).toBe(
      'val geo = rememberPyreonGeolocation(timeout = (LIMIT).toDouble(), maximumAge = 60000.0)',
    )
    expect(lineOf('swift', 'PyreonGeolocation(', 'const geo = useGeolocation(FIND)', { module })).toBe(
      '@State private var geo = PyreonGeolocation(enableHighAccuracy: true, timeout: 1500.0)',
    )
    expect(lineOf('kotlin', 'rememberPyreonGeolocation(', 'const geo = useGeolocation(FIND)', { module })).toBe(
      'val geo = rememberPyreonGeolocation(enableHighAccuracy = true, timeout = 1500.0)',
    )
  })

  it('a prop, or a const made from props: SwiftUI builds the container in the generated init', () => {
    const props = 'props: { seconds: number; exact?: boolean; keep?: number }'
    const body = 'const ms = props.seconds * 1000; const geo = useGeolocation({ timeout: ms, enableHighAccuracy: props.exact, maximumAge: props.keep })'
    const { code } = compile('swift', body, { props })
    expect(code).toContain('@State private var geo: PyreonGeolocation\n')
    expect(code).toContain('init(seconds: Int, exact: Bool? = nil, keep: Int? = nil) {')
    expect(code).toContain(
      '_geo = State(initialValue: PyreonGeolocation(enableHighAccuracy: exact, timeout: Double((pyreonMul(seconds, 1000))), maximumAge: (keep).map { Double($0) }))',
    )
    // The watch still ends with the screen.
    expect(code).toContain('.onDisappear { geo.stop() }')
    expect(lineOf('kotlin', 'rememberPyreonGeolocation(', body, { props })).toBe(
      'val geo = rememberPyreonGeolocation(enableHighAccuracy = exact, timeout = (ms).toDouble(), maximumAge = (keep)?.toDouble())',
    )
  })

  it('a destructured container reads the same with options as without', () => {
    const rest = { props: 'props: { ms: number }', jsx: "<Text>{copied() ? 'yes' : 'no'}</Text>" }
    const body = 'const { copied } = useClipboard({ timeoutMs: props.ms })'
    expect(compile('swift', body, rest).code).toContain('.copied ? "yes" : "no"')
    expect(compile('kotlin', body, rest).code).toContain('.copied) "yes" else "no"')
  })

  it('an effect that reads the clipboard runs again when it changes', () => {
    const body = "const clip = useClipboard({ timeoutMs: 500 }); const log = signal(''); effect(() => { log.set(clip.text()) })"
    expect(lineOf('swift', '.onChange(', body)).toContain('of: String(describing: clip.text))')
    expect(lineOf('kotlin', 'DisposableEffect(', body)).toBe('DisposableEffect(clip.text) {')
  })

  it('of two values for one option the later one counts, as in JavaScript', () => {
    const module = 'const FIND = { timeout: 1500, maximumAge: 5 }'
    expect(lineOf('swift', 'PyreonGeolocation(', 'const geo = useGeolocation({ ...FIND, timeout: 2000 })', { module })).toBe(
      '@State private var geo = PyreonGeolocation(timeout: 2000.0, maximumAge: 5.0)',
    )
    expect(lineOf('kotlin', 'PyreonGeolocation(', 'const geo = useGeolocation({ timeout: 2000, ...FIND, maximumAge: undefined })', { module })).toBe(
      'val geo = rememberPyreonGeolocation(timeout = 1500.0)',
    )
  })

  it('a null stays one, it is no number to convert', () => {
    const body = 'const geo = useGeolocation({ timeout: null as never })'
    expect(lineOf('swift', 'PyreonGeolocation(', body)).toBe('@State private var geo = PyreonGeolocation(timeout: nil)')
    expect(lineOf('kotlin', 'PyreonGeolocation(', body)).toBe('val geo = rememberPyreonGeolocation(timeout = null)')
  })

  it('an option that is undefined is left out', () => {
    expect(lineOf('swift', 'PyreonGeolocation(', 'const geo = useGeolocation({ timeout: undefined })')).toBe('@State private var geo = PyreonGeolocation()')
    expect(lineOf('kotlin', 'PyreonGeolocation(', 'const geo = useGeolocation(undefined)')).toBe('val geo = rememberPyreonGeolocation()')
  })
})

describe('useFetch', () => {
  const module = `const POST = { method: 'POST', headers: { a: '0' }, body: 'x' }
const PLAIN = { a: '1', b: '2' }
const VERB = 'PUT'`
  const call = (init: string): string => `const r = useFetch<{ a: string }>('https://example.com/a', ${init})`
  const request = (target: Target, init: string): string => lineOf(target, 'PyreonHttpRequest(', call(init), { module })

  it.each(TARGETS)('sends what constants of the file and spreads add up to on %s', (target) => {
    const post = request(target, "{ method: 'POST', headers: { a: '0' }, body: 'y' }")
    expect(post).toMatch(/method(:| =) (\.post|PyreonHttpMethod\.POST)/)
    expect(request(target, "{ ...POST, body: 'y' }")).toBe(post)
    expect(request(target, "{ ...POST, headers: { ...PLAIN, b: 'c' } }")).toBe(request(target, "{ method: 'POST', headers: { a: '1', b: 'c' }, body: 'x' }"))
    // An option that is `undefined` was not passed, and the later value is the one that counts.
    expect(request(target, '{ ...POST, method: VERB, headers: PLAIN, body: undefined }')).toBe(request(target, "{ method: 'PUT', headers: { a: '1', b: '2' } }"))
  })

  it.each(TARGETS)('headers that only exist while the app runs stop the %s build', (target) => {
    const text = stops(target, call('{ headers: { ...props.headers } }'), { props: 'props: { headers: Record<string, string> }' })
    expect(text).toContain('useFetch() `r`: write each header by name. A spread can only be a constant object of this file')
  })
})

describe('useMap', () => {
  const body = "const map = useMap({ camera: PRAGUE, markers: [{ id: 'a', latitude: props.lat, longitude: -14, title: 'Here' }] })"
  const rest = { module: 'const PRAGUE = { latitude: 50, longitude: 14.4, zoom: 12 }', props: 'props: { lat: number }' }

  it('builds the camera and the markers as the types of the runtime', () => {
    expect(lineOf('swift', '_map = ', body, rest)).toBe(
      '_map = State(initialValue: PyreonMapState(camera: PyreonMapCamera(latitude: 50.0, longitude: 14.4, zoom: 12.0), markers: [PyreonMapMarker(id: "a", latitude: Double(lat), longitude: -14.0, title: "Here")]))',
    )
    expect(lineOf('kotlin', 'PyreonMapState(', body, rest)).toBe(
      'val map = remember { PyreonMapState(camera = PyreonMapCamera(latitude = 50.0, longitude = 14.4, zoom = 12.0), markers = listOf(PyreonMapMarker(id = "a", latitude = (lat).toDouble(), longitude = -14.0, title = "Here"))) }',
    )
  })

  it.each(TARGETS)('markers from data stop the %s build and point to addMarker', (target) => {
    const text = stops(target, 'const map = useMap({ markers: props.places })', { props: 'props: { places: { id: string; latitude: number; longitude: number }[] }' })
    expect(text).toContain('useMap() `map`: the option `markers` must be a list of markers written out')
    expect(text).toContain('addMarker({ … })')
  })

  it.each(TARGETS)('moveTo takes the number of another hook on %s', (target) => {
    const line = lineOf(target, 'moveTo', 'const map = useMap(); const lat = useCounter(50); const go = () => { map.moveTo(lat.count(), 14, lat.count()) }')
    expect(line).toBe(target === 'swift' ? 'map.moveTo(latitude: Double(lat), longitude: 14, zoom: Double(lat))' : 'map.moveTo((lat).toDouble(), 14.0, (lat).toDouble())')
  })

  it.each(TARGETS)('moveTo takes whole numbers from props on %s', (target) => {
    const line = lineOf(target, 'moveTo', 'const map = useMap(); const go = () => { map.moveTo(props.lat, props.lng, 5) }', { props: 'props: { lat: number; lng: number }' })
    expect(line).toBe(target === 'swift' ? 'map.moveTo(latitude: Double(lat), longitude: Double(lng), zoom: 5)' : 'map.moveTo((lat).toDouble(), (lng).toDouble(), 5.0)')
  })
})

describe('useWebSocket `autoConnect`', () => {
  const connects = (target: Target, options: string, rest?: Parameters<typeof component>[1]): string[] => {
    const result = compile(target, `const ws = useWebSocket('wss://example.com', ${options})`, rest)
    expect(result.refused).toBeUndefined()
    expect(result.warnings).toEqual([])
    const lines = result.code.split('\n').map((l) => l.trim())

    return lines.flatMap((l, i) => (l.startsWith('ws.connect(') ? [lines[i - 1]!.startsWith('if ') ? lines[i - 1]! : 'always'] : []))
  }

  it.each(TARGETS)('connects on mount unless it is false on %s', (target) => {
    const module = 'const OFF = false\nconst ON = true'
    expect(connects(target, '{}')).toEqual(['always'])
    expect(connects(target, '{ autoConnect: ON }', { module })).toEqual(['always'])
    expect(connects(target, '{ autoConnect: OFF }', { module })).toEqual([])
    const test = (name: string): string[] => [target === 'swift' ? `if ${name} != false {` : `if (${name} != false) {`]
    // Left out by the caller, the prop is not `false`: the socket connects, as on the web.
    expect(connects(target, '{ autoConnect: props.on }', { props: 'props: { on?: boolean }' })).toEqual(test('on'))
  })
})

describe('what cannot be read stops the build, with the hook and the option', () => {
  it.each(TARGETS)('on %s', (target) => {
    const props = 'props: { options: { timeout: number } }'
    expect(stops(target, 'const geo = useGeolocation({ timeOut: 5 })')).toContain(
      'useGeolocation() `geo`: there is no option `timeOut`. It takes `enableHighAccuracy`, `timeout`, `maximumAge`.',
    )
    expect(stops(target, 'const geo = useGeolocation({ ...props.options })', { props })).toContain('useGeolocation() `geo`: write each option by name.')
    expect(stops(target, 'const geo = useGeolocation(props.options)', { props })).toContain('useGeolocation() `geo`: write its options as an object')
    expect(stops(target, 'const map = useMap({ camera: { latitude: 1, longitude: 2, zoom: 3, tilt: 4 } })')).toContain(
      'useMap() `map`: the option `camera`: PyreonMapCamera has no field `tilt`.',
    )
    expect(stops(target, 'const db = useDatabase({ perUser: true })')).toContain('useDatabase() `db`: on iOS and Android the option `perUser` can only be `false`.')
  })

  it.each(TARGETS)('a value that changes while the screen is open, in any option, on %s', (target) => {
    const later = 'which has no value yet when the screen is created, and the option is read then.'
    const geo = (value: string, before = 'const ms = signal(5000)'): string => stops(target, `${before}; const geo = useGeolocation({ timeout: ${value} })`)
    expect(geo('ms()')).toContain(`useGeolocation() \`geo\`: the option \`timeout\` reads \`ms\`, ${later} Pass a constant or a prop.`)
    expect(geo('twice()', 'const ms = signal(5000); const twice = computed(() => ms() * 2)')).toContain(`the option \`timeout\` reads \`twice\`, ${later}`)
    expect(geo('twice', 'const ms = signal(5000); const twice = ms() * 2')).toContain(`the option \`timeout\` reads \`ms\`, ${later}`)
    expect(geo('ms.count()', 'const ms = useCounter(5000)')).toContain(`the option \`timeout\` reads \`ms\`, ${later}`)
    expect(stops(target, "const live = signal(true); const ws = useWebSocket('wss://example.com', { autoConnect: live() })")).toContain(
      `useWebSocket() \`ws\`: the option \`autoConnect\` reads \`live\`, ${later} Pass a constant or a prop.`,
    )
    expect(stops(target, "const lat = signal(50); const map = useMap({ markers: [{ id: 'a', latitude: lat(), longitude: 14 }] })")).toContain(
      `useMap() \`map\`: the option \`markers\` reads \`lat\`, ${later} Pass a constant or a prop, or set it in onMount`,
    )
  })

  it.each(TARGETS)('a const of the component that holds a number is no such value on %s', (target) => {
    const body = 'const ms = 5; const more = ms * 100; const geo = useGeolocation({ timeout: more })'
    expect(compile(target, body).refused).toBeUndefined()
  })

  it('useDatabase({ perUser: false }) is what both platforms do', () => {
    expect(lineOf('swift', 'PyreonDatabase(', 'const db = useDatabase({ perUser: false })')).toBe('@State private var db = PyreonDatabase()')
    expect(lineOf('kotlin', 'PyreonDatabase(', 'const db = useDatabase({ perUser: false })')).toBe('val db = remember { PyreonDatabase(dbCtx) }')
  })
})

describe('the output compiles', () => {
  const PROPS = 'props: { lat: number; exact?: boolean; ms?: number; on?: boolean }'
  const EVERY = `const geo = useGeolocation({ enableHighAccuracy: props.exact, timeout: props.ms, maximumAge: 60_000 })
  const clip = useClipboard({ timeoutMs: props.ms })
  const map = useMap({ camera: { latitude: props.lat, longitude: 14.4, zoom: 12 }, markers: [{ id: 'a', latitude: 50, longitude: 14 }] })
  const ws = useWebSocket('wss://example.com', { autoConnect: props.on, maxMessages: props.ms })
  const go = () => { geo.start(); clip.copy('a'); map.moveTo(props.lat, 14) }`
  const LITERALS = `const geo = useGeolocation({ timeout: 5000 })
  const clip = useClipboard({ timeoutMs: 500 })
  const map = useMap({ markers: [] })
  const ws = useWebSocket('wss://example.com', { maxMessages: 50 })
  const go = () => { geo.start(); clip.copy('a') }`
  const jsx = "<Button onPress={go}>Go</Button><Text>{geo.latitude}{clip.text()}{ws.lastMessage()}</Text><Text>{clip.copied() ? 'copied' : ''}</Text>"
  const CONSTANTS = `const geo = useGeolocation({ ...FIND, timeout: 2000 })
  const clip = useClipboard(COPY)
  const lat = useCounter(50, { ...EARTH, max: 80 })
  const map = useMap()
  const ws = useWebSocket('wss://example.com', { ...LIVE })
  const sent = useFetch<{ a: string }>('https://example.com/a', { ...POST, headers: { ...PLAIN, 'x-a': 'b' }, body: 'text' })
  const go = () => { geo.start(); clip.copy('a'); lat.inc(); map.moveTo(lat.count(), 14) }`
  const cases = [
    ['from props', EVERY, PROPS],
    ['as literals', LITERALS, ''],
    ['from constants', CONSTANTS, ''],
  ] as const
  const module = `const FIND = { enableHighAccuracy: true, timeout: 1500 }
const COPY = { timeoutMs: 500 }
const EARTH = { min: 0, max: 90 }
const LIVE = { maxMessages: 50 }
const POST = { method: 'POST' } as const
const PLAIN = { accept: 'text/plain' }`

  it.skipIf(!isSwiftcAvailable()).each(cases)('Swift, options %s', (_name, body, props) => {
    const res = validateSwiftWithStubs(transform(component(body, { props, jsx, module }), { target: 'swift' }).code)
    expect(res.ok, res.error ?? '').toBe(true)
  })

  it.skipIf(!isKotlincAvailable()).each(cases)('Kotlin, options %s', (_name, body, props) => {
    const res = validateKotlin(transform(component(body, { props, jsx, module }), { target: 'kotlin' }).code)
    expect(res.ok, res.error ?? '').toBe(true)
  })
})
