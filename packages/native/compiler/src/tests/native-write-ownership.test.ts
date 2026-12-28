// A write through a property or an element lowers silently only where the written local provably owns what it
// writes (`value-alias.ts`); every other one is named. The cells are GENERATED, so the next gap is found here and not
// by a reviewer:
//
//   write shape:  `r.n = 5` · `r.inner.n = 5` · `r[0] = 5` · `r[0].n = 5` · `r.items.push(5)` · `r.items.reverse()` · `r.n++` · `m.set(k, v)` ·
//                 `s.add(v)` (a Map / Set: statement and closure positions)
//   position:     a statement · an initialiser · an argument · a ternary branch · an expression-bodied closure · a
//                 block-bodied closure · a built-in's callback run during the call (`forEach` block, `map` expression)
//                 (an assignment is a statement, so it takes the statement and block positions only)
//   obtained:     a fresh literal · a parameter · a call's result · another local · an array's element · a spread copy
//                 · a module `const` · a module `let` · a loop variable
//   read after:   through the root · a copy of the root taken before · the written container taken before · the root
//                 stored in an array before · passed through a function before · read in a closure made before · the
//                 root bound after the write · a copy taken in the same loop
//
// Each cell is compiled on its own; a cell the build WARNS about by one of its own names is excused. Every other cell
// runs as JavaScript and through PMTC with the real swiftc / kotlinc, together in one program, and must give the web's
// result. The cells that are proven (a fresh literal, read through the root or a closure) must not be warned away.
import { describe, expect, it } from 'vitest'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'

interface Shape {
  readonly id: string
  /** The TypeScript type of the root, and a fresh literal of it. */
  readonly type: string
  readonly literal: string
  /** The write, on root `r`. */
  readonly write: (r: string) => string
  /** The written slot read through an expression `x` of the root's type. */
  readonly slot: (x: string) => string
  /** The container the write changes, as an expression on `r`. */
  readonly container: (r: string) => string
  /** The written slot read through an expression `c` of the container's type. */
  readonly slotOfContainer: (c: string) => string
  /** A `Map` / `Set`: its write returns the collection itself, so it is crossed with the discarding positions only. */
  readonly collection?: true
  /** Its write returns the array itself (no string of it is a cell's result): crossed with the discarding positions only. */
  readonly discardingOnly?: true
}

const SHAPES: readonly Shape[] = [
  {
    id: 'prop',
    type: '{ n: number }',
    literal: '{ n: 0 }',
    write: (r) => `${r}.n = 5`,
    slot: (x) => `${x}.n`,
    container: (r) => r,
    slotOfContainer: (c) => `${c}.n`,
  },
  {
    id: 'nested',
    type: '{ inner: { n: number } }',
    literal: '{ inner: { n: 0 } }',
    write: (r) => `${r}.inner.n = 5`,
    slot: (x) => `${x}.inner.n`,
    container: (r) => `${r}.inner`,
    slotOfContainer: (c) => `${c}.n`,
  },
  {
    id: 'elem',
    type: 'number[]',
    literal: '[0, 1]',
    write: (r) => `${r}[0] = 5`,
    slot: (x) => `${x}[0]`,
    container: (r) => r,
    slotOfContainer: (c) => `${c}[0]`,
  },
  {
    id: 'elem_prop',
    type: '{ n: number }[]',
    literal: '[{ n: 0 }]',
    write: (r) => `${r}[0].n = 5`,
    slot: (x) => `${x}[0].n`,
    container: (r) => `${r}[0]`,
    slotOfContainer: (c) => `${c}.n`,
  },
  {
    id: 'push',
    type: '{ items: number[] }',
    literal: '{ items: [1] }',
    write: (r) => `${r}.items.push(5)`,
    slot: (x) => `${x}.items.length`,
    container: (r) => `${r}.items`,
    slotOfContainer: (c) => `${c}.length`,
  },
  {
    // An in-place method whose result is the array itself (#5160): changed in place, given back as the array.
    id: 'reverse',
    type: '{ items: number[] }',
    literal: '{ items: [1, 2] }',
    write: (r) => `${r}.items.reverse()`,
    slot: (x) => `${x}.items[0]`,
    container: (r) => `${r}.items`,
    slotOfContainer: (c) => `${c}[0]`,
    discardingOnly: true,
  },
  {
    id: 'update',
    type: '{ n: number }',
    literal: '{ n: 0 }',
    write: (r) => `${r}.n++`,
    slot: (x) => `${x}.n`,
    container: (r) => r,
    slotOfContainer: (c) => `${c}.n`,
  },
  {
    id: 'map_set',
    type: 'Map<string, number>',
    literal: 'new Map<string, number>()',
    write: (r) => `${r}.set('a', 5)`,
    slot: (x) => `${x}.size`,
    container: (r) => r,
    slotOfContainer: (c) => `${c}.size`,
    collection: true,
  },
  {
    id: 'set_add',
    type: 'Set<number>',
    literal: 'new Set<number>()',
    write: (r) => `${r}.add(5)`,
    slot: (x) => `${x}.size`,
    container: (r) => r,
    slotOfContainer: (c) => `${c}.size`,
    collection: true,
  },
]

interface Obtained {
  readonly id: string
  /** Declarations the cell needs at module scope (`k` keeps names apart). */
  readonly decls: (k: number, s: Shape) => string
  /** The helper's parameter list, and the arguments a case passes. */
  readonly params: (s: Shape) => string
  readonly args: (s: Shape) => string
  /** Statements binding `r` (empty when `r` is the parameter). */
  readonly bind: (k: number, s: Shape) => string
  /** Crossed with the `Map` / `Set` shapes only: where the check must learn the receiver is a collection (#5172). */
  readonly collectionOnly?: true
  /** A fresh value like a literal: its writes are proven. */
  readonly freshLike?: true
}

const OBTAINED: readonly Obtained[] = [
  { id: 'fresh', decls: () => '', params: () => '', args: () => '', bind: (k, s) => `const r${k} = ${s.literal}` },
  { id: 'param', decls: () => '', params: (s) => `r: ${s.type}`, args: (s) => s.literal, bind: () => '' },
  {
    id: 'call',
    decls: (k, s) => `function mk${k}(): ${s.type} { return ${s.literal} }`,
    params: () => '',
    args: () => '',
    bind: (k) => `const r${k} = mk${k}()`,
  },
  { id: 'alias', decls: () => '', params: () => '', args: () => '', bind: (k, s) => `const src${k} = ${s.literal}; const r${k} = src${k}` },
  { id: 'element', decls: () => '', params: () => '', args: () => '', bind: (k, s) => `const arr${k} = [${s.literal}]; const r${k} = arr${k}[0]` },
  {
    id: 'spread',
    decls: () => '',
    params: () => '',
    args: () => '',
    bind: (k, s) => `const src${k} = ${s.literal}; const r${k} = ${s.literal.startsWith('[') ? `[...src${k}]` : `{ ...src${k} }`}`,
  },
  // A module binding: the body does not declare it, so the body cannot see who else holds it (a struct VALUE on iOS).
  { id: 'module_const', decls: (k, s) => `const r${k}: ${s.type} = ${s.literal}`, params: () => '', args: () => '', bind: () => '' },
  { id: 'module_let', decls: (k, s) => `let r${k}: ${s.type} = ${s.literal}`, params: () => '', args: () => '', bind: () => '' },
  // A `Map` / `Set` known only through inference, which the ownership check must follow like the emitter (#5172): a
  // helper with no return type, a ternary of fresh values or of other locals, a field of a typed parameter, and a
  // destructured one.
  {
    id: 'call_inferred',
    decls: (k, s) => `function mk${k}() { return ${s.literal} }`,
    params: () => '',
    args: () => '',
    bind: (k) => `const r${k} = mk${k}()`,
    collectionOnly: true,
    // `mk` returns a new collection on every path, so its call is the only copy (#5340).
    freshLike: true,
  },
  {
    id: 'ternary_fresh',
    decls: () => '',
    params: () => '',
    args: () => '',
    bind: (k, s) => `const r${k} = [${k}].length > 0 ? ${s.literal} : ${s.literal}`,
    collectionOnly: true,
    freshLike: true,
  },
  {
    id: 'ternary_alias',
    decls: () => '',
    params: () => '',
    args: () => '',
    bind: (k, s) => `const a${k} = ${s.literal}; const b${k} = ${s.literal}; const r${k} = [${k}].length > 0 ? a${k} : b${k}`,
    collectionOnly: true,
  },
  {
    id: 'field',
    decls: (k, s) => `interface Box${k} { r${k}: ${s.type} }`,
    params: () => 'box: Box',
    args: (s) => `{ rK: ${s.literal} }`,
    bind: (k) => `const r${k} = box.r${k}`,
    collectionOnly: true,
  },
  {
    id: 'destructured',
    decls: (k, s) => `interface Box${k} { r${k}: ${s.type} }`,
    params: () => 'box: Box',
    args: (s) => `{ rK: ${s.literal} }`,
    bind: (k) => `const { r${k} } = box`,
    collectionOnly: true,
  },
]

/**
 * Where the write sits. An assignment is a statement in PMTC (statement, or a block-bodied closure); an update or a
 * mutating call is an expression and is crossed with every position: the `var` decision and the ownership check
 * read one list of writes, so no position may be lowered without being judged.
 */
interface Position {
  readonly id: string
  readonly expressionOnly: boolean
  readonly place: (k: number, write: string) => string
}

const POSITIONS: readonly Position[] = [
  { id: 'statement', expressionOnly: false, place: (_k, w) => w },
  { id: 'initialiser', expressionOnly: true, place: (k, w) => `const v${k} = ${w}; String(v${k})` },
  { id: 'argument', expressionOnly: true, place: (_k, w) => `String(${w})` },
  { id: 'ternary', expressionOnly: true, place: (k, w) => `[${k}].length > 0 ? ${w} : 0` },
  { id: 'expr_closure', expressionOnly: true, place: (k, w) => `const w${k} = () => ${w}; w${k}()` },
  { id: 'block_closure', expressionOnly: false, place: (k, w) => `const w${k} = () => { ${w} }; w${k}()` },
  // A callback a built-in runs during the call (`forEach`, `map`, …): its writes happen there, once per element.
  { id: 'sync_block', expressionOnly: false, place: (k, w) => `[${k}, ${k + 1}].forEach((e${k}) => { ${w} })` },
  { id: 'sync_expr', expressionOnly: true, place: (k, w) => `[${k}].map((e${k}) => ${w})` },
]

/** The shapes whose write is an expression (`r.n++`, `r.items.push(5)`). */
const EXPRESSION_SHAPES = new Set(['push', 'reverse', 'update', 'map_set', 'set_add'])
/** The positions a collection write is crossed with (its result, the collection, is discarded there). */
/** A closure that may run later: a binding taken after it is not proven to see its write. */
const DEFERRED_POSITIONS = new Set(['expr_closure', 'block_closure'])
const DISCARDING_POSITIONS = new Set(['statement', 'expr_closure', 'block_closure', 'sync_block', 'sync_expr'])

interface ReadAfter {
  readonly id: string
  /** Statements before the write, the write's own position, and the result read after it. */
  readonly before: (k: number, r: string, s: Shape) => string
  readonly result: (k: number, r: string, s: Shape) => string
  readonly decls?: (k: number, s: Shape) => string
  /** Statements after the write, before the result. */
  readonly after?: (k: number, r: string) => string
}

const READS: readonly ReadAfter[] = [
  { id: 'root', before: () => '', result: (_k, r, s) => s.slot(r) },
  { id: 'copy', before: (k, r) => `const c${k} = ${r}`, result: (k, _r, s) => s.slot(`c${k}`) },
  { id: 'container', before: (k, r, s) => `const c${k} = ${s.container(r)}`, result: (k, _r, s) => s.slotOfContainer(`c${k}`) },
  { id: 'stored', before: (k, r) => `const box${k} = [${r}]`, result: (k, _r, s) => s.slot(`box${k}[0]`) },
  {
    id: 'passed',
    decls: (k, s) => `function keep${k}(x: ${s.type}): ${s.type} { return x }`,
    before: (k, r) => `const c${k} = keep${k}(${r})`,
    result: (k, _r, s) => s.slot(`c${k}`),
  },
  { id: 'closure', before: (k, r, s) => `const get${k} = () => ${s.slot(r)}`, result: (k) => `get${k}()` },
  // Bound after the write (`…; return byId`): the write is done by then, unless it sits in a closure that may run later.
  { id: 'after', before: () => '', after: (k, r) => `const c${k} = ${r}`, result: (k, _r, s) => s.slot(`c${k}`) },
]

interface Cell {
  readonly name: string
  readonly source: string
  readonly own: readonly string[]
  readonly proven: boolean
  /** A fresh literal written as proven: never warned (a spread copy's slots may have no inferred type). */
  readonly fresh?: boolean
}

/** The reads after a module collection's write that use it only in place, so the file never hands it on. */
const MODULE_IN_PLACE_READS = new Set(['root', 'closure'])

let k = 0
const CELLS: Cell[] = []

for (const s of SHAPES) {
  for (const pos of POSITIONS) {
  if (pos.expressionOnly && !EXPRESSION_SHAPES.has(s.id)) continue
  if ((s.collection === true || s.discardingOnly === true) && !DISCARDING_POSITIONS.has(pos.id)) continue
  for (const o of OBTAINED) {
    // A spread copies an object or an array, not a `Map` / `Set`.
    if (s.collection === true && o.id === 'spread') continue
    if (o.collectionOnly === true && s.collection !== true) continue
    for (const rd of READS) {
      const r = o.id === 'param' ? 'r' : `r${k}`
      const name = `c_own_${s.id}_${pos.id}_${o.id}_${rd.id}`
      // A helper that returns a new `Map` / `Set` on every path gives its only copy, annotated or not (#5340).
      const freshLike = o.freshLike === true || (o.id === 'call' && s.collection === true)
      // A module `Map` / `Set` written itself: proven while the file never hands it on as a value (#5340).
      const moduleCollection = s.collection === true && o.id.startsWith('module_')
      const decls = [o.decls(k, s), rd.decls?.(k, s) ?? ''].filter((d) => d !== '').join('\n')
      // The helper's own `r` (a parameter) is renamed per cell so a warning naming it is the cell's own.
      const params = o.params(s).replace(/^r:/, `r${k}:`).replace(/^box: Box$/, `box: Box${k}`)
      const root = o.id === 'param' ? `r${k}` : r
      const body = [o.bind(k, s), rd.before(k, root, s), pos.place(k, s.write(root)), rd.after?.(k, root) ?? '', `return String(${rd.result(k, root, s)})`]
        .filter((x) => x !== '')
        .join('; ')
      CELLS.push({
        name,
        source: `${decls}\nfunction g${k}(${params}) { ${body} }\nexport function ${name}(): string { return g${k}(${o.args(s).replace('rK', `r${k}`)}) }`,
        own: [`g${k}`, `r${k}`, `c${k}`, `src${k}`, `arr${k}`, `box${k}`, `mk${k}`, `keep${k}`, `get${k}`, `v${k}`, `w${k}`, `e${k}`, `a${k}`, `b${k}`],
        // A spread copy is a fresh container itself: a write to its own slots is proven, one through a part it
        // copied is not.
        proven: moduleCollection
          ? MODULE_IN_PLACE_READS.has(rd.id)
          : (o.id === 'fresh' || freshLike || (o.id === 'spread' && ['prop', 'elem', 'update'].includes(s.id))) &&
          (rd.id === 'root' || rd.id === 'closure' || (rd.id === 'after' && !DEFERRED_POSITIONS.has(pos.id))) &&
          // An expression-bodied closure returns what `reverse()` gives, the array itself: handed on, it is named.
          !(s.id === 'reverse' && ['expr_closure', 'sync_expr'].includes(pos.id)),
        fresh: o.id === 'fresh' || freshLike || (moduleCollection && MODULE_IN_PLACE_READS.has(rd.id)),
      })
      k++
    }
  }
  }
}

// A loop variable, and a copy taken in the same loop as the write (the next iteration writes after it).
CELLS.push({
  name: 'c_own_loop_variable',
  source: `function gl1() { const xsl1 = [{ n: 0 }, { n: 1 }]; for (const t of xsl1) { t.n = t.n + 5 } return String(xsl1[0].n) + String(xsl1[1].n) }\nexport function c_own_loop_variable(): string { return gl1() }`,
  own: ['gl1', 'xsl1', 't'],
  proven: false,
})

CELLS.push({
  name: 'c_own_loop_copy',
  source: `function gl2() { const rl2 = { n: 0 }; let sl2 = ''; for (let i = 0; i < 2; i++) { const cl2 = rl2; rl2.n = rl2.n + 1; sl2 = sl2 + String(cl2.n) } return sl2 }\nexport function c_own_loop_copy(): string { return gl2() }`,
  own: ['gl2', 'rl2', 'cl2', 'sl2'],
  proven: false,
})

// Where the rule draws its other lines: a closure that owns its local, a `for … of` (a write inside it is named, since
// natively the loop walks a copy; one after it is not), a spread copy (it holds the elements, not the array), and a
// non-null `!` on the path.
const EXTRA: readonly (readonly [string, string, readonly string[], boolean])[] = [
  ['c_own_closure_local', 'const fx1 = (): number => { const ox1 = { n: 0 }; ox1.n = 5; const cx1 = ox1; return cx1.n }; return String(fx1())', ['fx1', 'ox1', 'cx1'], true],
  ['c_own_iterate_then_push', 'const xx2 = [1]; let sx2 = 0; for (const v of xx2) sx2 = sx2 + v; xx2.push(5); return String(sx2 + xx2.length)', ['xx2', 'sx2'], true],
  [
    'c_own_iterate_push_inside',
    "const xx3 = [1, 2]; let sx3 = ''; for (const v of xx3) { if (xx3.length < 4) xx3.push(v + 5); sx3 = sx3 + String(v) } return sx3",
    ['xx3', 'sx3'],
    false,
  ],
  ['c_own_spread_then_write', 'const xx4 = [0, 1]; const cx4 = [...xx4]; xx4[0] = 5; return String(cx4[0]) + String(xx4[0])', ['xx4', 'cx4'], true],
  ['c_own_spread_element_object', 'const xx5 = [{ n: 0 }]; const cx5 = [...xx5]; xx5[0].n = 5; return String(cx5[0].n)', ['xx5', 'cx5'], false],
  // A string's pieces are a new array: reversing them in place writes nothing shared.
  ['c_own_split_reverse', "const tx7 = String(12) + 'ab'; return tx7.split('').reverse().join('')", ['tx7'], true],
  // A case test that writes (`case o.n++:`) runs only until a case matches, in order, on every target.
  [
    'c_own_switch_case_update',
    "const ox9 = { n: 0 }; const dx9 = 1; let sx9 = ''; switch (dx9) { case ox9.n++: sx9 = 'a'; break; case ox9.n++: sx9 = 'b'; break; case ox9.n++: sx9 = 'c'; break } return sx9 + String(ox9.n)",
    ['ox9', 'dx9', 'sx9'],
    true,
  ],
  ['c_own_switch_case_aliased', "const ox10 = { n: 0 }; const px10 = ox10; switch (1) { case ox10.n++: break } return String(px10.n)", ['ox10', 'px10'], false],
  // A built-in's callback runs during the call (`ids.forEach((i) => byId.set(i, …)); return byId`), once per element.
  ['c_own_sync_map_set', 'const ix11 = [1, 2]; const bx11 = new Map<number, number>(); ix11.forEach((i) => bx11.set(i, i * 2)); const cx11 = bx11; return String(cx11.size)', ['ix11', 'bx11', 'cx11'], true],
  ['c_own_sync_push', 'const ix12 = [1, 2]; const ox12: number[] = []; ix12.forEach((i) => ox12.push(i * 2)); const cx12 = ox12; return String(cx12.length)', ['ix12', 'ox12', 'cx12'], true],
  ['c_own_sync_split', "const ox13: string[] = []; 'a,b'.split(',').forEach((p) => { ox13.push(p) }); return ox13.join('')", ['ox13'], true],
  // …but each element's run is a new iteration: a copy taken in one run is stale in the next, a value the callback
  // hands back is a copy, and a write to the array being walked is not seen by a native walk of a copy.
  [
    'c_own_sync_copy_per_run',
    "const ox14 = { n: 0 }; let sx14 = ''; [1, 2].forEach((ex14) => { const cx14 = ox14; ox14.n = ox14.n + 1; sx14 = sx14 + String(cx14.n) }); return sx14",
    ['ox14', 'sx14', 'cx14'],
    false,
  ],
  ['c_own_sync_returned', 'const ox15 = { n: 0 }; const ax15 = [1, 2].map((ex15) => { ox15.n = ox15.n + 1; return ox15 }); return String(ax15[0].n)', ['ox15', 'ax15'], false],
  [
    'c_own_sync_write_receiver',
    "const xx16 = [1, 2]; let sx16 = ''; xx16.forEach((v, i) => { if (i === 0) xx16[1] = 9; sx16 = sx16 + String(v) }); return sx16",
    ['xx16', 'sx16'],
    false,
  ],
  // A new array from a call, then mutated: a read-only `List` on Kotlin unless it is made mutable.
  ['c_own_split_push', "const px17 = (String(1) + ',b').split(','); px17.push('z'); return px17.join('|')", ['px17'], true],
  ['c_own_non_null', 'const xx6: { n: number }[] = [{ n: 0 }]; xx6[0]!.n = 5; return String(xx6[0]!.n)', ['xx6'], true],
]

// The receiver of a built-in callback known through a typed parameter; and a function the body cannot see into, which
// may keep its callback (so it keeps the closure rule).
CELLS.push({
  name: 'c_own_sync_param_receiver',
  source: `function gp1(ids: number[]): number { const bp1 = new Map<number, number>(); ids.forEach((i) => bp1.set(i, i * 2)); const cp1 = bp1; return cp1.size }\nexport function c_own_sync_param_receiver(): string { return String(gp1([1, 2])) }`,
  own: ['gp1', 'bp1', 'ids', 'cp1'],
  proven: true,
  fresh: true,
})

// The collection a `Map` / `Set` callback is handed (`m.forEach((v, k, all) => all.set(…))`) is the receiver itself
// (#5178): its write is named like one through `m`.
CELLS.push({
  name: 'c_own_foreach_collection_param',
  source: `function gf3(): string { const mf3 = new Map<string, number>([['a', 1]]); mf3.forEach((v, key, all) => { if (key === 'a') all.set('b', v) }); return String(mf3.size) }\nexport function c_own_foreach_collection_param(): string { return gf3() }`,
  own: ['gf3', 'mf3'],
  proven: false,
})

CELLS.push({
  name: 'c_own_foreach_param_collection_param',
  source: `function gf5(mf5: Map<string, number>): string { mf5.forEach((v, key, all) => { if (key === 'a') all.set('b', v) }); return String(mf5.size) }\nexport function c_own_foreach_param_collection_param(): string { return gf5(new Map<string, number>([['a', 1]])) }`,
  // Named by the callback's own parameter: the write is through \`all\`, the receiver it stands for.
  own: ['all'],
  proven: false,
})

// A parameter shadows the file's array of the same name (#5178): its own `forEach` may keep the callback, so a write
// in it keeps the closure rule.
CELLS.push({
  name: 'c_own_shadowed_module_array',
  source: `const itemsf4 = [1, 2]\nfunction gf4(itemsf4: { each: number; forEach: (f: () => void) => void }): string { const of4 = { n: 0 }; itemsf4.forEach(() => { of4.n = 5 }); const cf4 = of4; return String(cf4.n) + String(itemsf4.each) }\nexport function c_own_shadowed_module_array(): string { return gf4({ each: 1, forEach: (f: () => void) => { f() } }) + String(itemsf4.length) }`,
  own: ['gf4', 'of4', 'cf4'],
  proven: false,
})

CELLS.push({
  name: 'c_own_unknown_callee',
  source: `function eachp2(f: () => void): void { f() }\nfunction gp2(): string { const op2 = { n: 0 }; eachp2(() => { op2.n = 5 }); const cp2 = op2; return String(cp2.n) }\nexport function c_own_unknown_callee(): string { return gp2() }`,
  own: ['gp2', 'op2', 'eachp2', 'cp2'],
  proven: false,
})

for (const [name, body, ids, proven] of EXTRA) {
  const g = `g_${name}`
  CELLS.push({ name, source: `function ${g}() { ${body} }\nexport function ${name}(): string { return ${g}() }`, own: [g, ...ids], proven, fresh: proven })
}

const excusedCache = new Map<string, boolean>()

function excused(cell: Cell, target: 'swift' | 'kotlin'): boolean {
  const key = `${target}:${cell.name}`
  const hit = excusedCache.get(key)
  if (hit !== undefined) return hit
  // A compile error that names one of the cell's own names excuses it too: an unproven `Map` / `Set` write stops
  // the compile (#5340).
  let warnings: string[]
  try {
    warnings = emitCorpus(cell.source, target).warnings
  } catch (e) {
    warnings = [(e as Error).message]
  }
  const out = warnings.some((w) => cell.own.some((id) => new RegExp(`\\b${id}\\b`).test(w)))
  excusedCache.set(key, out)

  return out
}

describe('a write through a property or an element: the web result, or a warning naming it', () => {
  const corpus = (target: 'swift' | 'kotlin'): { src: string; warned: string[] } => {
    const warned = CELLS.filter((c) => excused(c, target)).map((c) => c.name)

    return { src: CELLS.filter((c) => !warned.includes(c.name)).map((c) => c.source).join('\n'), warned }
  }

  it('lowers the proven cells without a warning, and names every write that is not proven', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      const { warned } = corpus(target)
      expect(CELLS.filter((c) => c.proven && c.fresh === true && warned.includes(c.name)).map((c) => c.name), target).toEqual([])
      // Every write that is not proven is named, whatever the target makes of it.
      expect(CELLS.filter((c) => !c.proven && !warned.includes(c.name)).map((c) => c.name), target).toEqual([])
    }
  })

  it.runIf(canRunSwift())('Swift: every cell not warned gives the web result', () => {
    const { src } = corpus('swift')
    expect(mismatches(caseNames(src), runWeb(src), runSwift(src))).toEqual([])
  }, 900_000)

  it.runIf(canRunKotlinLite())('Kotlin: every cell not warned gives the web result', () => {
    const { src } = corpus('kotlin')
    expect(mismatches(caseNames(src), runWeb(src), runKotlinLite(src))).toEqual([])
  }, 900_000)
})
