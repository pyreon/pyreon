/** What the build step makes a function of, next to what `babel-preset-solid` makes one of. */
import { transformAsync } from '@babel/core'
import { compileSolid } from '../solid-reads'
import solidPreset from 'babel-preset-solid'

const EXPRESSIONS = [
  'a', '"a"', '1', '-1', 'null', 'undefined', '`a`', '`a ${b}`', 'a + b', '!a', 'a ? b : c', 'a && b', 'a ?? b', 'typeof a', 'void 0',
  'a()', 'a()()', 'a(b)', 'a?.()', 'new A()', 'new A(b())', 'a.b', 'a?.b', 'a["b"]', 'a[b]', 'a.b()', 'a?.b?.()', 'props.a', 'props.children', 'this.a',
  '`a ${b()}`', '`a ${b.c}`', 'tag`a`', 'tag`${b()}`', 'a() + 1', 'a.b + 1', '!a()', '-a.b', 'typeof a()', '"a" in b', 'a instanceof B',
  'a() ? b : c', 'a ? b() : c', 'a ? b : c.d', 'a.b ? c : d', 'a() && b', 'a && b()', 'a() || b', 'a ?? b.c', '(a, b())', '(a, b)',
  '[a, b]', '[a()]', '[...a]', '[a.b]', '{ a }', '{ a: b() }', '{ a: b.c }', '{ ...a }', '{ [a()]: 1 }', '{ a() { return b() } }', '{ get a() { return b() } }',
  '() => a()', '(b) => b.c', 'function () { return a() }', '[() => a()]', '{ a: () => b() }', 'a(() => b())', 'async () => a()',
  'a = b', 'a = b()', 'a++', 'a.b++', 'a.b = c', 'delete a.b', '/a/', '/a/.test(b)', '1n', 'import.meta.env',
  '(a())', '(a)', '(() => a())()', '/*@once*/ a()', '/* @once */ a.b', '/*@once*/ (a())', 'styles.a', 'styles[a()]', 'styles.a.b', 'styles.a()', 'String(a)', 'a.map((b) => b.c)', 'class { a = b() }',
]

const HEAD = `import * as styles from './styles'\n`

/** The text of the code without its spaces. */
const bare = (code: string | null | undefined): string => String(code).replaceAll(/\s+/g, '')

async function bySolid(jsx: string, isLive: RegExp): Promise<boolean> {
  const made = await transformAsync(`${HEAD}export const it = ${jsx}`, { filename: 'a.jsx', babelrc: false, configFile: false, presets: [[solidPreset, { generate: 'dom' }]] })

  return isLive.test(bare(made?.code).split('exportconstit=').at(-1) ?? '')
}

const PLACES: [name: string, jsx: (expression: string) => string, isLive: RegExp][] = [
  ['an attribute', (it) => `<p title={${it}} />`, /_\$effect\(/],
  ['a prop', (it) => `<Kid of={${it}} />`, /getof\(\)/],
  ['a child of a component', (it) => `<Kid>{${it}}</Kid>`, /getchildren\(\)/],
]

it.each(PLACES)('%s', async (_name, jsx, isLive) => {
  const other: string[] = []
  for (const expression of EXPRESSIONS) {
    const text = jsx(expression)
    const theirs = await bySolid(text, isLive)
    const code = bare(compileSolid(`${HEAD}export const it = ${text}`, 'a.jsx').code)
    const ours = /\{(?:_\$live\()?(?:_\$cond\()?\(\)=>\(/.test(code) || code.includes('_$cond(')
    if (theirs !== ours) other.push(`${expression}: ${theirs ? 'live' : 'once'} in Solid`)
  }
  expect(other).toEqual([])
})

const edited = (code: string, isDev = false): string => compileSolid(code, 'app/a.jsx', isDev).code

describe('the edits', () => {
  it.each([
    ['<p on:click={go} />', '<p _use0={[_$on("click"), () => (go)]} />'],
    ['<p on:click={{ handleEvent: go, passive: true }} />', '<p _use0={[_$on("click"), () => ({ handleEvent: go, passive: true })]} />'],
    ['<p oncapture:keydown={go} />', '<p _use0={[_$on("keydown", true), () => (go)]} />'],
    ['<p prop:value={a()} />', '<p _use0={[_$prop("value"), () => (a())]} />'],
    ['<p attr:title={a()} />', '<p _use0={[_$attr("title"), () => (a())]} />'],
    ['<p attr:title="a" />', '<p _use0={[_$attr("title"), () => ("a")]} />'],
    ['<p attr:title />', '<p _use0={[_$attr("title"), () => ("")]} />'],
    ['<p bool:inert={a()} />', '<p _use0={[_$attr("inert", true), () => (a())]} />'],
    ['<p bool:inert />', '<p _use0={[_$attr("inert", true), () => (true)]} />'],
    ['<p use:model={[a(), b]} />', '<p _use0={[model, () => ([a(), b])]} />'],
    ['<p use:model />', '<p _use0={[model, () => (true)]} />'],
    ['<p use:model="a" />', '<p _use0={[model, () => ("a")]} />'],
    ['<p onClick={[go, row()]} />', '<p onClick={_$bound([go, row()])} />'],
    ['<p onClick={props.go} />', '<p onClick={props.go} />'],
    ['<Kid on:click={a()} />', '<Kid on:click={_$live(() => (a()))} />'],
    ['<p {...props} id="a" />', '<p _spread0={_$spread((props))} id="a" />'],
    ['<p {...props.rest} {...more()} />', '<p _spread0={_$spread(() => (props.rest))} _spread1={_$spread(() => (more()))} />'],
    ['<Kid {...{ a }} />', '<Kid _spread0={_$spread(({ a }))} />'],
    ['<p {...{ get a() { return b() } }} />', '<p _spread0={_$spread(({ get a() { return b() } }))} />'],
    ['<p {...(a ? b : c)} />', '<p _spread0={_$spread(((a ? b : c)))} />'],
    ['<p {.../*@once*/ a()} />', '<p _spread0={_$spread((/*@once*/ a()))} />'],
    ['<p>{a() ? <A /> : <B />}</p>', '<p>{_$cond((_$test) => (_$test(0, () => !!(a())) ? <A /> : <B />))}</p>'],
    ['<p>{a() > 1 && <A />}</p>', '<p>{_$cond((_$test) => (_$test(0, () => (a() > 1)) && <A />))}</p>'],
    ['<Kid when={a() && b()} />', '<Kid when={_$live(_$cond((_$test) => (_$test(0, () => !!(a())) && b())))} />'],
    ['<Kid>{(it) => it.a}</Kid>', '<Kid>{(it) => it.a}</Kid>'],
    ['<Kid><p onClick={a().b} /></Kid>', '<Kid>{_$live(() => (<p onClick={a().b} />))}</Kid>'],
    ['<Kid><p onClick={a().b} />text</Kid>', '<Kid>{_$kids(() => <><p onClick={a().b} />text</>)}</Kid>'],
    ['<Kid of={<p {...a()} />} />', '<Kid of={_$live(() => (<p _spread0={_$spread(() => (a()))} />))} />'],
    ['<p>{/* nothing */}</p>', '<p>{/* nothing */}</p>'],
    ['<p title={a() as string}>{(b.c satisfies string)}</p>', '<p title={() => (a() as string)}>{() => ((b.c satisfies string))}</p>'],
  ])('%s', (jsx, expected) => {
    expect(compileSolid(`export const it = ${jsx}`, 'app/a.tsx').code.split('\n')[0]?.slice('export const it = '.length)).toBe(expected)
  })

  it.each([
    ['let el; const A = () => <p ref={el} />', '(_$el) => { const _$ref = el; typeof _$ref === \'function\' ? _$ref(_$el) : (el = _$el) }'],
    ['const el = () => {}; const A = () => <p ref={el} />', 'el'],
    ['const A = (props) => <p ref={props.ref} />', '(_$el) => { const _$ref = props.ref; typeof _$ref === \'function\' ? _$ref(_$el) : (props.ref = _$el) }'],
    ['const A = (props) => <p ref={props.refs?.a} />', '(_$el) => { const _$ref = props.refs?.a; typeof _$ref === \'function\' ? _$ref(_$el) : props.refs && ((props.refs).a = _$el) }'],
    ['const A = (props) => <p ref={props.refs?.[0]} />', '(_$el) => { const _$ref = props.refs?.[0]; typeof _$ref === \'function\' ? _$ref(_$el) : props.refs && ((props.refs)[0] = _$el) }'],
    ['const A = () => <p ref={(el) => go(el)} />', '(el) => go(el)'],
    ['const A = () => <p ref={make()} />', '(_$el) => { const _$ref = (make()); typeof _$ref === \'function\' && _$ref(_$el) }'],
    ['function set(el) {} const A = () => <p ref={set} />', '(_$el) => { const _$ref = set; typeof _$ref === \'function\' ? _$ref(_$el) : (set = _$el) }'],
    ['import { set } from "./a"; const A = () => <p ref={set} />', 'set'],
  ])('%s', (code, expected) => {
    expect(/ref=\{(.*)\} \/>/.exec(edited(code))?.[1]).toBe(expected)
  })

  it.each([
    ['import { SkipLink } from "@pyreon/a11y"; const A = () => <SkipLink to={a()}>{a()}</SkipLink>', '<SkipLink to={_$live(() => (a()))}>{_$place(() => (a()))}</SkipLink>'],
    ['import * as UI from "@pyreon/ui"; const A = () => <UI.Box.Row>{a() ? b : c}</UI.Box.Row>', '<UI.Box.Row>{_$place(() => (a() ? b : c))}</UI.Box.Row>'],
    ['import { Box } from "@pyreon/ui"; const A = () => <Box><p onClick={a().b} /></Box>', '<Box>{_$live(() => (<p onClick={a().b} />))}</Box>'],
    ['import { Box } from "@pyreon/ui"; const A = (props) => <Box {...props} />', '<Box _spread0={_$placed((props))} />'],
    ['import { Dynamic } from "@pyreon/solid-compat/web"; const A = () => <Dynamic>{a()}</Dynamic>', '<Dynamic>{_$live(() => (a()))}</Dynamic>'],
    ['import { Box } from "./pyreon"; const A = () => <Box>{a()}</Box>', '<Box>{_$live(() => (a()))}</Box>'],
  ])('a component of Pyreon gets one child as a function: %s', (code, expected) => {
    expect(/=> (<.*>)$/m.exec(edited(code))?.[1]).toBe(expected)
  })

  it('import what they call at the end, and nothing when they call nothing', () => {
    expect(edited('export const it = <p>{a()}</p>')).toBe('export const it = <p>{() => (a())}</p>')
    expect(edited('export const it = <Kid of={a()} />').split('\n')[1]).toBe("import { _live as _$live } from '@pyreon/solid-compat/internal'")
  })

  it('in development the file says before its first statement that it was read', () => {
    expect(edited('// a\nexport const it = <p />', true).split('\n')).toEqual([
      '// a',
      '_$seen("app/a.jsx");export const it = <p />',
      "import { _seen as _$seen } from '@pyreon/solid-compat/internal'",
    ])
    expect(edited('export const it = 1', true)).toBe('export const it = 1')
  })

  it('leave a file that does not parse to the compiler after them', () => {
    expect(edited('export const it = <p>')).toBe('export const it = <p>')
  })
})
