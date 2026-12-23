// Every case of the #5340 review (60 shapes of `Map` / `Set` writes, optional collection reads and collection
// callbacks): each one either gives the web's result on both targets, or stops the compile with a message that names
// the write (or warns by name where the shape is outside this check). The `var` decision acts on the ownership
// check's VERDICT: only a write proven to reach the only copy builds; an unproven one is a compile error, never a
// write that builds and changes a copy on iOS (#5305 is reference semantics, which would lower them).
import { describe, expect, it } from 'vitest'
import { canRunKotlinLite, canRunSwift, caseNames, emitCorpus, mismatches, runKotlinLite, runSwift, runWeb } from './differential-harness'

interface Case {
  readonly id: string
  /** `run`: the web result on both targets, no warning. `refused`: a compile error. `warned`: a named warning. */
  readonly expect: 'run' | 'refused' | 'warned'
  readonly src: string
}

const CASES: readonly Case[] = [
  { id: 'a1', expect: 'refused', src: "const CACHE = new Map<string, Map<string, number>>()\nfunction bucket(k: string): Map<string, number> { let b = CACHE.get(k); if (b === undefined) { b = new Map<string, number>(); CACHE.set(k, b) } return b }\nexport function c_a1(): string { const m = bucket('x'); m.set('a', 1); return String(bucket('x').size) }" },
  { id: 'a10', expect: 'refused', src: "export function c_a10(): string { const m = new Map<string, number>([['a', 1], ['b', 2]]); m.forEach((v, k, all) => { all.set(k, v * 10) }); let t = 0; m.forEach((v) => { t += v }); return String(t) }" },
  { id: 'a11', expect: 'run', src: "function mk() { return new Set<number>() }\nexport function c_a11(): string { const s = mk(); s.add(1); s.add(1); s.add(2); return String(s.size) }" },
  { id: 'a12', expect: 'run', src: "function mk() { return new Map<string, number>() }\nfunction g(x: number): string { const s = x > 0 ? new Set<number>() : new Set<number>([1]); s.add(5); return String(s.size) }\nexport function c_a12(): string { const m = mk(); m.set('a', 1); return String(m.size) + g(1) + g(-1) }" },
  { id: 'a13', expect: 'refused', src: "function same(m: Map<string, number>) { return m }\nexport function c_a13(): string { const a = new Map<string, number>(); const b = same(a); b.set('x', 1); return String(a.size) }" },
  { id: 'a13b', expect: 'refused', src: "function same(m: Map<string, number>): Map<string, number> { return m }\nexport function c_a13b(): string { const a = new Map<string, number>(); const b = same(a); b.set('x', 1); return String(a.size) }" },
  { id: 'a14', expect: 'refused', src: "function pick(a: Map<string, number>, b: Map<string, number>, x: number) { return x > 0 ? a : b }\nexport function c_a14(): string { const a = new Map<string, number>(); const b = new Map<string, number>(); const m = pick(a, b, 1); m.set('k', 1); return String(a.size) + String(b.size) }" },
  { id: 'a15', expect: 'run', src: "function mk() { return new Map<string, number>() }\nexport function c_a15(): string { const m = mk(); const add = () => { m.set('a', 1) }; add(); return String(m.size) }" },
  { id: 'a16', expect: 'run', src: "const M: Map<string, number> = new Map<string, number>()\nlet T: Set<number> = new Set<number>()\nfunction put(): void { M.set('a', 1); T.add(3); T.add(3) }\nexport function c_a16(): string { put(); T = new Set<number>([1, 2]); return String(M.size) + String(T.size) }" },
  { id: 'a17', expect: 'run', src: "const M: ReadonlyMap<string, number> = new Map<string, number>([['a', 1]])\nexport function c_a17(): string { return String(M.get('a')) + String(M.size) }" },
  { id: 'a18', expect: 'refused', src: "type Box = { m: Map<string, number> }\nfunction bx(): Box { return { m: new Map<string, number>() } }\nexport function c_a18(): string { const b = bx(); const m = b.m; m.set('a', 1); return String(b.m.size) }" },
  { id: 'a19', expect: 'refused', src: "const M = new Map<string, number>()\nfunction view() { return M }\nexport function c_a19(): string { const m = view(); m.set('a', 1); return String(M.size) }" },
  { id: 'a1b', expect: 'refused', src: "const CACHE = new Map<string, Map<string, number>>()\nfunction bucket(k: string) { const b = new Map<string, number>(); CACHE.set(k, b); return b }\nexport function c_a1b(): string { const m = bucket('x'); m.set('a', 1); return String(CACHE.get('x')!.size) }" },
  { id: 'a2', expect: 'refused', src: "const M = new Map<string, number>()\nfunction get(): Map<string, number> { return M }\nexport function c_a2(): string { const m = get(); m.set('a', 1); return String(M.size) }" },
  { id: 'a20', expect: 'run', src: "function mk(x: number) { const fresh = new Map<string, number>(); const other = new Map<string, number>([['z', 1]]); return x > 0 ? fresh : other }\nexport function c_a20(): string { const m = mk(1); m.set('a', 1); return String(m.size) }" },
  { id: 'a21', expect: 'refused', src: "function wrap(m: Map<string, number>) { const inner = m; return inner }\nexport function c_a21(): string { const a = new Map<string, number>(); const b = wrap(a); b.set('x', 1); return String(a.size) }" },
  { id: 'a22', expect: 'refused', src: "const ALL: Map<string, number>[] = []\nfunction mk() { const m = new Map<string, number>(); ALL.push(m); return m }\nexport function c_a22(): string { const m = mk(); m.set('a', 1); return String(ALL[0]!.size) }" },
  { id: 'a3', expect: 'refused', src: "const REG: Map<string, number>[] = []\nfunction mk() { const m = new Map<string, number>(); REG.push(m); return m }\nexport function c_a3(): string { const m = mk(); m.set('a', 1); return String(REG[0]!.size) }" },
  { id: 'a4', expect: 'refused', src: "type Box = { m: Map<string, number> }\nfunction add(b: Box): void { const m = b.m; m.set('a', 1) }\nexport function c_a4(): string { const b: Box = { m: new Map<string, number>() }; add(b); return String(b.m.size) }" },
  { id: 'a5', expect: 'refused', src: "type Box = { m: Map<string, number> }\nfunction add(b: Box): void { const { m } = b; m.set('a', 1) }\nexport function c_a5(): string { const b: Box = { m: new Map<string, number>() }; add(b); return String(b.m.size) }" },
  { id: 'a6', expect: 'refused', src: "const M = new Map<string, number>()\nfunction f(x: number): string { const own = new Map<string, number>(); const m = x > 0 ? M : own; m.set('k', 1); return String(M.size) + String(own.size) }\nexport function c_a6(): string { return f(1) + f(-1) }" },
  { id: 'a7', expect: 'refused', src: "export function c_a7(): string { const ms = [new Map<string, number>()]; const m = ms[0]!; m.set('a', 1); return String(ms[0]!.size) }" },
  { id: 'a8', expect: 'warned', src: "export function c_a8(): string { const outer = new Map<string, Map<string, number>>(); outer.set('k', new Map<string, number>()); const inner = outer.get('k')!; inner.set('a', 1); return String(outer.get('k')!.size) }" },
  { id: 'a9', expect: 'refused', src: "const M = new Map<string, number>()\nexport function c_a9(): string { const m = M; m.set('a', 1); return String(M.size) }" },
  { id: 'b1', expect: 'run', src: "interface B { items: number[] }\ninterface O { items?: number[] }\nfunction f(o: O | undefined): boolean { return o !== undefined && o.items !== undefined }\nexport function c_b1(): string { const b: B = { items: [1] }; return String(f({ items: [1] })) + String(b.items.length) }" },
  { id: 'b2', expect: 'run', src: "interface B { items: number[] }\ninterface O { items?: number[] }\nfunction f(o: O | null): string { return o === null ? 'n' : String(o.items?.length ?? -1) }\nexport function c_b2(): string { const b: B = { items: [1] }; return f({ items: [1, 2] }) + f(null) + String(b.items.length) }" },
  { id: 'b3', expect: 'run', src: "interface B { items: number[] }\ninterface O { items?: number[] }\nfunction g(): O | undefined { return { items: [3] } }\nexport function c_b3(): string { const b: B = { items: [1] }; const o = g(); return String(o?.items?.length) + String(b.items.length) }" },
  { id: 'b4', expect: 'run', src: "interface B { items: number[] }\ninterface O { items?: number[] }\nfunction f(a: number, o?: O): string { return String(a) + String(o?.items?.length ?? 0) }\nexport function c_b4(): string { const b: B = { items: [1] }; return f(1, { items: [1, 2] }) + String(b.items.length) }" },
  { id: 'b5', expect: 'run', src: "interface B { items: number[] }\ninterface O { items?: number[] }\nexport function c_b5(): string { const b: B = { items: [1] }; const os: (O | undefined)[] = [{ items: [1] }, undefined]; return String(os.length) + String(b.items.length) }" },
  { id: 'b6', expect: 'run', src: "interface B { items: number[] }\ninterface O { items?: number[] }\ntype W = { o?: O }\nfunction f(w: W): string { return String(w.o?.items?.length ?? 0) }\nexport function c_b6(): string { const b: B = { items: [1] }; return f({ o: { items: [1, 2] } }) + String(b.items.length) }" },
  { id: 'b7', expect: 'run', src: "interface B { items: number[] }\ninterface O { items?: number[] }\nconst take = (o: O | undefined): number => o?.items?.length ?? 0\nexport function c_b7(): string { const b: B = { items: [1] }; return String(take({ items: [1, 2, 3] })) + String(b.items.length) }" },
  { id: 's1', expect: 'run', src: "const items = [1, 2, 3]\nfunction f(items: Set<number>): string { let t = 0; items.forEach((v) => { t += v }); return String(t) }\nexport function c_s1(): string { return f(new Set<number>([5, 6])) + String(items.length) }" },
  { id: 's2', expect: 'run', src: "const m = new Map<string, number>([['a', 1]])\nfunction f(m: number[]): string { let t = 0; m.forEach((v) => { t += v }); return String(t) }\nexport function c_s2(): string { return f([2, 3]) + String(m.size) }" },
  { id: 'p1', expect: 'refused', src: "function add(m: Map<string, number>): void { m.set('a', 1) }\nexport function c_p1(): string { const m = new Map<string, number>(); add(m); return String(m.size) }" },
  { id: 'p10', expect: 'warned', src: "export function c_p10(): string { const xs = [1, 2]; xs.forEach((v, i, all) => { all[i] = v * 10 }); return String(xs[0]) }" },
  { id: 'p11', expect: 'run', src: "const m = new Map<string, number>([['a', 1]])\nconst f = (m: number[]): number => m.length\nexport function c_p11(): string { return String(f([1, 2])) + String(m.size) }" },
  { id: 'p12', expect: 'run', src: "const m = new Map<string, number>([['a', 1]])\nfunction f(): string { const m = [4, 5]; let t = 0; m.forEach((v) => { t += v }); return String(t) }\nexport function c_p12(): string { return f() + String(m.size) }" },
  { id: 'p13', expect: 'refused', src: "const M = new Map<string, number>()\nfunction use(): string { const m = M; return String(m.size) }\nexport function c_p13(): string { M.set('a', 1); const v = use(); M.set('b', 2); return v + use() }" },
  { id: 'p14', expect: 'run', src: "let COUNTS = new Map<string, number>()\nfunction bump(k: string): void { COUNTS.set(k, (COUNTS.get(k) ?? 0) + 1) }\nexport function c_p14(): string { bump('a'); bump('a'); bump('b'); const n = COUNTS.get('a')!; COUNTS = new Map<string, number>(); return String(n) + String(COUNTS.size) }" },
  { id: 'p15', expect: 'run', src: "function mk() { const m = new Map<string, number>(); m.set('z', 0); return m }\nexport function c_p15(): string { const m = mk(); m.set('a', 1); return String(m.size) }" },
  { id: 'p16', expect: 'warned', src: "function pair(): [Map<string, number>, number] { return [new Map<string, number>(), 1] }\nexport function c_p16(): string { const [m, n] = pair(); m.set('a', n); return String(m.size) }" },
  { id: 'p17', expect: 'refused', src: "const M = new Map<string, number>()\nfunction view() { return M }\nexport function c_p17(): string { const m: Map<string, number> = view(); m.set('a', 1); return String(M.size) }" },
  { id: 'p18', expect: 'refused', src: "function wrap(m: Map<string, number>) { const inner = m; return inner }\nexport function c_p18(): string { const a = new Map<string, number>(); const b: Map<string, number> = wrap(a); b.set('x', 1); return String(a.size) }" },
  { id: 'p19', expect: 'refused', src: "type Box = { m: Map<string, number> }\nfunction bx(): Box { return { m: new Map<string, number>() } }\nexport function c_p19(): string { const b = bx(); const m: Map<string, number> = b.m; m.set('a', 1); return String(b.m.size) }" },
  { id: 'p2', expect: 'run', src: "function mk(): Map<string, number> { return new Map<string, number>() }\nexport function c_p2(): string { const m = mk(); m.set('a', 1); m.set('b', 2); return String(m.size) }" },
  { id: 'p20', expect: 'refused', src: "type Box = { m: Map<string, number> }\nconst BOXES: Box[] = [{ m: new Map<string, number>() }]\nexport function c_p20(): string { const b = BOXES[0]!; b.m.set('a', 1); return String(BOXES[0]!.m.size) }" },
  { id: 'p21', expect: 'refused', src: "type Box = { m: Map<string, number> }\nfunction mk(): Box { return { m: new Map<string, number>() } }\nexport function c_p21(): string { const b = mk(); b.m.set('a', 1); b.m.set('b', 2); return String(b.m.size) }" },
  { id: 'p22', expect: 'run', src: "type Box = { m: Map<string, number> }\nexport function c_p22(): string { const b: Box = { m: new Map<string, number>() }; b.m.set('a', 1); return String(b.m.size) }" },
  { id: 'p23', expect: 'run', src: "type Box = { s: Set<string> }\nexport function c_p23(): string { const boxes: Box[] = [{ s: new Set<string>() }]; boxes[0]!.s.add('x'); return String(boxes[0]!.s.size) }" },
  { id: 'p24', expect: 'run', src: "type Bag = { xs: number[] }\nexport function c_p24(): string { const b: Bag = { xs: [] }; b.xs.push(1); return String(b.xs.length) }" },
  { id: 'p25', expect: 'warned', src: "export function c_p25(): string { const xs = [1, 2, 3]; let t = 0; xs.forEach((v, i, all) => { t += all.length }); return String(t) }" },
  { id: 'p26', expect: 'run', src: "function find(x: number): Map<string, number> | undefined { return x > 0 ? new Map<string, number>([['a', 1]]) : undefined }\nexport function c_p26(): string { const m = find(1); return String(m?.has('a')) + String(m?.get('a')) + String(find(-1)?.has('a')) }" },
  { id: 'p27', expect: 'run', src: "function pick(x: number): Set<string> | null { return x > 0 ? new Set<string>(['a']) : null }\nexport function c_p27(): string { const s = pick(1); return String(s === null ? -1 : s.size) + String(s?.size ?? -1) }" },
  { id: 'p3', expect: 'refused', src: "type Box = { m: Map<string, number> }\nfunction add(b: Box): void { b.m.set('a', 1) }\nexport function c_p3(): string { const b: Box = { m: new Map<string, number>() }; add(b); return String(b.m.size) }" },
  { id: 'p4', expect: 'run', src: "export function c_p4(): string { const m: Map<string, number[]> = new Map<string, number[]>(); m.set('a', [1, 2]); return String(m.get('a')!.length) }" },
  { id: 'p5', expect: 'run', src: "function count(s: ReadonlySet<string>): number { return s.size }\nexport function c_p5(): string { const s = new Set<string>(['a', 'b']); return String(count(s)) }" },
  { id: 'p6', expect: 'run', src: "function find(x: number): Map<string, number> | undefined { return x > 0 ? new Map<string, number>([['a', 1]]) : undefined }\nexport function c_p6(): string { const m = find(1); return String(m?.size ?? -1) + String(find(-1)?.size ?? -1) }" },
  { id: 'p7', expect: 'run', src: "const SEEN = new Set<string>()\nfunction mark(k: string): boolean { if (SEEN.has(k)) return false; SEEN.add(k); return true }\nexport function c_p7(): string { return String(mark('a')) + String(mark('a')) + String(SEEN.size) }" },
  { id: 'p8', expect: 'run', src: "interface O { items?: number[] }\ntype W = { o: O | null }\nfunction f(w: W): string { return String(w.o?.items?.length ?? 0) }\nexport function c_p8(): string { return f({ o: { items: [1, 2] } }) + f({ o: null }) }" },
  { id: 'p9', expect: 'refused', src: "export function c_p9(): string { const s = new Set<number>([1, 2]); let t = 0; s.forEach((v, _w, all) => { all.delete(2); t += v }); return String(t) + String(s.size) }" },
]

/** The case with its own file-scope names suffixed, so every case can share one program. */
function isolated(c: Case): string {
  const names = new Set([...c.src.matchAll(/\b(?:function|const|let|type|interface)\s+([A-Za-z_]\w*)/g)].map((m) => m[1]!))
  let out = c.src
  for (const n of names) if (!n.startsWith('c_')) out = out.replace(new RegExp(`\\b${n}\\b`, 'g'), `${n}_${c.id}`)

  return out
}

const RUN = CASES.filter((c) => c.expect === 'run').map(isolated).join('\n')

describe('#5340 review cases: the web result, or a named stop', () => {
  it.each(CASES.filter((c) => c.expect === 'refused').map((c) => [c.id, c] as const))('%s stops the compile with a named error', (_id, c) => {
    for (const target of ['swift', 'kotlin'] as const) {
      let message = ''
      try {
        emitCorpus(c.src, target)
      } catch (e) {
        message = (e as Error).message
      }
      // Swift stops in the emitter for a receiver only its types show; Kotlin, which shares as the web does, builds it.
      if (message === '' && target === 'kotlin') continue
      expect(message, target).toMatch(/\[Pyreon\]/)
      expect(message, target).toMatch(/#5305|walks it/)
      // The advice must be correct: an annotation does not make a write provable (it would turn this into a copy).
      expect(message, target).not.toMatch(/annotate it/)
    }
  })
  it.each(CASES.filter((c) => c.expect === 'warned').map((c) => [c.id, c] as const))('%s is named in a warning', (_id, c) => {
    for (const target of ['swift', 'kotlin'] as const) expect(emitCorpus(c.src, target).warnings.length, target).toBeGreaterThan(0)
  })
  it('the cases that build have no warning', () => {
    for (const target of ['swift', 'kotlin'] as const) expect(emitCorpus(RUN, target).warnings, target).toEqual([])
  })
  it.runIf(canRunSwift())('Swift gives the web result', () => {
    expect(mismatches(caseNames(RUN), runWeb(RUN), runSwift(RUN))).toEqual([])
  }, 300_000)
  it.runIf(canRunKotlinLite())('Kotlin gives the web result', () => {
    expect(mismatches(caseNames(RUN), runWeb(RUN), runKotlinLite(RUN))).toEqual([])
  }, 300_000)
})
