/**
 * A page in Solid's JSX that a number makes, and what is done to it: signals and memos, a store, conditions, lists, and components
 * with props, children, effects and state of their own, one in the other. The higher the number, the larger the page.
 *
 * It leaves out what the docs name as different. An empty list never comes in the place of another one, and what a spread reads it
 * reads in a getter: Solid would make the `fallback` of the list, or the children in the spread, anew.
 */

const SIGNALS = ['s0()', 's1()', 'st.n', 'st.user.age']
const LISTS = ['l0()', 'l1()']
const TAGS = ['div', 'section', 'span', 'em']

class Random {
  private state: number

  constructor(seed: number) {
    this.state = seed * 2654435761 + 1
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  int(below: number): number {
    return Math.floor(this.next() * below)
  }

  chance(of: number): boolean {
    return this.next() < of
  }

  pick<T>(from: readonly T[]): T {
    return from[this.int(from.length)] as T
  }

  times<T>(from: number, to: number, make: (at: number) => T): T[] {
    return Array.from({ length: from + this.int(to - from + 1) }, (_, at) => make(at))
  }

  some<T>(from: readonly T[]): T[] {
    return from.filter(() => this.chance(0.55)).toSorted(() => this.next() - 0.5)
  }
}

/** Where a piece of the page stands: what it can read there, and the first component that it may show. */
interface Place {
  reads: string[]
  from: number
  depth: number
  isPart: boolean
}

class Maker {
  private names = 0

  constructor(
    private readonly r: Random,
    private readonly parts: number,
  ) {}

  /** Something that is read, a number most of the time. */
  read({ reads }: Place): string {
    return this.r.pick(this.r.chance(0.6) ? reads.slice(-3) : reads)
  }

  private value(at: Place): string {
    const read = this.read(at)

    return this.r.pick([read, read, `${read} + 1`, `\`v\${${read}}\``, `twice(${read})`])
  }

  private test(at: Place): string {
    return `${this.read(at)} > ${this.r.int(3)}`
  }

  private below(at: Place, ...reads: string[]): Place {
    return { ...at, reads: [...at.reads, ...reads], depth: at.depth - 1 }
  }

  /** At most two, and never the same one twice. */
  private attributes(at: Place): string {
    const { r } = this
    const all = [
      () => `title={${this.value(at)}}`,
      () => `data-n={${this.value(at)}}`,
      () => r.pick([`class={${this.test(at)} ? 'on' : 'off'}`, `classList={{ on: ${this.test(at)}, big: ${this.test(at)} }}`]),
      () => `{...{ title: ${this.value(at)}, lang: ${this.value(at)} }}`,
      () => `{...(${this.test(at)} ? { id: ${this.value(at)} } : { lang: 'x' })}`,
      ...(at.isPart
        ? [
            () => '{...props}',
            () => `{...props} a={${this.test(at)} ? ${this.value(at)} : undefined}`,
            () => `{...mergeProps({ a: 'none', get title() { return ${this.value(at)} } }, props)}`,
            () => `{...splitProps(props, ['a'])[1]}`,
          ]
        : []),
    ]
    const first = r.int(all.length)

    return r
      .times(0, 2, (n) => all[(first + n * (1 + r.int(2))) % all.length]?.() ?? '')
      .map((it) => ` ${it}`)
      .join('')
  }

  private children(at: Place, from = 0): string {
    return this.r.times(from, 3, () => this.child(at)).join('')
  }

  private component(at: Place): string {
    const { r } = this
    const name = `C${at.from + r.int(this.parts - at.from)}`
    const props = ['a', 'b'].filter(() => r.chance(0.7)).map((prop) => ` ${prop}={${this.value(at)}}`).join('')
    const inside = r.chance(0.4) ? this.children(this.below(at), 1) : ''

    return inside ? `<${name}${props}>${inside}</${name}>` : `<${name}${props} />`
  }

  private list(at: Place): string {
    const { r } = this
    const row = `r${this.names++}`
    const place = `i${this.names}`
    const fallback = r.chance(0.4) ? ` fallback={${this.view(this.below(at))}}` : ''
    const say = (value: string): string => (r.chance(0.4) ? `log.push('row ' + ${value}); onCleanup(() => log.push('row gone ' + ${value})); ` : '')
    const body = (inside: Place, value: string): string => `{ ${say(value)}return ${this.view(inside)} }`

    return r.pick([
      () => `<For each={${r.pick(LISTS)}}${fallback}>{(${row}, ${place}) => ${body(this.below(at, `${place}()`, row), row)}}</For>`,
      () => `<For each={st.rows}${fallback}>{(${row}) => ${body(this.below(at, `${row}.n`), `${row}.id`)}}</For>`,
      () => `<Index each={${r.pick(LISTS)}}${fallback}>{(${row}, ${place}) => ${body(this.below(at, `${row}()`), place)}}</Index>`,
    ])()
  }

  private shown(at: Place): string {
    const { r } = this
    const fallback = r.chance(0.5) ? ` fallback={${this.view(this.below(at))}}` : ''
    const it = `w${this.names++}`

    return r.pick([
      () => `<Show when={${this.test(at)}}${fallback}>${this.children(this.below(at), 1)}</Show>`,
      () => `<Show when={${this.read(at)}}${fallback}>{(${it}) => ${this.view(this.below(at, `${it}()`))}}</Show>`,
      () => `<Show when={${this.read(at)}} keyed${fallback}>{(${it}) => ${this.view(this.below(at, it))}}</Show>`,
      () => `<Switch${fallback}>${r.times(1, 3, () => `<Match when={${this.test(at)}}>${this.child(this.below(at))}</Match>`).join('')}</Switch>`,
    ])()
  }

  /** JSX as an expression. */
  view(at: Place): string {
    const { r } = this
    const element = (): string => {
      const tag = r.pick(TAGS)

      return `<${tag}${this.attributes(at)}>${at.depth > 0 ? this.children(this.below(at)) : `{${this.value(at)}}`}</${tag}>`
    }
    if (at.depth <= 0 || r.chance(0.4)) return element()

    return r.pick([
      element,
      () => (at.from < this.parts ? this.component(at) : element()),
      () => (at.from < this.parts ? this.component(at) : element()),
      () => this.shown(at),
      () => this.list(at),
      () => `<>${this.children(this.below(at), 1)}</>`,
    ])()
  }

  private child(at: Place): string {
    const { r } = this
    if (r.chance(0.3)) return `{${this.value(at)}}`
    if (r.chance(0.15)) {
      return r.pick([
        () => 'text ',
        () => '<input />',
        () => `<input value={${this.value(at)} ?? ''} disabled={${this.test(at)}} />`,
        () => `<input {...{ value: ${this.value(at)} ?? '', disabled: ${this.test(at)} }} />`,
      ])()
    }
    if (at.isPart && r.chance(0.2)) return '{props.children}'
    if (at.depth <= 0 || r.chance(0.6)) {
      const view = this.view(at)

      // Solid's compiler refuses a fragment that stands in an element.
      return view.startsWith('<>') ? `{${view}}` : view
    }
    const inside = this.below(at)
    const row = `m${this.names++}`

    return r.pick([
      () => `{${this.test(at)} ? ${this.view(inside)} : ${this.view(inside)}}`,
      () => `{${this.test(at)} ? ${this.value(at)} : ${this.view(inside)}}`,
      () => `{${this.test(at)} && ${this.view(inside)}}`,
      () => `{${this.test(at)} && ${this.test(at)} ? ${this.view(inside)} : null}`,
      () => `{${r.pick(LISTS)}.map((${row}) => ${this.view(this.below(at, row))})}`,
      () => `{[${this.view(inside)}, ${this.value(at)}]}`,
    ])()
  }

  /** A component, or the page itself. `lines` come first in it. */
  part(name: string, from: number, depth: number, lines: string[] = []): string {
    const { r } = this
    const isPart = name !== 'App'
    const at: Place = { reads: isPart ? [...SIGNALS, 'props.a', 'props.b'] : [...SIGNALS], from, depth, isPart }
    const body = [...lines, `log.push('${name}')`]
    const add = (of: number, read: string, line: (value: string) => string): void => {
      if (!r.chance(of)) return
      body.push(line(this.value(at)))
      at.reads.push(read)
    }
    add(0.6, 'own()', () => `const [own, setOwn] = createSignal(${r.int(3)}); sets.${name}.add(setOwn); onCleanup(() => sets.${name}.delete(setOwn))`)
    add(0.4, 'memo()', (value) => `const memo = createMemo(() => ${value})`)
    add(0.3, 'once', (value) => `const once = ${value}`)
    add(0.3, 'late()', (value) => `const late = () => ${value}`)
    if (r.chance(0.5)) body.push(`onMount(() => { log.push('${name} mounted ' + ${this.value(at)}) })`)
    body.push(`onCleanup(() => log.push('${name} gone'))`)
    if (r.chance(0.6)) {
      const ends = r.chance(0.4) ? `; onCleanup(() => log.push('${name} looks away'))` : ''
      body.push(`createEffect(() => { log.push('${name} sees ' + ${this.value(at)})${ends} })`)
    }

    return `function ${name}(${isPart ? 'props' : ''}) {\n  ${body.join('\n  ')}\n  return ${this.view(at)}\n}`
  }

  private write(): string {
    const { r } = this
    const n = r.int(4)

    return r.pick([
      () => `setS0(${n})`,
      () => `setS1(${n})`,
      () => `setL0((it) => kept(it, [${r.some([1, 2, 3, 4, 5]).join(', ')}]))`,
      () => `setL1((it) => kept(it, [...it].reverse()))`,
      () => `setL1((it) => [...it, made++])`,
      () => `setSt('n', ${n})`,
      () => `setSt('user', { age: ${n} })`,
      () => `setSt('rows', (it) => it.id === ${1 + r.int(3)}, 'n', ${n})`,
      () => `setSt('rows', (it) => kept(it, [...it].reverse()))`,
      () => `setSt('rows', (it) => kept(it, it.slice(1)))`,
      () => `setSt(produce((it) => { it.rows.push({ id: made++, n: ${n} }) }))`,
      () => `for (const set of [...sets.C${r.int(this.parts)}]) set(${n})`,
    ])()
  }

  step(): string {
    const writes = this.r.times(1, 3, () => this.write()).join('; ')

    return this.r.chance(0.3) ? `() => batch(() => { ${writes} })` : `() => { ${writes} }`
  }
}

/** The module of a page: it ends with its `App`, its `steps` and its `log`. */
export function randomPage(seed: number): string {
  const r = new Random(seed)
  const parts = 1 + r.int(3)
  const depth = Math.min(4, 1 + Math.floor(seed / 40))
  const maker = new Maker(r, parts)
  const names = Array.from({ length: parts }, (_, at) => `C${at}`)

  return `import { batch, createEffect, createMemo, createSignal, For, Index, Match, mergeProps, onCleanup, onMount, Show, splitProps, Switch } from 'solid-js'
import { createStore, produce } from 'solid-js/store'
const log = []
const sets = { ${[...names, 'App'].map((name) => `${name}: new Set()`).join(', ')} }
const twice = (it) => it * 2
const kept = (old, now) => (old.length || now.length ? now : old)
let made = 10
const [s0, setS0] = createSignal(${r.int(3)})
const [s1, setS1] = createSignal(${r.int(3)})
const [l0, setL0] = createSignal([${r.some([1, 2, 3, 4]).join(', ')}])
const [l1, setL1] = createSignal([${r.some([1, 2, 3]).join(', ')}])
const [st, setSt] = createStore({ n: ${r.int(3)}, user: { age: ${r.int(3)} }, rows: [{ id: 1, n: ${r.int(3)} }, { id: 2, n: ${r.int(3)} }, { id: 3, n: ${r.int(3)} }] })
${names.map((name, at) => maker.part(name, at + 1, depth)).join('\n')}
${maker.part('App', 0, depth + 1)}
const steps = [
  ${r.times(4, 6, () => maker.step()).join(',\n  ')},
]
`
}
