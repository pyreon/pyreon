/**
 * @pyreon/hotkeys vs tinykeys / hotkeys-js / mousetrap — objective head-to-head.
 *
 * Run: `bun run bench:keys` (sets NODE_ENV=production).
 *
 * WHAT IT MEASURES — and, honestly, what it DOESN'T:
 *  - `dispatch (hit)` — given 12 registered `Ctrl+<letter>` shortcuts, how long
 *    the library's own key handlers take to find + fire the matching one, for a
 *    full keystroke: the keydown AND its keyup.
 *  - `dispatch (miss, unbound key)` — same set, a keystroke on a key nothing is
 *    bound to (`Ctrl+z`). A key-bucketed registry answers this with one lookup,
 *    so it is the miss shape Pyreon and mousetrap are best at.
 *  - `dispatch (miss, wrong modifier)` — a BOUND letter with a modifier no
 *    binding uses (`Alt+a` … `Alt+l`): the bucket is found and every entry in it
 *    has to be rejected on its modifiers.
 *  - `dispatch (miss, in <input>)` — a bound combo typed while an `<input>` is
 *    the event target. All four libraries ignore it by default (their input
 *    filter); the gate asserts that.
 *
 * A KEYSTROKE IS A KEYDOWN PLUS A KEYUP. Every dispatch op sends both, to every
 * handler the library installed for either event. hotkeys-js tracks the keys
 * currently held (`_downKeys`) and clears them on keyup: fed keydowns only, the
 * list grows and it fires on 1 of 24 "hits", so a keydown-only loop times a path
 * that does nothing. That was this bench's state until the 2026-12 fairness
 * audit; the hit-count assertion below exists so it cannot come back.
 *  - `register + teardown` — mount all 12 shortcuts and tear them down again
 *    (realistic app mount/unmount cost), idiomatic per library.
 *
 * The dispatch ops call each library's INSTALLED keydown handler DIRECTLY with a
 * synthetic event — bypassing happy-dom's `dispatchEvent` machinery, whose
 * constant overhead would otherwise be added equally to every library and
 * compress the ratios. This isolates the library's match cost, the portable
 * signal. Module loading is done once, OUTSIDE the timed loop; the measured work
 * is synchronous.
 *
 * OBJECTIVITY CONTRACT (mirrors permissions-bench.ts / store-bench.ts):
 *  - NODE_ENV=production forced below AND by the npm script's shell (imports
 *    hoist, so the shell env is the load-bearing part) — Pyreon's dev-mode
 *    reactive-devtools registry otherwise dominates.
 *  - Competitors resolve to their real published builds (tinykeys / hotkeys-js /
 *    mousetrap), loaded under happy-dom for `window` / `document` / KeyboardEvent.
 *  - CORRECTNESS GATE asserts every library fires EXACTLY ONCE on each of 24
 *    consecutive hit keystrokes and stays silent on each of the three miss
 *    shapes before any timing runs — for the 12-binding set AND the 48-binding
 *    set. Twenty-four in a row, not one: a library whose state degrades after
 *    the first keystroke passes a single-hit gate.
 *  - HIT-COUNT ASSERTION IN EVERY TIMED WINDOW: after the warmup and after each
 *    timed window the child checks that the handler ran exactly once per
 *    iteration (hit ops) or not at all (miss ops), and fails the run naming the
 *    library and the op otherwise. A number is only printed for work that
 *    happened. The 48-binding gate is load-bearing: `dispatch (miss,
 *    48)` is a MISS op, so a library that silently registered 0 of the 48
 *    bindings would post a fast "no match" number with nothing to scan. The gate
 *    fires one HIT per modifier prefix, so all four prefixes must really be bound.
 *  - PER-(OP × IMPL) PROCESS ISOLATION (each cell measured in a fresh `bun`
 *    child, `bun <self> <op> <impl>`). Per-OP isolation is NOT enough: with all
 *    four libraries measured inside one child, the library that runs LAST starts
 *    after ~3 × (warmup + 11 × 20k) iterations of foreign allocation and JIT
 *    tiering, and the loader order here put `pyreon` first and `mousetrap` last.
 *    state-tree-bench.ts documents the same shape inflating a competitor ~10×.
 *  - `BENCH_GATE_ONLY=1` runs the correctness gate and exits 0 without timing —
 *    use it to check the gate on a loaded machine, where timings are worthless.
 *  - VARIED INPUTS — dispatch rotates through 12 distinct events — to defeat JSC
 *    loop-invariant hoisting on constant inputs.
 *  - A `sink` defeats dead-code elimination.
 *
 * FAIR-FRAMING (author-judge disclosed): the libraries do DIFFERENT amounts of
 * work per event. Pyreon and hotkeys-js carry a scope model (context-aware
 * shortcuts); tinykeys and mousetrap match a combo with no scope model. So
 * tinykeys/mousetrap doing LESS is expected — the headline is that Pyreon's
 * scope-aware dispatch stays competitive with the bare matchers, not that it
 * "beats" a library that omits the feature. hotkeys-js and mousetrap also
 * listen for keyup (and so pay for it on every keystroke); Pyreon and tinykeys
 * install no keyup listener for keydown bindings. Mousetrap's keypress listener
 * is not driven: browsers send no keypress for a Ctrl or Alt combination. tinykeys also
 * has NO incremental bind/unbind (you re-init the whole map), so its register
 * number reflects a one-shot handler build + one window listener attach/detach.
 *
 * `BENCH_QUICK=1` shortens every window (300 warmup, 3 × 2,000) for a smoke run
 * of the assertions; its timings are not results.
 *
 * NOT MEASURED: a real `KeyboardEvent` through `dispatchEvent` in a browser.
 *
 * HARNESS RUNG (disclosed): in-process duration-loop with a big warmup + median
 * over repeated windows + per-op process isolation (permissions-bench style) —
 * NOT the bootstrap-CI95 rig. Good enough for relative order of magnitude; treat
 * sub-2x gaps as ties. ns is machine-dependent — the RATIO is portable.
 */
process.env.NODE_ENV = 'production'

import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { cpus as benchCpus, loadavg as benchLoadavg } from 'node:os'

// Runtime banner — which ENGINE produced these numbers (bun = JavaScriptCore,
// node = V8) plus CPU and load, so a result is never quoted engine-less.
function benchRuntimeBanner(): string {
  const bunRt = (globalThis as { Bun?: { version: string } }).Bun
  const engine = bunRt ? `bun ${bunRt.version} (JavaScriptCore)` : `node ${process.version} (V8)`
  const load = benchLoadavg()
    .map((l) => l.toFixed(2))
    .join(' ')
  return `${engine} · ${process.platform}/${process.arch} · ${benchCpus()[0]?.model ?? 'unknown cpu'} · loadavg ${load}`
}

GlobalRegistrator.register()

// ─── synthetic events ────────────────────────────────────────────────────────
interface FakeKeyEvent {
  type: string
  key: string
  code: string
  keyCode: number
  which: number
  charCode: number
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
  metaKey: boolean
  target: unknown
  srcElement: unknown
  getModifierState(m: string): boolean
  preventDefault(): void
  stopPropagation(): void
  stopImmediatePropagation(): void
  composedPath(): unknown[]
}

function fakeEvent(o: {
  key: string
  code: string
  keyCode: number
  ctrl?: boolean
  shift?: boolean
  alt?: boolean
  meta?: boolean
  type?: 'keydown' | 'keyup'
  target?: unknown
}): FakeKeyEvent {
  const target = o.target ?? document.body
  const ctrl = !!o.ctrl
  const shift = !!o.shift
  const alt = !!o.alt
  const meta = !!o.meta
  return {
    type: o.type ?? 'keydown',
    key: o.key,
    code: o.code,
    keyCode: o.keyCode,
    which: o.keyCode,
    charCode: 0,
    ctrlKey: ctrl,
    shiftKey: shift,
    altKey: alt,
    metaKey: meta,
    target,
    srcElement: target,
    getModifierState(m) {
      return m === 'Control'
        ? ctrl
        : m === 'Shift'
          ? shift
          : m === 'Alt'
            ? alt
            : m === 'Meta'
              ? meta
              : false
    },
    preventDefault() {},
    stopPropagation() {},
    stopImmediatePropagation() {},
    composedPath() {
      return [target]
    },
  }
}

// A keystroke: the keydown and the keyup that follows it, same key and modifiers.
interface Stroke {
  down: FakeKeyEvent
  up: FakeKeyEvent
}
type StrokeInit = Omit<Parameters<typeof fakeEvent>[0], 'type'>
const stroke = (o: StrokeInit): Stroke => ({
  down: fakeEvent({ ...o, type: 'keydown' }),
  up: fakeEvent({ ...o, type: 'keyup' }),
})
const letter = (L: string) => ({
  key: L,
  code: `Key${L.toUpperCase()}`,
  keyCode: L.toUpperCase().charCodeAt(0),
})

// 12 shortcuts: Ctrl+a … Ctrl+l. HIT strokes rotate over all 12. Uppercase
// letter char codes (65…76) are the legacy keyCodes.
const LETTERS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l']
const HIT_STROKES = LETTERS.map((L) => stroke({ ...letter(L), ctrl: true }))
// Three ways to miss. Unbound key: Ctrl+z, no binding on `z` at all.
const MISS_UNBOUND = [stroke({ key: 'z', code: 'KeyZ', keyCode: 90, ctrl: true })]
// Wrong modifier: every bound letter, with Alt alone. In the 12-set only Ctrl is
// bound; the 48-set binds Alt too, so this shape is used with the 12-set only.
const MISS_WRONG_MOD = LETTERS.map((L) => stroke({ ...letter(L), alt: true }))
// In an input: a bound combo whose target is an <input>.
const INPUT_EL = document.createElement('input')
document.body.appendChild(INPUT_EL)
const MISS_IN_INPUT = LETTERS.map((L) => stroke({ ...letter(L), ctrl: true, target: INPUT_EL }))

// 48-binding scaling set: the same 12 letters under 4 modifier prefixes. Probes
// how dispatch cost scales with registry size — the linear-scan model pays the
// full 48-entry walk on every miss; key-bucketed dispatch pays one Map lookup.
const MOD_PREFIXES = [
  { str: 'ctrl', ev: { ctrl: true } },
  { str: 'alt', ev: { alt: true } },
  { str: 'ctrl+alt', ev: { ctrl: true, alt: true } },
  { str: 'ctrl+shift', ev: { ctrl: true, shift: true } },
] as const

// One HIT event per modifier prefix (all on the same letter `g`, which is in the
// 12-letter set) — the 48-binding correctness gate fires each of these and
// requires exactly one handler invocation, proving all four prefixes are really
// registered before the MISS-op timing trusts a 48-entry registry.
const MOD48_HIT_STROKES = MOD_PREFIXES.map((m) =>
  stroke({ key: 'g', code: 'KeyG', keyCode: 71, ...m.ev }),
)

// ─── per-library driver (modules loaded ONCE, ops are sync) ──────────────────
type Handler = (e: FakeKeyEvent) => void
interface Dispatch {
  /** keydown listeners the library installed */
  handlers: Handler[]
  /** keyup listeners the library installed (empty when it installs none) */
  upHandlers: Handler[]
  hits: { n: number }
  teardown: () => void
}
interface LibDriver {
  /** Sync: mount 12 bindings, return the installed keydown handler(s) + hit counter. */
  mountDispatch(): Dispatch
  /** Sync: mount 48 bindings (12 letters × 4 modifier sets) for the scaling op. */
  mountDispatch48(): Dispatch
  /** Sync: mount all 12 + tear them all down (one full app-mount cycle). */
  cycle(): void
}

function captureKeys<T>(
  target: EventTarget,
  setup: () => T,
): { handlers: Handler[]; upHandlers: Handler[]; value: T } {
  const handlers: Handler[] = []
  const upHandlers: Handler[] = []
  const orig = target.addEventListener.bind(target)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ;(target as any).addEventListener = (t: string, fn: Handler, o: unknown) => {
    if (t === 'keydown') handlers.push(fn)
    if (t === 'keyup') upHandlers.push(fn)
    return orig(t, fn as never, o as never)
  }
  const value = setup()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ;(target as any).addEventListener = orig
  return { handlers, upHandlers, value }
}

/** Send one keystroke to the library: keydown to its keydown listeners, then keyup to its keyup listeners. */
function press(d: Dispatch, s: Stroke): void {
  for (const h of d.handlers) h(s.down)
  for (const h of d.upHandlers) h(s.up)
}

async function loadPyreon(): Promise<LibDriver> {
  const { registerHotkey, _resetHotkeys } = await import('../src/registry')
  return {
    mountDispatch() {
      _resetHotkeys()
      const hits = { n: 0 }
      const cap = captureKeys(window, () =>
        LETTERS.map((L) => registerHotkey(`ctrl+${L}`, () => hits.n++)),
      )
      return { handlers: cap.handlers, upHandlers: cap.upHandlers, hits, teardown: () => _resetHotkeys() }
    },
    mountDispatch48() {
      _resetHotkeys()
      const hits = { n: 0 }
      const cap = captureKeys(window, () => {
        for (const m of MOD_PREFIXES)
          for (const L of LETTERS) registerHotkey(`${m.str}+${L}`, () => hits.n++)
      })
      return { handlers: cap.handlers, upHandlers: cap.upHandlers, hits, teardown: () => _resetHotkeys() }
    },
    cycle() {
      const uns = LETTERS.map((L) => registerHotkey(`ctrl+${L}`, () => {}))
      for (const u of uns) u()
    },
  }
}

async function loadTinykeys(): Promise<LibDriver> {
  const { tinykeys } = await import('tinykeys')
  const build = (fn: () => void) => {
    const map: Record<string, () => void> = {}
    for (const L of LETTERS) map[`Control+${L}`] = fn
    return map
  }
  return {
    mountDispatch() {
      const hits = { n: 0 }
      const cap = captureKeys(window, () => tinykeys(window, build(() => hits.n++)))
      return { handlers: cap.handlers, upHandlers: cap.upHandlers, hits, teardown: () => cap.value() }
    },
    mountDispatch48() {
      const hits = { n: 0 }
      const map: Record<string, () => void> = {}
      const TK_MODS: Record<string, string> = {
        ctrl: 'Control',
        alt: 'Alt',
        'ctrl+alt': 'Control+Alt',
        'ctrl+shift': 'Control+Shift',
      }
      for (const m of MOD_PREFIXES)
        for (const L of LETTERS) map[`${TK_MODS[m.str]}+${L}`] = () => hits.n++
      const cap = captureKeys(window, () => tinykeys(window, map))
      return { handlers: cap.handlers, upHandlers: cap.upHandlers, hits, teardown: () => cap.value() }
    },
    cycle() {
      const unsub = tinykeys(window, build(() => {}))
      unsub()
    },
  }
}

async function loadHotkeysJs(): Promise<LibDriver> {
  const hotkeys = (await import('hotkeys-js')).default
  return {
    mountDispatch() {
      const hits = { n: 0 }
      const cap = captureKeys(document, () => {
        for (const L of LETTERS) hotkeys(`ctrl+${L}`, () => hits.n++)
      })
      return {
        handlers: cap.handlers,
        upHandlers: cap.upHandlers,
        hits,
        teardown: () => {
          for (const L of LETTERS) hotkeys.unbind(`ctrl+${L}`)
        },
      }
    },
    mountDispatch48() {
      const hits = { n: 0 }
      const cap = captureKeys(document, () => {
        for (const m of MOD_PREFIXES)
          for (const L of LETTERS) hotkeys(`${m.str}+${L}`, () => hits.n++)
      })
      return {
        handlers: cap.handlers,
        upHandlers: cap.upHandlers,
        hits,
        teardown: () => {
          for (const m of MOD_PREFIXES)
            for (const L of LETTERS) hotkeys.unbind(`${m.str}+${L}`)
        },
      }
    },
    cycle() {
      for (const L of LETTERS) hotkeys(`ctrl+${L}`, () => {})
      for (const L of LETTERS) hotkeys.unbind(`ctrl+${L}`)
    },
  }
}

async function loadMousetrap(): Promise<LibDriver> {
  // Mousetrap attaches its document keydown listener at construction (module
  // load). The attach happens during async module evaluation, so we must keep
  // addEventListener wrapped ACROSS the await, not just around the sync call.
  const handlers: Handler[] = []
  const upHandlers: Handler[] = []
  const orig = document.addEventListener.bind(document)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ;(document as any).addEventListener = (t: string, fn: Handler, o: unknown) => {
    if (t === 'keydown') handlers.push(fn)
    if (t === 'keyup') upHandlers.push(fn)
    return orig(t, fn as never, o as never)
  }
  const Mousetrap = (await import('mousetrap')).default
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ;(document as any).addEventListener = orig
  return {
    mountDispatch() {
      Mousetrap.reset()
      const hits = { n: 0 }
      for (const L of LETTERS) Mousetrap.bind(`ctrl+${L}`, () => hits.n++)
      return { handlers, upHandlers, hits, teardown: () => Mousetrap.reset() }
    },
    mountDispatch48() {
      Mousetrap.reset()
      const hits = { n: 0 }
      for (const m of MOD_PREFIXES)
        for (const L of LETTERS) Mousetrap.bind(`${m.str}+${L}`, () => hits.n++)
      return { handlers, upHandlers, hits, teardown: () => Mousetrap.reset() }
    },
    cycle() {
      for (const L of LETTERS) Mousetrap.bind(`ctrl+${L}`, () => {})
      for (const L of LETTERS) Mousetrap.unbind(`ctrl+${L}`)
    },
  }
}

const LOADERS = {
  pyreon: loadPyreon,
  tinykeys: loadTinykeys,
  'hotkeys-js': loadHotkeysJs,
  mousetrap: loadMousetrap,
} as const
type ImplName = keyof typeof LOADERS
const IMPLS = Object.keys(LOADERS) as ImplName[]

// ─── measurement ─────────────────────────────────────────────────────────────
const QUICK = !!process.env.BENCH_QUICK
const WINDOWS = QUICK ? { warmup: 300, iters: 2_000, runs: 3 } : { warmup: 3_000, iters: 20_000, runs: 11 }
const now = () => Number(process.hrtime.bigint())

interface Op {
  fn: (i: number) => void
  /** Handler invocations the op must cause per iteration; null when the op has no hit counter (register + teardown). */
  expect: { hits: { n: number }; perIter: 0 | 1 } | null
}

/**
 * Median ns per iteration. After the warmup and after every timed window the
 * handler count must have moved by exactly `perIter` per iteration: a library
 * that stopped firing (or fired on a miss) fails the run here, so no number is
 * printed for work that did not happen.
 */
function measure(op: Op, label: string): number {
  const { warmup, iters, runs } = WINDOWS
  const check = (before: number, n: number, where: string) => {
    if (!op.expect) return
    const got = op.expect.hits.n - before
    const want = n * op.expect.perIter
    if (got !== want) {
      throw new Error(
        `[hit-count] ${label}: the handler ran ${got}× in ${n} iterations of ${where}, expected ${want}×. The timed loop is not doing the work this row names.`,
      )
    }
  }
  let before = op.expect?.hits.n ?? 0
  for (let i = 0; i < warmup; i++) op.fn(i)
  check(before, warmup, 'the warmup')
  const samples: number[] = []
  for (let r = 0; r < runs; r++) {
    before = op.expect?.hits.n ?? 0
    const t0 = now()
    for (let i = 0; i < iters; i++) op.fn(i)
    samples.push((now() - t0) / iters)
    check(before, iters, `timed window ${r + 1}`)
  }
  samples.sort((x, y) => x - y)
  return samples[samples.length >> 1] as number
}

let sink = 0

const OP_STROKES: Record<string, { strokes: Stroke[]; perIter: 0 | 1; set: 12 | 48 }> = {
  'dispatch (hit)': { strokes: HIT_STROKES, perIter: 1, set: 12 },
  'dispatch (miss, unbound key)': { strokes: MISS_UNBOUND, perIter: 0, set: 12 },
  'dispatch (miss, wrong modifier)': { strokes: MISS_WRONG_MOD, perIter: 0, set: 12 },
  'dispatch (miss, in <input>)': { strokes: MISS_IN_INPUT, perIter: 0, set: 12 },
  'dispatch (miss, unbound key, 48)': { strokes: MISS_UNBOUND, perIter: 0, set: 48 },
}

function buildOp(op: string, driver: LibDriver): Op {
  if (op === 'register + teardown') {
    return { fn: () => driver.cycle(), expect: null }
  }
  const spec = OP_STROKES[op]
  if (!spec) throw new Error(`unknown op: ${op}`)
  const d = spec.set === 48 ? driver.mountDispatch48() : driver.mountDispatch()
  const strokes = spec.strokes
  const n = strokes.length
  return {
    fn: (i) => {
      press(d, strokes[i % n] as Stroke)
      sink += d.hits.n & 1
    },
    expect: { hits: d.hits, perIter: spec.perIter },
  }
}

const OPS: Record<string, string> = {
  'dispatch (hit)': 'keydown + keyup; find + fire the matching handler among 12 bindings',
  'dispatch (miss, unbound key)': 'a key nothing is bound to: one bucket lookup for a key-bucketed registry',
  'dispatch (miss, wrong modifier)': 'a bound letter with a modifier no binding uses',
  'dispatch (miss, in <input>)': 'a bound combo typed in an <input>: every library ignores it by default',
  'dispatch (miss, unbound key, 48)': 'unbound key with 48 bindings: registry-size scaling',
  'register + teardown': 'mount all 12 shortcuts + unmount (idiomatic per lib)',
}
const OP_ORDER = Object.keys(OPS)

// ─── child mode: `bun <file> <op> <impl>` → one cell, one library, one process ─
// Only the requested library is LOADED here, so a cell never measures after
// another library's module evaluation, allocation or JIT tiering.
const childOp = process.argv[2]
const childImpl = process.argv[3] as ImplName | undefined
if (childOp) {
  if (!OPS[childOp]) throw new Error(`unknown op: ${childOp}`)
  if (!childImpl || !IMPLS.includes(childImpl)) throw new Error(`unknown impl: ${childImpl}`)
  const driver = await LOADERS[childImpl]()
  process.stdout.write(
    JSON.stringify({ ns: measure(buildOp(childOp, driver), `${childImpl} × "${childOp}"`) }),
  )
  process.exit(0)
}

// ─── orchestrator: correctness gate, then spawn one child per op ─────────────
function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`[correctness] ${msg}`)
}
{
  for (const name of IMPLS) {
    const driver = await LOADERS[name]()

    // ── 12-binding set ──────────────────────────────────────────────────────
    const d = driver.mountDispatch()
    assert(d.handlers.length >= 1, `${name}: no keydown handler captured`)
    // 24 keystrokes in a row, each must fire exactly once. One hit after a fresh
    // mount is not enough: a library that tracks held keys and is never sent a
    // keyup fires on the first keystroke and on none after it.
    for (let i = 0; i < 24; i++) {
      const s = HIT_STROKES[i % HIT_STROKES.length] as Stroke
      const before = d.hits.n
      press(d, s)
      assert(
        d.hits.n === before + 1,
        `${name}: hit keystroke ${i + 1} of 24 (Ctrl+${s.down.key}) fired ${d.hits.n - before}×, expected exactly 1`,
      )
    }
    const MISSES: [string, Stroke[]][] = [
      ['unbound key (Ctrl+z)', MISS_UNBOUND],
      ['wrong modifier (Alt+letter)', MISS_WRONG_MOD],
      ['bound combo in an <input>', MISS_IN_INPUT],
    ]
    for (const [what, strokes] of MISSES) {
      const before = d.hits.n
      for (const s of strokes) press(d, s)
      assert(d.hits.n === before, `${name}: MISS, ${what}, fired a handler ${d.hits.n - before}×`)
    }
    // The misses must leave no state behind: a hit still fires afterwards.
    const afterMiss = d.hits.n
    press(d, HIT_STROKES[10] as Stroke)
    assert(d.hits.n === afterMiss + 1, `${name}: a hit after the miss keystrokes did not fire exactly once`)
    d.teardown()

    // ── 48-binding set (the `dispatch (miss, unbound key, 48)` row) ─────────
    // That row measures a MISS, so nothing in the timed loop can detect a
    // library that failed to register some (or all) of the 48 bindings — it
    // would simply post a fast "nothing to match" number against rivals that
    // really carry 48 entries. Fire one HIT per modifier prefix so every prefix
    // must genuinely be bound before that row is trusted.
    const d48 = driver.mountDispatch48()
    assert(d48.handlers.length >= 1, `${name}: no keydown handler captured (48)`)
    for (let p = 0; p < MOD_PREFIXES.length; p++) {
      const prefix = MOD_PREFIXES[p]!.str
      const b = d48.hits.n
      press(d48, MOD48_HIT_STROKES[p] as Stroke)
      assert(
        d48.hits.n === b + 1,
        `${name}: 48-set HIT (${prefix}+g) fired ${d48.hits.n - b}× — expected exactly 1 (binding missing or double-registered)`,
      )
    }
    const b48miss = d48.hits.n
    press(d48, MISS_UNBOUND[0] as Stroke) // ctrl+z — unbound in the 48 set too
    assert(d48.hits.n === b48miss, `${name}: 48-set MISS (Ctrl+z) fired a handler`)
    d48.teardown()
  }
  console.log(
    '✓ correctness gate passed — every library fires exactly once on each of 24 consecutive keystrokes (keydown + keyup), on all 4 prefixes of the 48-set, and stays silent on an unbound key, a wrong modifier and a combo typed in an <input>\n',
  )
}
if (process.env.BENCH_GATE_ONLY) process.exit(0)

declare const Bun: {
  spawnSync: (
    cmd: string[],
    opts: { env: Record<string, string | undefined> },
  ) => { stdout: Uint8Array; stderr: Uint8Array; exitCode: number }
}
interface Row {
  op: string
  vals: Record<ImplName, number>
  note: string
}
function runCell(op: string, impl: ImplName): number {
  const proc = Bun.spawnSync(['bun', import.meta.path, op, impl], {
    env: { ...process.env, NODE_ENV: 'production' },
  })
  if (proc.exitCode !== 0) {
    process.stderr.write(new TextDecoder().decode(proc.stderr))
    throw new Error(`child failed for cell "${op}" × ${impl}`)
  }
  return (JSON.parse(new TextDecoder().decode(proc.stdout)) as { ns: number }).ns
}

const rows: Row[] = []
for (const op of OP_ORDER) {
  const vals = {} as Record<ImplName, number>
  for (const impl of IMPLS) vals[impl] = runCell(op, impl)
  rows.push({ op, vals, note: OPS[op] as string })
}

console.log(benchRuntimeBanner())
console.log(
  `=== @pyreon/hotkeys vs tinykeys / hotkeys-js / mousetrap (${process.platform}/${process.arch}, NODE_ENV=production, per-(op×impl) isolated, median ns/op) ===\n`,
)
const pad = (s: string, n: number) => s.padEnd(n)
const padL = (s: string, n: number) => s.padStart(n)
console.log(
  `${pad('op', 34)} ${padL('pyreon', 9)} ${padL('tinykeys', 9)} ${padL('hotkeys-js', 11)} ${padL('mousetrap', 10)}   note`,
)
console.log('─'.repeat(134))
for (const r of rows) {
  console.log(
    `${pad(r.op, 34)} ${padL(r.vals.pyreon.toFixed(0), 9)} ${padL(r.vals.tinykeys.toFixed(0), 9)} ${padL(r.vals['hotkeys-js'].toFixed(0), 11)} ${padL(r.vals.mousetrap.toFixed(0), 10)}   ${r.note}`,
  )
}
console.log(
  `\n(${QUICK ? 'BENCH_QUICK smoke run: these timings are NOT results. ' : ''}median ${WINDOWS.runs}×${WINDOWS.iters}, a keystroke = keydown + keyup, handler count asserted after every window; each (op × library) in its OWN fresh process — no library measures after another's heap/JIT debt. ns machine-dependent — the RATIO is the portable signal. Pyreon + hotkeys-js carry a scope model that tinykeys/mousetrap do not; see header for full fair-framing.)`,
)
if (sink === -1) console.log('') // defeat DCE
