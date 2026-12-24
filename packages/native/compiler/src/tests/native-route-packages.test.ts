// What a route's code asks of a package that cannot be read. One that is called for what it does can send the user away,
// so it stops the compile. One that is given a caught error reports it, and one whose answer is used says what it says.

import { describe, expect, it } from 'vitest'
import { compileApp, TARGETS, withLoader, withPage, type Files } from './route-app'

const CORE = "import { ErrorBoundary, onMount } from '@pyreon/core'\nimport { effect, watch } from '@pyreon/reactivity'\nimport { useMutation } from '@pyreon/query'"
const TOP = `import auth, { captureException, createAuth, load, requireUser, track, withUser } from '@acme/sdk'\nimport { items } from './api'\nimport { calm, report } from './log'\n${CORE}\nconst client = createAuth()\nconst step = () => 'one'`

const MORE: Files = {
  '/app/api.ts': "export async function items(): Promise<string[]> { const r = await fetch('/items'); if (!r.ok) throw new Error('http'); return r.json() }",
  '/app/log.ts': "import { captureException } from '@acme/sdk'\nexport const report = (e: unknown) => { captureException(e) }\nexport const calm = async () => (await fetch('/items')).json()",
}

const CANNOT_READ = "is called for what it does, and the compiler cannot read the package '@acme/sdk'"

describe('a package that is given a caught error reports it', () => {
  const LOADERS: Record<string, string> = {
    'in a `catch`': 'async () => { try { return await items() } catch (e) { captureException(e); return [] } }',
    'made into another value': 'async () => { try { return await items() } catch (e) { captureException(new Error(String(e))); return [] } }',
    'through a function of the app': 'async () => { try { return await items() } catch (e) { report(e); return [] } }',
    'as a member of it': 'async () => { try { return await items() } catch (e: any) { captureException(e.cause); return [] } }',
    'in a text': 'async () => { try { return await items() } catch (e) { captureException(`failed: ${e}`); return [] } }',
    'in a text that is added up': "async () => { try { return await items() } catch (e) { captureException('failed: ' + e); return [] } }",
    'in an object': 'async () => { try { return await items() } catch (e: any) { captureException({ ...e, at: [e] }); return [] } }',
    'kept in a variable': 'async () => { let last: unknown; try { return await items() } catch (e) { last = e; captureException(last); return [] } }',
    'by a function that `.catch` gets, and a `catch` calls': 'async () => { try { return await items().catch(report) } catch (e) { report(e); return [] } }',
    'as the second function of `.then`': 'async () => { return await items().then((all) => all, (e) => { report(e); return [] }) }',
    'in `.catch`': 'async () => { return await items().catch((e) => { report(e); return [] }) }',
  }
  for (const [label, loader] of Object.entries(LOADERS)) {
    it.each(TARGETS)(`${label} (%s)`, (target) => {
      expect(compileApp(withLoader(loader, TOP), target, MORE)).toMatch(/route "\/admin" `loader` reports an error with `captureException\(…\)` of '@acme\/sdk' \(.*\)\. The compiler cannot read that package, so the error is not reported on iOS\/Android\./)
    })
  }

  it.each(TARGETS)('of an `ErrorBoundary` (%s)', (target) => {
    const shown = '<ErrorBoundary name="page" {...{}} fallback={(e) => { captureException(e); return <Text>x</Text> }}><Text>i</Text></ErrorBoundary>'
    expect(() => compileApp(withPage('', TOP, shown), target, MORE)).not.toThrow()
  })

  it.each(TARGETS)('without the error it can be anything (%s)', (target) => {
    const loader = 'async () => { try { return await calm() } catch { auth.signIn(); return [] } }'
    expect(() => compileApp(withLoader(loader, TOP), target, MORE)).toThrow(CANNOT_READ)
    const NO_ERROR: Record<string, string> = {
      'a name that nothing declares': 'async () => { try { return await calm() } catch { captureException(nobody); return [] } }',
      'a value of the page': "async () => { const at = 'items'; try { return await calm() } catch { captureException(at); return [] } }",
      'a variable that holds itself': 'async () => { let at: any; at = at; try { return await calm() } catch { captureException(at); return [] } }',
      'an error, and a text later': "async () => { let last: unknown; try { return await calm() } catch (e) { last = e; last = 'x'; captureException(last); return [] } }",
    }
    for (const [label, loader] of Object.entries(NO_ERROR)) expect(() => compileApp(withLoader(loader, TOP), target, MORE), label).toThrow(CANNOT_READ)
    // A function that is also given to something else can be called with anything.
    const given = 'async () => { [1].forEach(report); try { return await items() } catch (e) { report(e); return [] } }'
    expect(() => compileApp(withLoader(given, TOP), target, MORE)).toThrow(CANNOT_READ)
    // A function that is also called with something else.
    const both = "async () => { report('start'); try { return await items() } catch (e) { report(e); return [] } }"
    expect(() => compileApp(withLoader(both, TOP), target, MORE)).toThrow(CANNOT_READ)
  })
})

describe('what runs after the page is there does not decide who sees it', () => {
  const LATER: Record<string, string> = {
    '`onMount`': "onMount(() => { track('page') })",
    '`effect`': "effect(() => { track('page') })",
    '`watch`': "watch(() => 1, () => { track('page') })",
    'the callbacks of a mutation': "const save = useMutation(() => ({ mutationFn: async () => 1, onError: (e: Error) => { captureException(e) }, onSuccess: () => { track('saved') } }))",
  }
  for (const [label, statement] of Object.entries(LATER)) {
    it.each(TARGETS)(`${label} (%s)`, (target) => {
      expect(() => compileApp(withPage(statement, TOP), target, MORE)).not.toThrow()
    })
  }

  it.each(TARGETS)('a statement of the page does, and the message says where to put a report (%s)', (target) => {
    expect(() => compileApp(withPage("track('page')", TOP), target, MORE)).toThrow(/cannot read the package '@acme\/sdk'.*If it only reports, call it in `onMount`\. If it decides who sees the page, write that as the route's guard/)
  })
})

describe('a loader that a package gives, or a call for what it does', () => {
  const STOPS: Record<string, readonly [loader: string, why: string]> = {
    'the function of a package': ['requireUser', "it is a function of the package '@acme/sdk', which the compiler cannot read"],
    'a loader in one': ['withUser(async () => 1)', "it is a function of the package '@acme/sdk', which the compiler cannot read"],
    'a member of a client': ['async () => { client.require(); return 1 }', CANNOT_READ],
    'in `Promise.all`': ['async () => { await Promise.all([requireUser()]); return 1 }', CANNOT_READ],
    'before `.then`': ['async () => { await requireUser().then(() => 1); return 2 }', CANNOT_READ],
    'given files that only the bundler knows': ["() => load({ steps: import.meta.glob('./steps/*.ts') })", 'cannot be read: only the bundler knows its modules'],
    'given a file that only the running app knows': ['() => load([import(`./steps/${step()}`)])', 'it names a module that is only known at run time'],
  }
  for (const [label, [loader, why]] of Object.entries(STOPS)) {
    it.each(TARGETS)(`stops: ${label} (%s)`, (target) => {
      expect(() => compileApp(withLoader(loader, TOP), target, MORE)).toThrow(why)
    })
  }

  it.each(TARGETS)('one whose answer is used compiles, and says that the page opens (%s)', (target) => {
    for (const loader of ['async () => { const user = await requireUser(); return user }', 'async () => { const [user] = await Promise.all([requireUser()]); return user }', '() => requireUser().then((user) => user)']) {
      expect(compileApp(withLoader(loader, TOP), target, MORE), loader).toMatch(/`loader` calls `requireUser\(…\)` of '@acme\/sdk', which the compiler cannot read, and a native page opens whatever its loader does\. If the call decides who sees the page, guard the route/)
    }
  })
})
