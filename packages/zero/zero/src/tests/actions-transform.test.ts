import { actionId, transformServerActions } from '../actions-transform'
import { _resetActions } from '../internal'
import { defineAction } from '../actions'

const SRC = `import { defineAction as da } from '@pyreon/zero/actions'
import * as A from '@pyreon/zero/actions'
import { db } from './db'
import { keep } from './keep'

export const createPost = da<{ id: number }>(async (ctx) => {
  return db.save(ctx.json)
})
const deletePost = A.defineAction(async () => db.remove())
export default da(async () => 'd')
export const list = [da(async () => 1), da(async () => 2)]
keep(deletePost)
`

describe('transformServerActions', () => {
  it('declared secrets stay on the server: the client stub carries only the id', () => {
    const src = `import { defineAction } from '@pyreon/zero/actions'
export const signUp = defineAction(async () => 1, { secrets: ['password'] })
`
    const id = actionId('src/a.ts', 'signUp')
    expect(transformServerActions(src, 'a.ts', 'src/a.ts', true)).toContain(
      `__zeroDefineActionWithId("${id}", async () => 1, { secrets: ['password'] })`,
    )
    const client = transformServerActions(src, 'a.ts', 'src/a.ts', false)
    expect(client).toContain(`__zeroActionStub("${id}")`)
    expect(client).not.toContain('password')
  })

  it('returns null for modules without actions', () => {
    expect(transformServerActions('export const x = 1', 'a.ts', 'a.ts', false)).toBeNull()
  })

  it('SERVER: keeps handlers and injects the deterministic id', () => {
    const out = transformServerActions(SRC, 'a.ts', 'src/a.ts', true)!
    expect(out).toContain(`__zeroDefineActionWithId<{ id: number }>("${actionId('src/a.ts', 'createPost')}", async (ctx)`)
    expect(out).toContain(`__zeroDefineActionWithId("${actionId('src/a.ts', 'deletePost')}", async () => db.remove())`)
    expect(out).toContain(`"${actionId('src/a.ts', 'default')}"`)
    expect(out).toContain(`"${actionId('src/a.ts', '$3')}"`)
    expect(out).toContain(`"${actionId('src/a.ts', '$4')}"`)
    expect(out).toContain("import { db } from './db'")
  })

  it('CLIENT: replaces handlers with stubs and prunes handler-only imports', () => {
    const out = transformServerActions(SRC, 'a.ts', 'src/a.ts', false)!
    expect(out).toContain(`__zeroActionStub<{ id: number }>("${actionId('src/a.ts', 'createPost')}")`)
    expect(out).not.toContain('db.save')
    expect(out).not.toContain('db.remove')
    expect(out).not.toContain("from './db'")
    // A binding still referenced outside a handler keeps its import.
    expect(out).toContain("import { keep } from './keep'")
  })

  it('imports the rewrite helpers from the internal subpath, never a public entry', () => {
    expect(transformServerActions(SRC, 'a.ts', 'src/a.ts', true)!).toMatch(
      /^import \{ _defineActionWithId as __zeroDefineActionWithId \} from "@pyreon\/zero\/internal";/,
    )
    expect(transformServerActions(SRC, 'a.ts', 'src/a.ts', false)!).toMatch(
      /^import \{ _actionStub as __zeroActionStub \} from "@pyreon\/zero\/internal";/,
    )
  })

  it('client and server derive identical ids', () => {
    const idsOf = (s: string) => s.match(/action_[0-9a-f]{24}/g)
    expect(idsOf(transformServerActions(SRC, 'a.ts', 'src/a.ts', false)!)).toEqual(
      idsOf(transformServerActions(SRC, 'a.ts', 'src/a.ts', true)!),
    )
  })

  it('preserves every line break (stack traces / sourcemaps stay aligned)', () => {
    const lines = SRC.split('\n').length
    expect(transformServerActions(SRC, 'a.ts', 'src/a.ts', false)!.split('\n').length).toBe(lines)
    expect(transformServerActions(SRC, 'a.ts', 'src/a.ts', true)!.split('\n').length).toBe(lines)
  })

  // What the server calls is the first argument, wherever it stands: a bracket
  // in a comment is not the one of the call.
  it.each([
    ['a comment with a bracket before the arguments', 'defineAction /* (old) */ (async () => 1)'],
    ['a line comment with a bracket', 'defineAction // (old)\n(async () => 1)'],
    ['a comment behind the bracket', 'defineAction(/* saves, then */ async () => 1)'],
    ['a line comment behind the bracket', 'defineAction(\n  // saves (all)\n  async () => 1,\n)'],
    ['a handler in parentheses', 'defineAction((async () => 1))'],
    ['a call through the namespace', 'A\n  .defineAction /* (old) */ (async () => 1)'],
  ])('SERVER: the call receives the id and its handler, with %s', async (_, call) => {
    const code = `import { defineAction } from '@pyreon/zero/actions'
import * as A from '@pyreon/zero/actions'
const save = ${call}
`
    const out = transformServerActions(code, 'a.js', 'src/a.js', true)!
    expect(out.split('\n')).toHaveLength(code.split('\n').length)
    const body = out.replace(/^import .*?;/, '').replaceAll(/^import .*$/gm, '')
    const run = new Function('__zeroDefineActionWithId', `${body}\nreturn save`)
    const [id, handler, ...rest] = run((...args: unknown[]) => args)
    expect(id).toBe(actionId('src/a.js', 'save'))
    expect(await handler()).toBe(1)
    expect(rest).toEqual([])
  })

  it('SERVER: type arguments stay where they are', () => {
    const code = `import { defineAction } from '@pyreon/zero/actions'
export const save = defineAction /* (old) */ <(id: number) => void>(async () => 1)
`
    expect(transformServerActions(code, 'a.ts', 'src/a.ts', true)!).toContain(
      `__zeroDefineActionWithId /* (old) */ <(id: number) => void>("${actionId('src/a.ts', 'save')}", async () => 1)`,
    )
  })

  it('ids differ by module path and by binding', () => {
    expect(actionId('src/a.ts', 'x')).not.toBe(actionId('src/b.ts', 'x'))
    expect(actionId('src/a.ts', 'x')).not.toBe(actionId('src/a.ts', 'y'))
  })
})

describe('defineAction without the plugin', () => {
  const g = globalThis as { window?: unknown }
  afterEach(() => {
    delete g.window
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    _resetActions()
  })

  it('throws in a production browser (its id could never match the server)', () => {
    g.window = {}
    vi.stubEnv('NODE_ENV', 'production')
    expect(() => defineAction(async () => 1)).toThrow(/\[Pyreon\] defineAction\(\) ran in the browser without zero's Vite plugin/)
  })

  it('warns once in a development browser', () => {
    g.window = {}
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    defineAction(async () => 1)
    defineAction(async () => 2)
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('works silently on the server (tests, scripts)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(defineAction(async () => 1).actionId).toMatch(/^action_/)
    expect(warn).not.toHaveBeenCalled()
  })
})

describe('collectActionIds (the build-time manifest)', () => {
  it('yields exactly the ids the transform bakes in', async () => {
    const { collectActionIds } = await import('../actions-transform')
    const src = `import { defineAction } from '@pyreon/zero/actions'
export const a = defineAction(async () => 1)
export default defineAction(async () => 2)
defineAction(async () => 3)
`
    const ids = collectActionIds(src, 'x.ts', 'src/x.ts')
    const server = transformServerActions(src, 'x.ts', 'src/x.ts', true) ?? ''
    const baked = [...server.matchAll(/"(action_[0-9a-f]{24})"/g)].map((m) => m[1])
    expect(ids).toEqual(baked)
    expect(ids).toEqual([actionId('src/x.ts', 'a'), actionId('src/x.ts', 'default'), actionId('src/x.ts', '$2')])
    expect(collectActionIds('export const x = 1', 'y.ts', 'src/y.ts')).toEqual([])
  })
})
