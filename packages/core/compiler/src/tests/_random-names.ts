/**
 * Random component programs for the rule which names in an expression stand for a
 * const from the props (or for a signal). A program declares `item` in the component
 * and then uses it, or declares another `item`, in every kind of scope and pattern.
 *
 * Each use is a call `save(<number>, <use>)`, so a use is found again in the compiled
 * code by its number. The same seed always gives the same program.
 */
type Random = () => number

/** mulberry32: a small generator with a seed. */
function seeded(seed: number): Random {
  let a = seed | 0

  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const USES = [
  'item', 'item', 'item', 'item.x', 'item?.x', 'item?.[0]', '`a${item}`', '{ item: item }', '{ item: 1 }', '{ [item]: 1 }',
  '[...item]', '{ ...item }', 'item ?? 0', 'typeof item', 'ok ? item : 0', 'item as any', 'item!', '(0, item)', 'o.item',
  'o[item]', 'tag`x${item}`', 'new item.K()', 'item.go(1)', '!item', 'item satisfies any',
]

const USES_IN_JSX = [
  '<i>{item}</i>', '<i title={item}></i>', '<i class={item}>x</i>', '<Row a={item} />', '<Row>{item}</Row>', '<Row {...item} />',
  '<i {...item}></i>', '<i style={{ color: item }}></i>', '<i>a {item} b {item.x}</i>', '<i>{() => item}</i>', '<i>{ok ? item : 0}</i>',
  '<i>{ok && <u>{item}</u>}</i>', '<i onClick={() => go(item)}></i>', '<input value={item} />', '<Show when={item}>{item}</Show>',
]

const DEEPEST = 4

export interface RandomProgram {
  code: string
  /** How many uses the program has; they are numbered from 0. */
  uses: number
}

/** `declared` is the initializer of the component's `item`; `jsx` puts most uses into elements. */
export function randomProgram(seed: number, declared: string, jsx: boolean): RandomProgram {
  const random = seeded(seed)
  const one = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!
  /** One of the ways to go on, made only when it is chosen. */
  const oneOf = (...ways: (() => string)[]): string => one(ways)()
  const chance = (p: number): boolean => random() < p
  let uses = 0
  let others = 0

  const other = (): string => `other${others++}`
  const name = (): string => (chance(0.6) ? 'item' : other())
  const use = (): string => `save(${uses++}, ${jsx && chance(0.6) ? one(USES_IN_JSX) : one(USES)})`

  const pattern = (n = name()): string =>
    oneOf(
      () => n,
      () => n,
      () => `{ ${n} }`,
      () => `{ a: ${n} }`,
      () => `{ ${n} = 1 }`,
      () => `{ item: ${n === 'item' ? other() : n} }`,
      () => `{ a: { ${n} } }`,
      () => `{ ...${n} }`,
      () => `[${n}]`,
      () => `[, ${n} = ${use()}]`,
      () => `[${other()}, ...${n}]`,
      () => `{ ${other()} = ${use()}, ${n} }`,
    )

  const params = (depth: number): string =>
    oneOf(
      () => '',
      () => pattern(),
      () => pattern(),
      () => `${pattern()}, ${pattern(other())}`,
      () => `${pattern(other())} = ${expression(depth + 1)}`,
      () => `...${one(['item', '[item]', '{ length: item }'])}`,
      () => `${other()} = ${expression(depth + 1)}, ${pattern()}`,
    )

  const block = (depth: number): string => {
    const count = 1 + Math.floor(random() * 3)

    return `{ ${Array.from({ length: count }, () => statement(depth + 1)).join(' ')} }`
  }

  const element = (depth: number): string =>
    oneOf(
      () => `<b title={${expression(depth + 1)}}>{${expression(depth + 1)}}</b>`,
      () => `<Row a={${expression(depth + 1)}} {...rest}>{${expression(depth + 1)}}</Row>`,
      () => `<Row render={(${params(depth)}) => ${expression(depth + 1)}} />`,
      () => `<For each={list} by={(i) => i}>{(${pattern()}) => <i>{${expression(depth + 1)}}</i>}</For>`,
      () => `<p>{(${params(depth)}) => ${expression(depth + 1)}}</p>`,
    )

  const expression = (depth: number): string => {
    if (depth > DEEPEST || chance(0.3)) return use()

    return oneOf(
      () => `((${params(depth)}) => ${expression(depth + 1)})`,
      () => `((${params(depth)}) => ${block(depth)})`,
      () => `(function ${one(['', 'item', 'fn'])}(${params(depth)}) ${block(depth)})`,
      () => `(async function* ${one(['', 'item'])}(${params(depth)}) ${block(depth)})`,
      () => `(class ${one(['', 'item', 'K'])} { ${one(['static ', ''])}${one(['item', 'p', `[${expression(depth + 1)}]`])} = ${expression(depth + 1)}; ${one(['go', 'item', 'get v', 'static go'])}() ${block(depth)} })`,
      () => `(class ${one(['', 'item'])} extends mix(${expression(depth + 1)}) { static ${block(depth)} })`,
      () => `[${expression(depth + 1)}, ${expression(depth + 1)}]`,
      () => `(ok ? ${expression(depth + 1)} : ${expression(depth + 1)})`,
      () => `(ok && ${expression(depth + 1)})`,
      () => `({ go(${params(depth)}) ${block(depth)}, item: ${expression(depth + 1)}, get v() ${block(depth)} })`,
      () => `({ ...${expression(depth + 1)}, k: ${expression(depth + 1)} })`,
      () => `list.map((${params(depth)}) => ${expression(depth + 1)})`,
      () => `list.map((${params(depth)}) => <li class={${expression(depth + 1)}}>{${expression(depth + 1)}}</li>)`,
      () => element(depth),
      () => element(depth),
      () => `run(${expression(depth + 1)}, ${expression(depth + 1)})`,
      () => `\`t\${${expression(depth + 1)}}\``,
      () => `o?.f?.(${expression(depth + 1)})`,
    )
  }

  const kind = (): string => one(['const', 'let', 'var'])

  const statement = (depth: number): string => {
    if (depth > DEEPEST) return `${use()};`

    return oneOf(
      () => `${expression(depth + 1)};`,
      () => `${expression(depth + 1)};`,
      () => `${kind()} ${pattern()} = ${expression(depth + 1)};`,
      () => `${kind()} ${pattern()} = ${expression(depth + 1)};`,
      () => block(depth),
      () => `if (${expression(depth + 1)}) ${block(depth)} else ${use()};`,
      () => `for (${kind()} ${pattern()} of ${expression(depth + 1)}) ${block(depth)}`,
      () => `for (${kind()} ${name()} in ${expression(depth + 1)}) ${use()};`,
      () => `for (${one(['let', 'var'])} ${pattern()} = ${expression(depth + 1)}; ${use()}; ${use()}) ${block(depth)}`,
      () => `for (o.x of ${expression(depth + 1)}) ${block(depth)}`,
      () => `while (${use()}) ${block(depth)}`,
      () => `do ${block(depth)} while (${use()});`,
      () => `switch (${expression(depth + 1)}) { case ${use()}: ${statement(depth + 1)} break; case 2: ${block(depth)} default: ${statement(depth + 1)} }`,
      () => `switch (${use()}) { case 1: ${kind()} ${pattern()} = 1; ${use()}; break; default: ${use()}; }`,
      () => `try ${block(depth)} catch ${block(depth)}`,
      () => `try ${block(depth)} catch (${pattern()}) ${block(depth)} finally ${block(depth)}`,
      () => `item: for (;;) { ${expression(depth + 1)}; break item }`,
      () => `function ${name()}(${params(depth)}) ${block(depth)}`,
      () => `class ${name()} { go(${params(depth)}) ${block(depth)} }`,
      () => `enum ${chance(0.5) ? name() : `E${others++}`} { item = 1, next = 2 }`,
      () => `{ interface I { item: string } ${use()} }`,
      () => `{ type T = typeof item; let v: T = ${use()} }`,
      () => `throw ${expression(depth + 1)};`,
    )
  }

  const returned = oneOf(
    () => `<button onClick={() => ${block(1)}}>go</button>`,
    () => `<button onClick={(${params(3)}) => ${expression(1)}}>go</button>`,
    () => `<p>{${expression(1)}}</p>`,
    () => `<p class={${expression(1)}}>{${expression(1)}}</p>`,
    () => `<p>{(() => ${block(1)})()}</p>`,
    () => `<Row a={${expression(1)}}>{${expression(1)}}</Row>`,
    () => `<ul>{list.map((${params(1)}) => <li onClick={() => ${block(2)}}>{${expression(2)}}</li>)}</ul>`,
    () => `<Show when={${expression(2)}}>{() => ${expression(1)}}</Show>`,
  )

  return { code: `export function App(props) { const item = ${declared}; return ${returned} }`, uses }
}
