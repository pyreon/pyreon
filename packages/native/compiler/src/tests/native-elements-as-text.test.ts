// An expression that gives elements, in a place where iOS and Android write a text: the build stops at the line and says what
// to write.
import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const

const app = (child: string, before = ''): string => `import { For, Show } from '@pyreon/core'
import { Button, Stack, Text } from '@pyreon/primitives'
import { computed, signal } from '@pyreon/reactivity'
interface Item { id: number; name: string }
const inFile = (item: Item) => <Text>{item.name}</Text>
function Row(props: { item: Item }) { return <Text>{props.item.name}</Text> }
export function App(props: { rows: Item[] }) {
  const items = signal<Item[]>([])
  const words = signal<string[]>([])
  const open = signal(false)
  ${before}
  return <Stack>
    ${child}
  </Stack>
}`

const compile = (child: string, before: string | undefined, target: (typeof TARGETS)[number]) => transform(app(child, before), { target, filename: '/app/App.tsx' })

/** The error of the build. Both targets say the same, but for their own name. */
function stopped(child: string, before?: string): string {
  const [ios, android] = TARGETS.map((target) => {
    try {
      compile(child, before, target)
    } catch (error) {
      return (error as Error).message.replace(`"${target}"`, 'the target')
    }

    return 'the build goes on'
  })
  expect(android).toBe(ios)

  return ios!
}

const FOR_ITEMS = (list: string, row: string, key = `${row}.id`): string => `Write \`<For each={${list}} by={(${row}) => ${key}}>{(${row}) => …}</For>\`.`

describe('a list of elements', () => {
  it.each([
    ['the elements of a signal', '{items().map((item) => <Text>{item.name}</Text>)}', FOR_ITEMS('items()', 'item')],
    ['a list of strings, where a row is its own key', '{words().map((word) => <Text>{word}</Text>)}', FOR_ITEMS('words()', 'word', 'word')],
    ['the elements of a prop', '{props.rows.map((row) => <Row item={row} />)}', FOR_ITEMS('props.rows', 'row')],
    ['rows with statements', '{items().map((item) => { const text = item.name; return <Text>{text}</Text> })}', FOR_ITEMS('items()', 'item')],
    ['in one branch of a condition', "{open() ? items().map((item) => <Text>{item.name}</Text>) : 'none'}", FOR_ITEMS('items()', 'item')],
    ['behind a condition', '{open() && items().map((item) => <Text>{item.name}</Text>)}', FOR_ITEMS('items()', 'item')],
    ['in a function, as the web takes it too', '{() => items().map((item) => <Text>{item.name}</Text>)}', FOR_ITEMS('items()', 'item')],
    ['of a list that is made there', '{items().filter((i) => i.id > 1).map((item) => <Text>{item.name}</Text>)}', FOR_ITEMS('items', 'item')],
    ['a part of it', '{items().map((item) => <Text>{item.name}</Text>).slice(0, 2)}', FOR_ITEMS('items()', 'item')],
    ['in a button', '<Button onPress={() => {}}>{words().map((word) => <Text>{word}</Text>)}</Button>', FOR_ITEMS('words()', 'word', 'word')],
    ['from a function of the file', '{items().map((item) => inFile(item))}', FOR_ITEMS('items()', 'item')],
    ['from a function of the file, by its name', '{items().map(inFile)}', FOR_ITEMS('items()', 'item')],
    ['rows that take their item apart', '{items().map(({ name }) => <Text>{name}</Text>)}', FOR_ITEMS('items()', 'item')],
  ])('%s: the build stops and names the <For>', (_, child, advice) => {
    const message = stopped(child)
    expect(message).toMatch(/gives a list of elements, which iOS and Android would show as a text that describes a view\./)
    expect(message).toContain(advice)
    expect(message).toContain('/app/App.tsx:13:')
  })

  it('of objects without an `id`: the message leaves the key open', () => {
    const message = stopped('{notes().map((note) => <Text>{note.text}</Text>)}', 'const notes = signal<{ text: string }[]>([])')
    expect(message).toContain('`<For each={notes()} by={(note) => …}>{(note) => …}</For>`, with something in `by` that is different for each row.')
  })
})

describe('an element in another expression', () => {
  it.each([
    ['a `const` that holds a list', '{rows}', 'const rows = items().map((item) => <Text>{item.name}</Text>)', '`rows` gives elements'],
    ['a `const` that holds an element', '{one}', 'const one = <Text>a</Text>', '`one` gives elements'],
    ['a `const` in a condition', '{open() ? one : null}', 'const one = <Text>a</Text>', '`one` gives elements'],
    ['a computed that holds a list', '{rows()}', 'const rows = computed(() => items().map((item) => <Text>{item.name}</Text>))', '`rows` gives elements'],
    ['a `const` of a `const`', '{two}', 'const one = [<Text>a</Text>]; const two = one', '`two` gives elements'],
    ['a `const` in a text', '<Text>{one}</Text>', 'const one = <Text>a</Text>', '`one` gives elements'],
    ['a function that holds its list first', '{rows()}', 'function rows() { const all = [<Text>a</Text>]; return all }', '`rows` gives elements'],
    ['a computed with its list in a branch', '{rows()}', 'const rows = computed(() => { if (open()) { return [<Text>a</Text>] } return [] })', '`rows` gives elements'],
    ['a function that reads what stands below it', '{all()}', 'function all() { return rows }; const rows = [<Text>a</Text>]', '`all` gives elements'],
    ['an array', '{[<Text>a</Text>, <Text>b</Text>]}', '', 'An element stands inside a text or an expression here'],
    ['a template', '{`a ${<Text>b</Text>}`}', '', 'An element stands inside a text or an expression here'],
    ['an argument', '{String(<Text>b</Text>)}', '', 'An element stands inside a text or an expression here'],
    ['an argument of a method', '{words().concat(<Text>b</Text>)}', '', 'An element stands inside a text or an expression here'],
    ['a list that is made from a length', '{Array.from({ length: 3 }, (_, at) => <Text>{at}</Text>)}', '', 'An element stands inside a text or an expression here'],
    ['a function around a condition', '{() => open() && <Text>b</Text>}', '', 'A function gives an element here'],
  ])('%s: the build stops', (_, child, before, message) => {
    expect(stopped(child, before)).toContain(`${message}, which iOS and Android would show as a text that describes a view.`)
  })

  it('a function that uses its value: the message says so', () => {
    const child = '<Show when={items()[0]}>{(item) => <Text>{item.name}</Text>}</Show>'
    expect(stopped(child)).toContain('Leave the function out, and read the value of `item` from where it comes: `{open() && <Text>…</Text>}`')
  })
})

describe('what is a view, or a value, builds as before', () => {
  it.each([
    ['an element in a condition', '{open() ? <Text>a</Text> : null}{open() && <Text>b</Text>}', ''],
    ['<For> and <Show>', '<Show when={open()}><For each={items()} by={(item) => item.id}>{(item) => <Row item={item} />}</For></Show>', ''],
    ['a list of values', "{words().map((word) => word.toUpperCase()).join(', ')}", ''],
    ['how long a list of elements is', '{items().map((item) => <Text>{item.name}</Text>).length}', ''],
    ['the same name in the row of a list', '<For each={words()} by={(one) => one}>{(one) => <Text>{one}</Text>}</For>', 'const one = <Text>a</Text>'],
  ])('%s', (_, child, before) => {
    for (const target of TARGETS) expect(compile(child, before, target).warnings).toEqual([])
  })

  // `inFile` is a view function of the file, `head` is one of the component. Each has the name of something else here.
  it.each(
    ['inFile', 'head'].flatMap((name) => [
      [`a parameter \`${name}\``, name, 'function label(own: string) { return `n ${own}` }', "label('a')"],
      [`a parameter \`${name}\` of an arrow`, name, 'const label = (own: string) => `n ${own}`', "label('a')"],
      [`a local \`${name}\``, name, "function label() { const own = 'x'; return `n ${own}` }", 'label()'],
      [`a local \`${name}\` that is returned`, name, "function label() { const own = 'x'; return own }", 'label()'],
      [`a local \`${name}\` of a block`, name, "function label() { if (open()) { const own = 'x'; return own } return 'y' }", 'label()'],
      [`a local \`${name}\` of a computed`, name, "const label = computed(() => { const own = 'x'; return own })", 'label()'],
    ]),
  )('%s, beside the view function', (_, name, label, read) => {
    const before = (own: string): string => `const head = (text: string) => <Text>{text}</Text>; ${label.replaceAll('own', own)}`
    const child = `<Text>{${read}}</Text>{head('b')}<For each={items()} by={(item) => item.id}>{(item) => inFile(item)}</For>`
    for (const target of TARGETS) {
      const { code, warnings } = compile(child, before(name), target)
      expect(code).toBe(compile(child, before('own'), target).code.replaceAll(/\bown\b/g, name))
      expect(warnings).toEqual([])
    }
  })

  it('a list for the web alone', () => {
    const child = '<Web>{items().map((item) => <Text>{item.name}</Text>)}</Web>'
    for (const target of TARGETS) expect(transform(app(child).replace('{ Button,', '{ Button, Web,'), { target }).warnings).toEqual([])
  })
})
