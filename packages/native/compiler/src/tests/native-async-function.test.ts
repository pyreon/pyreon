// A component-local `async` function (`const shoot = async () => { await … }`) that nobody waits for starts its work on
// both targets (`Task { … }` / `pyreonAsyncScope.launch { … }`), like an inline async handler. One whose result
// somebody uses gives a promise: native-async-execute.test.ts runs those.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FIRST_PARTY_PLUGINS } from '../../../../../scripts/native-first-party-plugins'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'

const SRC = `import { signal } from '@pyreon/reactivity'
import { useBiometrics } from '@pyreon/hooks'
export function Unlock() {
  const bio = useBiometrics()
  const status = signal('idle')
  const check = async () => {
    const ok = await bio.authenticate('Unlock')
    status.set(ok ? 'unlocked' : 'denied')
  }
  return (
    <VStack>
      <Text>{status()}</Text>
      <Button onPress={() => check()}>Unlock</Button>
    </VStack>
  )
}`

const SRC_VALUE = `import { useBiometrics } from '@pyreon/hooks'
export function Gate() {
  const bio = useBiometrics()
  const ask = async () => { return await bio.authenticate('Gate') }
  return <Button onPress={() => ask()}>Go</Button>
}`

describe('async component function', () => {
  it('Swift wraps the body in Task and keeps the await', () => {
    const r = transform(SRC, { target: 'swift' })
    // Spelled through its module so an app model named `Task` cannot shadow it.
    expect(r.code).toMatch(/func check\(\) \{\s*_Concurrency\.Task \{/)
    expect(r.code).toContain('let ok = await bio.authenticate("Unlock")')
    expect(r.warnings ?? []).toEqual([])
  })

  it('Kotlin launches on the scope of the app, which no screen ends', () => {
    const r = transform(SRC, { target: 'kotlin' })
    expect(r.code).toMatch(/fun check\(\) \{\s*pyreonAsyncScope\.launch \{/)
    expect(r.code).not.toContain('rememberCoroutineScope()')
    expect(r.warnings ?? []).toEqual([])
  })

  it('a value that nobody reads needs no promise', () => {
    const [swift, kotlin] = [transform(SRC_VALUE, { target: 'swift' }), transform(SRC_VALUE, { target: 'kotlin' })]
    expect([swift.warnings, kotlin.warnings]).toEqual([[], []])
    expect(swift.code).toMatch(/private func ask\(\) \{\s*_Concurrency\.Task \{/)
    expect(kotlin.code).toMatch(/fun ask\(\) \{\s*pyreonAsyncScope\.launch \{/)
  })
})

/** A page whose button runs `use`, after `body`. */
const page = (body: string, use: string, top = ''): string => `import { signal } from '@pyreon/reactivity'
import { Button, Text } from '@pyreon/primitives'
${top}
export function App() {
  const word = signal('a')
  ${body}
  return <Button onPress={() => { ${use} }}><Text>{word()}</Text></Button>
}`

describe('what an async function waits for', () => {
  const MACHINE = `import { createMachine } from '@pyreon/machine'`
  const machine = `const m = createMachine({ initial: 'idle', states: { idle: { on: { GO: 'busy' } }, busy: { on: { STOP: 'idle' } } } })`

  it('a call that the platform does at once runs at the call, before what follows it', () => {
    const { code } = transform(page(`${machine}\n  const go = async () => { await m.send('GO'); word.set('done') }`, `go(); m.send('STOP')`, MACHINE), { target: 'swift' })

    expect(code).toMatch(/func go\(\) \{\s*m\.send\("GO"\)\s*_Concurrency\.Task \{\s*word = "done"/)
  })

  describe('the `await` of a call that gives no promise there', () => {
    const PACKAGES = `import { useAudioRecorder, useAuth, useBluetooth, useClipboard, useDatabase, useDeviceMotion, useFetch, useLinking, useNotifications, useSecureStorage, useShare, useSpeech, useWakeLock } from '@pyreon/hooks'
import { useOidc } from '@pyreon/auth'
import { createMachine } from '@pyreon/machine'
import { createHttp } from '@pyreon/http'
import { useMutation, useQuery } from '@pyreon/query'
import { useRouter } from '@pyreon/router'
const api = createHttp({ baseUrl: 'https://example.com' })
const getRows = api.endpoint('GET /rows')
const addRow = api.endpoint('POST /rows')`
    /** What gives the object of each call. */
    const MADE_BY: Record<string, string> = {
      auth: 'useAuth<{ id: string }>()',
      ble: 'useBluetooth()',
      clipboard: 'useClipboard()',
      db: 'useDatabase()',
      fetched: `useFetch<number[]>('https://example.com/rows')`,
      link: 'useLinking()',
      list: `useQuery<number[]>(() => ({ queryKey: ['rows'], queryFn: () => getRows() }))`,
      lock: 'useWakeLock()',
      m: machine.slice('const m = '.length),
      motion: 'useDeviceMotion()',
      note: 'useNotifications()',
      oidc: `useOidc({ issuer: 'https://id.example.com', clientId: 'app', redirectUri: 'app:/back' })`,
      recorder: 'useAudioRecorder()',
      router: 'useRouter()',
      save: 'useMutation({ mutationFn: (v: { n: number }) => addRow({ json: v }) })',
      secrets: 'useSecureStorage()',
      share: 'useShare()',
      speech: 'useSpeech()',
    }
    const warned = (call: string): string[] => {
      const name = call.slice(0, call.indexOf('.'))
      const src = page(`const ${name} = ${MADE_BY[name]}\n  const go = async () => { await ${call}; word.set('done') }`, 'go()', PACKAGES)

      return (['swift', 'kotlin'] as const).flatMap((target) => transform(src, { target }).warnings.filter((w) => w.startsWith('Nothing on iOS and Android waits for')))
    }

    it.each([
      `router.push('/a')`, `router.replace('/a')`, 'router.back()', 'router.forward()',
      'auth.beginSignIn()', `auth.signInSucceeded({ id: 'a' })`, `auth.signInFailed('no')`, 'auth.signOut()',
      `secrets.write('a', 'b')`, `secrets.read('a')`, `secrets.remove('a')`,
      `clipboard.copy('a')`, 'clipboard.reset()',
      `db.insert('a', { id: 'b', fields: {} })`, `db.get('a', 'b')`, `db.delete('a', 'b')`,
      'lock.request()', 'lock.release()', 'recorder.stop()', 'motion.stop()', 'speech.stop()', 'ble.stopScan()', `m.send('GO')`,
    ])('is right as it stands where the call has finished when it returns: %s', (call) => {
      expect(warned(call)).toEqual([])
    })

    it.each([
      'list.refetch()', 'fetched.refetch()', 'save.mutate({ n: 1 })', 'oidc.signIn()', 'oidc.refresh()', 'oidc.signOut()',
      'recorder.start()', 'motion.start()', `speech.speak('a')`, 'ble.scan()',
      `share.text('a')`, `link.openUrl('https://example.com')`, `note.notify('a', 'b')`, 'note.requestPermission()',
    ])('is named where the call starts something and goes on: %s', (call) => {
      expect(warned(call)).toHaveLength(2)
    })
  })

  it('a function of a package that the platform answers later is waited for, with the values of the call', () => {
    const FLOW = `import { computeLayout, createFlow } from '@pyreon/flow'`
    const flow = `const flow = createFlow({ nodes: [{ id: 'a', position: { x: 0, y: 0 }, data: { label: 'A' } }], edges: [] })`
    const src = page(`${flow}\n  const go = async () => { const placed = await computeLayout(flow.nodes(), flow.edges(), 'tree'); word.set(String(placed.length)) }`, `go()`, FLOW)
    const swift = transform(src, { target: 'swift' })
    const kotlin = transform(src, { target: 'kotlin' })

    expect([...swift.warnings, ...kotlin.warnings]).toEqual([])
    expect(swift.code).toMatch(/let __sent1 = flow\.nodes\s*let __sent2 = flow\.edges\s*_Concurrency\.Task \{\s*let placed = await pyreonComputeFlowLayout\(__sent1, edges: __sent2, algorithm: "tree"\)/)
    expect(kotlin.code).toMatch(/pyreonAsyncScope\.launch \{\s*val placed = pyreonComputeFlowLayout\(flow\.nodes, flow\.edges, algorithm = "tree"\)/)
  })

  it.each(['swift', 'kotlin'] as const)('%s: a promise that a `try` gives is named, because natively the `try` waits for it', (target) => {
    const warned = (body: string, hook = ''): string[] =>
      transform(
        page(`${hook}\n  const get = async (id: string): Promise<string | undefined> => { ${body} }`, `get('a').then((text) => word.set(text ?? ''))`, `import { useCamera } from '@pyreon/hooks'\nasync function load(id: string): Promise<string> { return id }`),
        { target },
      ).warnings
    const named = (call: string) => [expect.stringContaining(`\`return ${call}\` stands in a \`try\``)]

    expect(warned(`try { return load(id) } catch { return 'none' }`)).toEqual(named('load(…)'))
    expect(warned(`try { const text = load(id); return text } finally { word.set('b') }`)).toEqual(named('text'))
    expect(warned(`try { await load('b') } catch { if (id === 'a') return load(id) } finally { word.set('b') } return 'none'`)).toEqual(named('load(…)'))
    expect(warned(`try { return camera.capture() } catch { return 'none' }`, 'const camera = useCamera()')).toEqual(named('camera.capture()'))
    // The same on the web: the `try` waits there too, or nothing of it comes after the `return`.
    expect(warned(`try { return await load(id) } catch { return 'none' }`)).toEqual([])
    expect(warned(`try { await load('b') } catch { return load(id) } return load('c')`)).toEqual([])
    expect(warned(`const text = camera.capture(); try { return await text } catch { return camera.capture() }`, 'const camera = useCamera()')).toEqual([])
  })

  const HOOKS = `import { useBiometrics, useCamera } from '@pyreon/hooks'\nasync function yes(id: string): Promise<boolean> { return id === 'a' }`
  const SERVICES = `const bio = useBiometrics()\n  const camera = useCamera()`

  it.each(['swift', 'kotlin'] as const)('%s: a promise on one side of a condition is named where a name holds it, and nowhere else', (target) => {
    const warned = (body: string, press = 'go()'): string[] => transform(page(`${SERVICES}\n  const go = async () => { ${body} }`, press, HOOKS), { target }).warnings
    const named = (call: string, op: string) => [expect.stringContaining(`\`${call}\` gives a promise on one side of a \`${op}\``)]

    expect(warned(`const asked = word() === 'a' && bio.authenticate('Unlock'); word.set('b'); if (await asked) word.set('c')`)).toEqual(named('bio.authenticate(…)', '&&'))
    expect(warned(`const asked = word() === 'a' ? yes('a') : false; word.set('b'); if (await asked) word.set('c')`)).toEqual(named('yes(…)', '? :'))
    // A promise that may be missing has a type.
    expect(warned(`const asked = word() === 'a' ? yes('a') : undefined; word.set('b'); if (await asked) word.set('c')`)).toEqual([])
    expect(warned(`if (await (word() === 'a' && yes('a'))) word.set('b')`)).toEqual([])
    expect(warned(`word() === 'a' ? yes('a') : word.set('b')`, `word() === 'a' && yes('b')`)).toEqual([])
  })

  const CHOICES = {
    'a picture or a text': `const taken = await (word() === 'a' ? camera.capture() : 'none'); word.set(taken ?? 'b')`,
    'one call of two': `const ok = await (word() === 'a' ? bio.authenticate('Unlock') : yes('a')); word.set(ok ? 'b' : 'c')`,
    'a choice in a choice': `const ok = await (word() === 'a' && (word() === 'b' ? yes('a') : false)); word.set(ok ? 'b' : 'c')`,
    'a value that may be missing, as a statement': `known() ?? bio.authenticate('Unlock'); await (known() ?? yes('a'))`,
    'a choice in a timer and in a `then`': `setTimeout(() => word() === 'a' && yes('a'), 10); setTimeout(() => word() === 'a' ? bio.authenticate('Unlock') : word.set('c'), 10); yes('a').then((ok) => (ok ? yes('b') : false)).then((ok) => word.set(ok ? 'b' : 'c'))`,
    'a list or none': `const all = async (): Promise<string[]> => ['a']; for (const one of await (word() === 'a' ? all() : [])) word.set(one)`,
    'a call or nothing, as a statement': `await (word() === 'a' ? yes('a') : undefined); await (word() === 'a' || bio.authenticate('Unlock'))`,
  }
  const choice = (body: string): string => page(`${SERVICES}\n  const known = signal<boolean | undefined>(undefined)\n  const go = async () => { ${body} }`, 'go()', HOOKS)

  it.skipIf(!isSwiftcAvailable()).each(Object.entries(CHOICES))('its Swift waits for %s', (_, body) => {
    const res = validateSwiftWithStubs(transform(choice(body), { target: 'swift' }).code)
    expect(res.ok, res.error ?? '').toBe(true)
  })

  it.skipIf(!isKotlincAvailable()).each(Object.entries(CHOICES))('its Kotlin waits for %s', (_, body) => {
    const res = validateKotlin(transform(choice(body), { target: 'kotlin' }).code)
    expect(res.ok, res.error ?? '').toBe(true)
  })

  it('a name hides a service in its own block alone', () => {
    const { code } = transform(page(`${SERVICES}\n  const go = async () => { if (word() === 'a') { const bio = 'x'; word.set(bio) } bio.authenticate('Unlock'); word.set('c') }`, 'go()', HOOKS), { target: 'swift' })

    expect(code).toMatch(/let bio = "x"\s*word = bio\s*\}\s*_Concurrency\.Task \{\s*await bio\.authenticate\("Unlock"\)\s*\}\s*word = "c"/)
  })

  const DECLARED = page(`const go = async () => { word.set(await load(word())) }`, `go(); word.set('b')`, `declare function load(id: string): Promise<string>`)

  it('a function that the app only declares may be `async` in the native project: it is called in the task, with the values of the call', () => {
    expect(transform(DECLARED, { target: 'swift' }).code).toMatch(/let __sent1 = word\s*_Concurrency\.Task \{\s*(?:do \{\s*)?word = \(try await pyreonAwait\(load\(__sent1\)\)\)/)
    expect(transform(DECLARED, { target: 'kotlin' }).code).toMatch(/pyreonAsyncScope\.launch \{\s*try \{\s*word = pyreonAwait\(load\(word\)\)/)
  })

  it.skipIf(!isSwiftcAvailable()).each(['func load(_ id: String) async throws -> String { id }', 'func load(_ id: String) -> String { id }', '@MainActor func load(_ id: String) -> PyreonPromise<String> { .resolve(id) }'])(
    'its Swift can be `%s`',
    (own) => {
      const res = validateSwiftWithStubs(`${transform(DECLARED, { target: 'swift' }).code}\n${own}\n`)
      expect(res.ok, res.error ?? '').toBe(true)
    },
  )

  it.skipIf(!isKotlincAvailable()).each(['suspend fun load(id: String): String = id', 'fun load(id: String): String = id', 'fun load(id: String): PyreonPromise<String> = PyreonPromise.resolve(id)'])('its Kotlin can be `%s`', (own) => {
    const res = validateKotlin(`${transform(DECLARED, { target: 'kotlin' }).code}\n${own}\n`)
    expect(res.ok, res.error ?? '').toBe(true)
  })

  // What the native project has can be `async`, answer at once or give a promise: each place of a promise takes all three.
  const LATER = 'declare function load(id: string): Promise<string>'
  const PLACES = {
    'in a `return`': page(`const get = async (): Promise<string> => load('x')\n  const go = async () => { word.set(await get()) }`, `go()`, LATER),
    'before a `then`': page('', `load('x').then((text) => word.set(text))`, LATER),
    'in `Promise.all`': page(`const go = async () => { const [a, b] = await Promise.all([load('x'), load('y')]); word.set(a + b) }`, `go()`, LATER),
    'in an object': page(`const go = async () => { word.set(await api.load(word())) }`, `go(); word.set('b')`, 'declare const api: { load(id: string): Promise<string> }'),
  }
  const SWIFT_FORMS = ['async throws -> String { id }', '-> String { id }', '-> PyreonPromise<String> { .resolve(id) }']
  const KOTLIN_FORMS = [['suspend ', ': String = id'], ['', ': String = id'], ['', ': PyreonPromise<String> = PyreonPromise.resolve(id)']] as const

  it.skipIf(!isSwiftcAvailable()).each(Object.entries(PLACES))('its Swift builds %s', (_, src) => {
    for (const form of SWIFT_FORMS) {
      const load = `func load(_ id: String) ${form}`
      const res = validateSwiftWithStubs(`${transform(src, { target: 'swift' }).code}\n${src.includes('const api') ? `@MainActor final class Api { ${load} }\n@MainActor let api = Api()` : `@MainActor ${load}`}\n`)
      expect(res.ok, `${form}: ${res.error ?? ''}`).toBe(true)
    }
  })

  it.skipIf(!isKotlincAvailable()).each(Object.entries(PLACES))('its Kotlin builds %s', (_, src) => {
    for (const [head, rest] of KOTLIN_FORMS) {
      const load = `${head}fun load(id: String)${rest}`
      const res = validateKotlin(`${transform(src, { target: 'kotlin' }).code}\n${src.includes('const api') ? `object api { ${load} }` : load}\n`)
      expect(res.ok, `${load}: ${res.error ?? ''}`).toBe(true)
    }
  })

  it.each(Object.entries(PLACES))('it is called in a task %s', (_, src) => {
    for (const target of ['swift', 'kotlin'] as const) {
      const { code } = transform(src, { target })
      const calls = code.match(/\bload\(/g) ?? []

      expect(calls.length).toBeGreaterThan(0)
      expect(code.match(/pyreonAwait\((?:api\.)?load\(/g)).toHaveLength(calls.length)
    }
  })

  it('a loop reads the variable outside it at the call, also where a block of the loop has one of the same name', () => {
    const src = page(
      `const send = async (n: number): Promise<number> => n\n  const go = async () => { for (const i of [1, 2]) { if (i > limit) { break } await send(i); if (i > 1) { const limit = 5; word.set(String(limit)) } } }`,
      `limit = 0; go()`,
      `let limit = 1`,
    )
    const { code } = transform(src, { target: 'swift' })
    const go = code.slice(code.indexOf('func go()'))

    expect(go.search(/i > \w*\.?limit/)).toBeGreaterThan(0)
    expect(go.search(/i > \w*\.?limit/)).toBeLessThan(go.indexOf('_Concurrency.Task'))
  })

  it('the packages name the functions that both platforms answer later, and no other', () => {
    const functions = FIRST_PARTY_PLUGINS.flatMap((plugin) => Object.entries(plugin.functions ?? {}))
    const root = join(import.meta.dirname, '../../../../fundamentals/flow/native')
    const swift = readFileSync(join(root, 'swift/PyreonFlowState.swift'), 'utf8')
    const kotlin = readFileSync(join(root, 'kotlin/com/pyreon/runtime/PyreonFlowState.kt'), 'utf8')

    expect(functions.length).toBeGreaterThan(10)
    expect(functions.flatMap(([name, lowering]) => (lowering.answersLater === true ? [name] : []))).toEqual(['computeLayout'])
    expect(swift.match(/^public func \w+(?=(?:(?!^\}).)*?\) async)/gms)).toEqual(['public func pyreonComputeFlowLayout'])
    expect(kotlin.match(/^suspend fun .*?\w+(?=\()/gm)).toEqual(['suspend fun <T> pyreonComputeFlowLayout'])
  })

  it.each(['swift', 'kotlin'] as const)('%s: a promise whose value has a type nobody stated is named', (target) => {
    const given = (made: string) => transform(page(`const go = async () => { const v = await ${made}; word.set(v) }`, `go()`, `declare function once(f: (x: string) => void): void`), { target }).warnings

    expect(given(`new Promise((resolve) => { once(resolve) })`)).toEqual([expect.stringContaining('What `new Promise(…)` gives has a type that nobody stated')])
    expect(given(`new Promise<string>((resolve) => { once(resolve) })`)).toEqual([])
  })

  it.each(['swift', 'kotlin'] as const)('%s: a promise that is only told that it is done has no value', (target) => {
    for (const start of [`setTimeout(resolve, 5)`, `setTimeout(() => resolve(), 5)`, `resolve()`]) {
      const { warnings } = transform(page(`const go = async () => { await new Promise((resolve) => { ${start} }); word.set('b') }`, `go()`), { target })
      expect(warnings).toEqual([])
    }
  })

  it('only the write of a signal gives nothing: a `set` of anything else gives its result to the next `then`', () => {
    const src = page('', `send('a').then((v) => box.set(v)).then((n) => word.set(String(n)))`, `async function send(x: string): Promise<string> { return x }\nconst box = { set: (x: string): number => x.length }`)

    expect(transform(src, { target: 'swift' }).code).toContain('.then({ v in return box.set(v) }).then({ n in word = String(n) })')
    expect(transform(src, { target: 'kotlin' }).code).toContain('return@then box.set(v)')
  })
})

describe.skipIf(!isSwiftcAvailable())('async component function compiles (swiftc)', () => {
  it('type-checks', () => {
    const res = validateSwiftWithStubs(transform(SRC, { target: 'swift' }).code)
    expect(res.ok, res.error ?? '').toBe(true)
  })
})

describe.skipIf(!isKotlincAvailable())('async component function compiles (kotlinc)', () => {
  it('type-checks', () => {
    const res = validateKotlin(transform(SRC, { target: 'kotlin' }).code)
    expect(res.ok, res.error ?? '').toBe(true)
  })
})
