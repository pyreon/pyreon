import { popContext, pushContext } from '../context'
import { _entered } from '../place-count'
import {
  _inStillIsland,
  _IslandIds,
  _nextIslandIdPrefix,
  _Page,
  _renderFrame,
  _requestIdFrame,
  _resetIdCounter,
  _runsInBrowser,
  createUniqueId,
} from '../unique-id'

describe('createUniqueId — scopes', () => {
  beforeEach(() => _resetIdCounter())

  it('counts from 1 in the default scope and restarts after a reset', () => {
    expect([createUniqueId(), createUniqueId()]).toEqual(['pyreon-1', 'pyreon-2'])
    _resetIdCounter()
    expect(createUniqueId()).toBe('pyreon-1')
  })

  it('a request scope counts on its own, whatever the default scope holds', () => {
    createUniqueId()
    createUniqueId()
    pushContext(_requestIdFrame())
    try {
      expect([createUniqueId(), createUniqueId()]).toEqual(['pyreon-1', 'pyreon-2'])
    } finally {
      popContext()
    }
    // The default scope was not touched by the request scope.
    expect(createUniqueId()).toBe('pyreon-3')
  })

  it('every request frame is a fresh scope', () => {
    const run = () => {
      pushContext(_requestIdFrame())
      try {
        return createUniqueId()
      } finally {
        popContext()
      }
    }
    expect(run()).toBe('pyreon-1')
    expect(run()).toBe('pyreon-1')
  })

  it('island prefixes are handed out in order and nest under the scope they are taken from', () => {
    expect([_nextIslandIdPrefix('A'), _nextIslandIdPrefix('A')]).toEqual(['pyreon-i1-', 'pyreon-i2-'])
    // A reset restarts the island ordinals too.
    _resetIdCounter()
    expect(_nextIslandIdPrefix('A')).toBe('pyreon-i1-')
  })

  it('_IslandIds gives its subtree a namespace of its own, with nested islands nested in it', () => {
    const subtree = _IslandIds({ prefix: 'pyreon-i4-', children: 'x' })
    try {
      expect(subtree).toBe('x')
      expect(createUniqueId()).toBe('pyreon-i4-1')
      expect(createUniqueId()).toBe('pyreon-i4-2')
      expect(_nextIslandIdPrefix('A')).toBe('pyreon-i4-i1-')
    } finally {
      popContext()
    }
    // Back in the default scope the namespace is gone.
    expect(createUniqueId()).toBe('pyreon-1')
  })

  it('a page hears the names of the islands in it, also of those inside another', () => {
    const shown = new Set<string>()
    _Page({ islandsOnly: false, shown })
    _nextIslandIdPrefix('Outer')
    _IslandIds({ prefix: 'pyreon-i1-' })
    _nextIslandIdPrefix('Inner')
    popContext()
    popContext()
    popContext()
    _nextIslandIdPrefix('Elsewhere')

    expect([...shown]).toEqual(['Outer', 'Inner'])
  })

  it('_IslandIds with no children renders nothing', () => {
    try {
      expect(_IslandIds({ prefix: 'pyreon-i5-' })).toBeNull()
    } finally {
      popContext()
    }
  })

  it('_inStillIsland: only under an island marked still', () => {
    expect(_inStillIsland()).toBe(false)
    _IslandIds({ prefix: 'pyreon-i6-', still: true })
    expect(_inStillIsland()).toBe(true)
    popContext()
    _IslandIds({ prefix: 'pyreon-i7-' })
    expect(_inStillIsland()).toBe(false)
    popContext()
    // A page that runs only its islands runs them.
    _Page({ islandsOnly: true })
    expect(_inStillIsland()).toBe(false)
    popContext()
    popContext()
  })
})

it('the root of a page on the server does not move the count of components, which the browser makes without it', () => {
  expect(_entered(_Page, 0)).toBe(0)
  expect(_entered(_Page, 3)).toBe(3)
})

describe('_runsInBrowser: does the browser run what renders now', () => {
  /** What it says inside `islands`, one in the other, from the outermost. */
  function inside(islandsOnly: boolean, ...islands: Array<'hydrates' | 'never'>): boolean {
    pushContext(_requestIdFrame())
    _Page({ islandsOnly })
    // As `island()` does: an island inside one the browser does not run is still too.
    for (const island of islands) _IslandIds({ prefix: 'x', still: island === 'never' || _inStillIsland() })
    try {
      return _runsInBrowser()
    } finally {
      for (let i = 0; i < islands.length + 3; i++) popContext() // `_Page` provides twice.
    }
  }

  it.each<[string, islandsOnly: boolean, islands: Array<'hydrates' | 'never'>, runs: boolean]>([
    ['a page', false, [], true],
    ['an island on it', false, ['hydrates'], true],
    ["a `hydrate: 'never'` island", false, ['never'], false],
    ['an island inside a never island', false, ['never', 'hydrates'], false],
    ['a never island inside an island', false, ['hydrates', 'never'], false],
    ['a page that loads only islands', true, [], false],
    ['an island on that page', true, ['hydrates'], true],
    ['an island inside that island', true, ['hydrates', 'hydrates'], true],
    ['a never island on that page', true, ['never'], false],
    ['an island inside a never island on that page', true, ['never', 'hydrates'], false],
  ])('%s', (_name, islandsOnly, islands, runs) => {
    expect(inside(islandsOnly, ...islands)).toBe(runs)
  })

  it('only the page counts, not another render of the request', () => {
    // No request, then a request before its page: a loader.
    expect(_runsInBrowser()).toBe(false)
    pushContext(_requestIdFrame())
    expect(_runsInBrowser()).toBe(false)
    _Page({ islandsOnly: false })
    expect(_runsInBrowser()).toBe(true)
    // A render that a component of the page starts, and an island in it.
    pushContext(_renderFrame())
    expect(_runsInBrowser()).toBe(false)
    _IslandIds({ prefix: 'x' })
    expect(_runsInBrowser()).toBe(false)
    popContext()
    popContext()
    expect(_runsInBrowser()).toBe(true)
    for (let i = 0; i < 3; i++) popContext()
    expect(_runsInBrowser()).toBe(false)
  })

  it('the page counts its ids from 1, whatever rendered before it in the request', () => {
    pushContext(_requestIdFrame())
    createUniqueId() // An e-mail a loader rendered.
    _Page({ islandsOnly: false })
    expect(createUniqueId()).toBe('pyreon-1')
    for (let i = 0; i < 3; i++) popContext()
  })
})
