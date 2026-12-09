// Hidden-class check for the reactive core (run: `bun run check:link-map` after a build).
//
// 1. Every dependency edge has ONE map, whichever path created it: the first
//    link, an inserted edge after a branch flip, a repeated read after a flip
//    (reuses an edge), a reorder, and an unobserved computed's read.
//    (`%HaveSameMap`, node --allow-natives-syntax.)
// 2. Edges are plain objects (`Object.prototype`), not class instances:
//    V8 keeps a class instance's map only while an instance lives, and a
//    literal's map lives with the code that creates it. With class edges,
//    every rebuilt graph after a full teardown + major GC paid ~2 ms of
//    re-optimization (js-reactivity-benchmark S update1000to1 4.2 vs 2.2 ms,
//    #4715). That timing is checked by the third-party gate, not here: a
//    deopt-trace probe in a small process did not separate the two shapes.
//
// Exit code 1 on any failure. Runs the BUILT lib (`lib/index.js`) with the
// production paths (`NODE_ENV=production` before import; the dev gates are
// live reads in an unbundled lib).
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const LIB = pathToFileURL(process.env.LINK_MAP_LIB ?? join(HERE, '..', 'lib', 'index.js')).href

if (process.argv[2] === 'child-maps') {
  process.env.NODE_ENV = 'production'
  const R = await import(LIB)
  const same = new Function('a', 'b', 'return %HaveSameMap(a, b)')
  const edges = []
  const a = R.signal(1)
  const b = R.signal(2)
  const c = R.signal(0)
  // First link (effect), then a flip inserts an edge, a repeated read after the
  // flip reuses one, and a reorder inserts at the cursor.
  const e = R.effect(() => {
    if (c() % 2) {
      b()
      a()
      b()
    } else {
      a()
      b()
    }
  })
  edges.push(a._sh, b._sh)
  c.set(1)
  for (let l = b._sh; l !== null; l = l.ns) edges.push(l)
  for (let l = a._sh; l !== null; l = l.ns) edges.push(l)
  // An unobserved computed's read.
  const k = R.computed(() => a() + b())
  k()
  for (let l = a._sh; l !== null; l = l.ns) edges.push(l)
  const bad = edges.filter((x) => x == null || !same(x, edges[0])).length
  const notPlain = edges.filter((x) => x != null && Object.getPrototypeOf(x) !== Object.prototype).length
  console.log(JSON.stringify({ edges: edges.length, differentMaps: bad, notPlain }))
  e.dispose()
  process.exit(0)
}

let failed = false
const maps = spawnSync(process.execPath, ['--allow-natives-syntax', fileURLToPath(import.meta.url), 'child-maps'], { encoding: 'utf8' })
if (maps.status !== 0) {
  console.error(maps.stderr)
  failed = true
} else {
  const r = JSON.parse(maps.stdout.trim().split('\n').pop())
  console.log(`edges checked: ${r.edges}, with a different map: ${r.differentMaps}, not plain objects: ${r.notPlain}`)
  if (r.differentMaps !== 0 || r.notPlain !== 0 || r.edges < 6) failed = true
}

if (failed) {
  console.error('[link-map] FAILED: see the header of packages/core/reactivity/scripts/link-map.mjs')
  process.exit(1)
}
console.log('[link-map] ok')
