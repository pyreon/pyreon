/**
 * #5013 review (round 3) — EVERY real wait on the shell path is a flush point.
 *
 * `shellPrefix` (the document head in `@pyreon/server`'s stream mode) goes out
 * at the stream's first flush point. Two waits on the shell path did not flush:
 * an in-tree `lazy()` whose chunk was still loading, and a Promise child. A
 * shell `<main>{header}<LazyThing/></main>` whose chunk took 300 ms held the
 * whole first chunk, the template head with its stylesheets included, for
 * 300 ms; main sent it at once.
 *
 * One test per wait site (controlled promises, no sleeps): the first chunk
 * arrives while the wait is still pending, and holds the prefix (with what the
 * shell registered before the wait) and the shell rendered so far. Then a
 * structural lock: every `await` in the stream render functions is either a
 * recursion into the renderer or a boundary-only wait (an explicit list, with
 * reasons), or is directly preceded by `flushStream()`. A new shell-path wait
 * without a flush fails here.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type ComponentFn, h, lazy, type VNodeChild } from '@pyreon/core'
import { _ssr, _ssrDeferred, _ssrNode, renderToStream } from '../index'

function deferred<T = void>(): { promise: Promise<T>; resolve: (v: T) => void } {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })

  return { promise, resolve }
}

async function rest(reader: ReadableStreamDefaultReader<string>): Promise<string> {
  let out = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return out
    out += value
  }
}

/** A shell that registers a "head" entry before the wait; the prefix renders what was registered by then. */
function withHead(): { Registers: ComponentFn; shellPrefix: () => string } {
  const registered: string[] = []
  const Registers: ComponentFn = () => {
    registered.push('title')
    return h('header', null, 'top')
  }

  return { Registers, shellPrefix: () => `<head>${registered.join(',')}</head>` }
}

describe('every real wait on the shell path is a flush point', () => {
  it('an in-tree lazy() whose chunk is still loading', async () => {
    const chunk = deferred<{ default: ComponentFn }>()
    const Thing = lazy(() => chunk.promise)
    const { Registers, shellPrefix } = withHead()
    const reader = renderToStream(h('main', null, h(Registers, null), h(Thing, null)), { shellPrefix }).pipeThrough(new TextDecoderStream()).getReader()
    const first = (await reader.read()).value as string
    expect(first).toBe('<head>title</head><main><header>top</header>')
    chunk.resolve({ default: () => h('p', null, 'lazy') })
    expect(await rest(reader)).toContain('<p>lazy</p>')
  })

  it('a Promise child', async () => {
    const value = deferred<VNodeChild>()
    const { Registers, shellPrefix } = withHead()
    const reader = renderToStream(h('main', null, h(Registers, null), value.promise as unknown as VNodeChild), {
      shellPrefix,
    }).pipeThrough(new TextDecoderStream()).getReader()
    const first = (await reader.read()).value as string
    expect(first).toBe('<head>title</head><main><header>top</header>')
    value.resolve(h('p', null, 'promised'))
    expect(await rest(reader)).toBe('<p>promised</p></main>')
  })

  it('an async component', async () => {
    const gate = deferred()
    const Slow = (async () => {
      await gate.promise
      return h('p', null, 'slow')
    }) as unknown as ComponentFn
    const { Registers, shellPrefix } = withHead()
    const reader = renderToStream(h('main', null, h(Registers, null), h(Slow, null)), { shellPrefix }).pipeThrough(new TextDecoderStream()).getReader()
    const first = (await reader.read()).value as string
    expect(first).toBe('<head>title</head><main><header>top</header><!--$pas-->')
    gate.resolve()
    expect(await rest(reader)).toContain('<p>slow</p>')
  })

  it.each([
    ['h()', (...holes: VNodeChild[]) => h('main', null, holes[0], h('svg', null, holes[1]))],
    ['compiled', (...holes: VNodeChild[]) => _ssrDeferred(() => _ssr(['<main>', '<svg>', '</svg></main>'], ...holes.map((hole) => _ssrNode(hole))) as never) as never],
  ])('an async component in an element that goes out as one string (%s)', async (_name, page) => {
    const gate = deferred()
    const Slow = (async () => {
      await gate.promise
      return h('path', null)
    }) as unknown as ComponentFn
    const { Registers, shellPrefix } = withHead()
    const reader = renderToStream(page(h(Registers, null), h(Slow, null)), { shellPrefix }).pipeThrough(new TextDecoderStream()).getReader()
    const first = (await reader.read()).value as string
    expect(first).toBe('<head>title</head><main><header>top</header>')
    gate.resolve()
    expect(await rest(reader)).toBe('<svg><!--$pas--><path></path><!--$pae--></svg></main>')
  })

  it('an async hole of a compiled template', async () => {
    const hole = deferred<string>()
    const { Registers, shellPrefix } = withHead()
    const node = _ssrDeferred(() => _ssr(['<main>', '', '</main>'], _ssrNode(h(Registers, null)), hole.promise) as never)
    const reader = renderToStream(node as never, { shellPrefix }).pipeThrough(new TextDecoderStream()).getReader()
    const first = (await reader.read()).value as string
    expect(first).toBe('<head>title</head><main><header>top</header>')
    hole.resolve('<i>late</i>')
    expect(await rest(reader)).toBe('<i>late</i></main>')
  })
})

/**
 * The stream render functions and what each `await` in them may be. Anything
 * else must be preceded by `flushStream()` on the line before.
 *
 * What this cannot catch: a wait that is not an `await` (a `.then` chain whose
 * result the shell does not wait for), an `await` in a function outside this
 * list (add a stream render function here when you add one), and an `await`
 * spread over several lines in a way that puts its expression on the next line.
 */
const STREAM_FUNCTIONS = [
  'streamList',
  'streamVNode',
  'streamComponentNode',
  'streamElementNode',
  'streamElementContent',
  'streamOpenTree',
  'streamNode',
  'bufferComponentRow',
  'inOneString',
  'streamPart',
  'streamSuspenseBoundary',
  'streamPlace',
  'placeInHole',
  'suspenseContent',
  'streamFallback',
]

const RECURSION: Array<[prefix: string, reason: string]> = [
  ['streamNode(', 'recursion: the renderer flushes at the real waits below it'],
  ['streamTree(', 'recursion: a tree that the app has just built'],
  ['streamPart(', 'recursion'],
  ['streamComponentNode(', 'recursion'],
  ['streamElementNode(', 'recursion'],
  ['streamElementContent(', 'recursion: an element\'s content, closed by its caller on a throw'],
  ['streamList(', 'recursion'],
  ['streamVNode(', 'recursion'],
  ['bufferComponentRow(', 'recursion: a <For> component row, into its buffer frame'],
  ['inOneString(', 'recursion: an element that goes out as one string, into its buffer frame'],
  ['streamSuspenseBoundary(', 'recursion: only the fallback is awaited on the shell path'],
  ['streamFallback(', 'recursion: the boundary\'s fallback, in its own position scope'],
  ['_bufferFrameAls.run(', 'recursion inside an ALS frame (a <For> row buffer, an element in one string, a boundary\'s own children)'],
  ['_selectValueAls.run(', 'recursion inside the <select value> frame'],
  ['(ns === undefined ? streamChildren()', 'recursion, optionally inside a namespace frame'],
  ['(p.ns === undefined ? streamNode(', 'recursion, optionally inside a namespace frame'],
]

/**
 * Real waits that never run on the shell path, each tied to the ONE function
 * it may appear in and to a marker comment on the line before it in the
 * source, so the same expression added anywhere else (or without the marker)
 * still fails.
 */
const MARKER = '// shell-wait-scan: boundary-only'

const BOUNDARY_ONLY: Array<[fn: string, prefix: string, reason: string]> = [
  ['suspenseContent', 'raceSuspenseTimeout(', 'the boundary\'s own resolution against its timeout: runs after the shell, or behind the flush of a boundary in place'],
  ['placeInHole', 'Promise.race([content, over]', 'the content of a boundary in a hole: runs behind the place it gave the hole'],
  ['streamPlace', 'untilInDocument(', 'a resolved boundary waiting for its place to land: boundary resolution only'],
]

function functionBody(src: string, name: string): string {
  const start = src.indexOf(`async function ${name}(`)
  expect(start, name).toBeGreaterThan(-1)
  const open = src.indexOf('{\n', src.indexOf(')', start))
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++
    else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1)
  }
  throw new Error(`unterminated ${name}`)
}

describe('structural lock: no shell-path await without a flush', () => {
  const src = readFileSync(join(__dirname, '..', 'index.ts'), 'utf8')

  it('every await in the stream render functions is recursion, a marked boundary-only wait in its own function, or preceded by flushStream()', () => {
    const offenders: string[] = []
    const used = new Set<string>()
    let flushed = 0
    for (const name of STREAM_FUNCTIONS) {
      const lines = functionBody(src, name)
        .split('\n')
        .filter((l) => l.trim() !== '')
      lines.forEach((line, i) => {
        if (line.trim().startsWith('//')) return
        // The previous code line (skipping comments) and the previous raw line.
        let prev = i - 1
        while (prev >= 0 && (lines[prev] as string).trim().startsWith('//')) prev--
        for (const m of line.matchAll(/\bawait\s+/g)) {
          const expr = line.slice((m.index as number) + m[0].length)
          const recursion = RECURSION.find(([prefix]) => expr.startsWith(prefix))
          if (recursion) {
            used.add(recursion[0])
            continue
          }
          const boundary = BOUNDARY_ONLY.find(([fn, prefix]) => fn === name && expr.startsWith(prefix))
          if (boundary && (lines[i - 1] ?? '').trim().startsWith(MARKER)) {
            used.add(boundary[1])
            continue
          }
          if ((lines[prev] ?? '').includes('flushStream()')) {
            flushed++
            continue
          }
          offenders.push(`${name}: ${line.trim()}`)
        }
      })
    }
    expect(offenders).toEqual([])
    // The real waits: lazy chunk, async component, Promise child, async template hole, a boundary in place.
    expect(flushed).toBe(5)
    // No stale entries in the allow-list.
    expect([...RECURSION.map(([p]) => p), ...BOUNDARY_ONLY.map(([, p]) => p)].filter((p) => !used.has(p))).toEqual([])
  })
})
