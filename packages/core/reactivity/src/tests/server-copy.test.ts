/** A process holds one copy of the server renderer: see `_registerServerCopy` and `_setServerGlobal`. */
import { _keepServerGlobal, _registerServerCopy, _resetSentinel, _setServerGlobal, allowSecondCopyOfRegistered, registerSingleton, withSilent } from '../singleton-sentinel'

const PKG = '@pyreon/runtime-server'
const ONE = 'file:///app/one/server.js'
const TWO = 'file:///app/two/server.js'
const KEY = '__PYREON_TEST_SERVER_GLOBAL__'
const host = globalThis as Record<string, unknown>
const register = (location: string | undefined) => _registerServerCopy(PKG, '1.0.0', location as string)
const REFUSED = /A second copy of @pyreon\/runtime-server was loaded[^]*whatever PYREON_SINGLE_INSTANCE says[^]*a process of its own/

beforeEach(() => {
  _resetSentinel()
  vi.stubEnv('PYREON_SINGLE_INSTANCE', undefined)
  vi.stubEnv('NODE_ENV', 'production')
})

afterEach(() => {
  _resetSentinel()
  delete host[KEY]
  vi.unstubAllEnvs()
})

describe.each([undefined, 'warn', 'silent'])('PYREON_SINGLE_INSTANCE=%s', (check) => {
  it.each([
    ['production', 'another location', ONE, TWO, false],
    ['production', 'the same location', ONE, ONE, false],
    ['production', 'no location', undefined, undefined, false],
    [undefined, 'another location', ONE, TWO, false],
    [undefined, 'the same location', ONE, ONE, true],
    [undefined, 'no location', undefined, undefined, false],
    ['development', 'the same location', ONE, `${ONE}?t=1`, true],
    ['development', 'no location', undefined, undefined, true],
    ['test', 'the same location', ONE, ONE, true],
  ])('NODE_ENV=%s, a second copy from %s', (mode, _where, first, second, loads) => {
    vi.stubEnv('NODE_ENV', mode)
    vi.stubEnv('PYREON_SINGLE_INSTANCE', check)
    register(first)
    if (loads) expect(() => register(second)).not.toThrow()
    else expect(() => register(second)).toThrow(REFUSED)
  })
})

it('development: another location follows the variable, as for every package', () => {
  vi.stubEnv('NODE_ENV', 'development')
  register(ONE)
  expect(() => register(TWO)).toThrow(/Multiple instances/)
  vi.stubEnv('PYREON_SINGLE_INSTANCE', 'silent')
  expect(() => register(TWO)).not.toThrow()
})

it('refuses to load after an older version, and says where both are', () => {
  registerSingleton(PKG, '0.59.1', ONE)
  expect(() => register(TWO)).toThrow(`  ${ONE} (v0.59.1)\n  ${TWO} (v1.0.0)\n`)
})

it('the copy that a build tool expects loads', async () => {
  register(ONE)
  allowSecondCopyOfRegistered({ rebind: true })
  register(TWO)
  // The next build of the same process.
  allowSecondCopyOfRegistered({ rebind: true })
  register(TWO)
  expect(() => register('file:///app/three/server.js')).toThrow(REFUSED)
  await withSilent(() => register('file:///app/three/server.js'))
})

describe('a global of the server', () => {
  it.each([
    [false, REFUSED],
    [true, /read only|readonly/],
  ])('an older version cannot take it over, an allowed copy can (hot: %s)', (isHot, error) => {
    registerSingleton(PKG, '1.0.0', ONE)
    _setServerGlobal(PKG, KEY, 1, isHot)
    expect(() => {
      host[KEY] = 2
    }).toThrow(error)
    expect(host[KEY]).toBe(1)
    _setServerGlobal(PKG, KEY, 3, isHot)
    expect(host[KEY]).toBe(3)
  })

  it.each(['development', 'test'])('NODE_ENV=%s: anyone can set it', (mode) => {
    vi.stubEnv('NODE_ENV', mode)
    _setServerGlobal(PKG, KEY, 1)
    host[KEY] = 2
    expect(host[KEY]).toBe(2)
  })
})

describe('a name that another package sets for the renderer', () => {
  const start = (location: string): void => {
    register(location)
    _keepServerGlobal(KEY)
  }

  it.each(['before', 'after'])('stays with the first server, whose package sets it %s its renderer', (when) => {
    if (when === 'before') host[KEY] = 'one'
    start(ONE)
    if (when === 'after') host[KEY] = 'one'
    host[KEY] = 'two'
    expect(() => start(TWO)).toThrow(REFUSED)
    expect(host[KEY]).toBe('one')
    // Nothing of the refused one is left for a copy that is allowed later.
    allowSecondCopyOfRegistered({ rebind: true })
    start('file:///app/three/server.js')
    expect(host[KEY]).toBe('one')
  })

  it.each(['before', 'after'])('goes to an allowed copy, whose package sets it %s its renderer', (when) => {
    start(ONE)
    host[KEY] = 'one'
    allowSecondCopyOfRegistered({ rebind: true })
    if (when === 'before') host[KEY] = 'two'
    start(TWO)
    if (when === 'after') host[KEY] = 'two'
    expect(host[KEY]).toBe('two')
  })

  it('is a plain value in development', () => {
    vi.stubEnv('NODE_ENV', 'development')
    start(ONE)
    host[KEY] = 1
    host[KEY] = 2
    expect(host[KEY]).toBe(2)
  })
})
