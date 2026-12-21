import { _noopDispose } from '@pyreon/reactivity/internal'

// ─── Template cleanup helpers ───────────────────────────────────────────────
// A compiled template with several disposers returns ONE cleanup that runs
// them all. Written inline as `return () => { __d0(); __d1() }`, that closure
// is created inside the bind arrow, so its context chain reaches the
// COMPONENT function's context: it kept the component's `props` and every
// local the body captured alive for the template's whole lifetime, even when
// no binding read them. Built here instead, the closure's context holds only
// the disposers and chains to this module. Same disposal order as the arrow.
//
// A static setter that bound nothing returns the shared `_noopDispose` (#5182
// review). Each helper drops those: with no real disposer left it returns
// `_noopDispose` (which `_tpl` turns into "no cleanup"), with one it returns
// that one, and only with two or more does it allocate a closure
// (`_disposeN` hands two to four survivors to the fixed-arity helpers). A template
// whose static values are never functions therefore costs what it did before
// its setters returned disposers.

/** @internal Compiler-emitted: cleanup for a template with two disposers. */
export function _dispose2(a: () => void, b: () => void): () => void {
  if (a === _noopDispose) return b
  if (b === _noopDispose) return a

  return () => {
    a()
    b()
  }
}

/** @internal Compiler-emitted: cleanup for a template with three disposers. */
export function _dispose3(a: () => void, b: () => void, c: () => void): () => void {
  if (a === _noopDispose) return _dispose2(b, c)
  if (b === _noopDispose) return _dispose2(a, c)
  if (c === _noopDispose) return _dispose2(a, b)

  return () => {
    a()
    b()
    c()
  }
}

/** @internal Compiler-emitted: cleanup for a template with four disposers. */
export function _dispose4(a: () => void, b: () => void, c: () => void, d: () => void): () => void {
  if (a === _noopDispose) return _dispose3(b, c, d)
  if (b === _noopDispose) return _dispose3(a, c, d)
  if (c === _noopDispose) return _dispose3(a, b, d)
  if (d === _noopDispose) return _dispose3(a, b, c)

  return () => {
    a()
    b()
    c()
    d()
  }
}

/** @internal Compiler-emitted: cleanup for a template with five or more disposers. */
export function _disposeN(ds: (() => void)[]): () => void {
  const live = ds.filter((d) => d !== _noopDispose)
  const [a = _noopDispose, b = _noopDispose, c = _noopDispose, d = _noopDispose] = live
  // Up to four left: the fixed-arity helpers (none → `_noopDispose`, one →
  // itself), so a row whose statics bound nothing retains what the same
  // template without them retains: no array, no loop closure.
  if (live.length <= 2) return _dispose2(a, b)
  if (live.length === 3) return _dispose3(a, b, c)
  if (live.length === 4) return _dispose4(a, b, c, d)

  return () => {
    for (let i = 0; i < live.length; i++) (live[i] as () => void)()
  }
}
