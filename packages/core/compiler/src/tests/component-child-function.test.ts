/**
 * The only child of a component, when it can be a function, is written as
 * `_child(() => props.children)`: the component may call it with arguments. Which
 * expressions these are, and that both backends agree on every one.
 */
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { transformJSX_JS } from '../jsx'

type Native = { transformJsx: (source: string, filename: string, ...options: unknown[]) => { code: string } }

let native: Native | undefined

try {
  native = createRequire(import.meta.url)('../../native/pyreon-compiler.node') as Native
} catch {
  // The JavaScript backend runs without the optional addon.
}

const component = (element: string, before = ''): string => `import { signal } from '@pyreon/reactivity'
import { splitProps } from '@pyreon/core'
const Page = (props) => {
  const count = signal(0)
  const user = signal({ name: 'Ada' })
  const [own] = splitProps(props, ['children'])
  ${before}
  return ${element}
}`

/** The client, the client with templates in component children, and the server's three ways. */
const MODES = [
  [false, false, false],
  [false, false, true],
  [true, false, false],
  [true, true, false],
  [true, true, true],
] as const

/** The code of the client, after both backends gave the same for every mode. */
function compiled(source: string): string {
  const [first] = MODES.map(([ssr, ssrTemplate, templatizeComponentChildren]) => {
    const { code } = transformJSX_JS(source, 'page.tsx', { ssr, ssrTemplate, templatizeComponentChildren })
    if (native) expect(native.transformJsx(source, 'page.tsx', ssr, null, null, null, ssrTemplate, templatizeComponentChildren).code).toBe(code)

    return code
  })

  return first!
}

const IMPORT = /^import \{[^}]*\b_child\b[^}]*\} from "@pyreon\/core";$/m

describe('the only child of a component', () => {
  it.each([
    ['{props.children}', '() => props.children'],
    ['{props.render}', '() => props.render'],
    ['{props.a.b.c}', '() => props.a.b.c'],
    ['{props.list[props.at]}', '() => props.list[props.at]'],
    ['{props.more?.row}', '() => props.more?.row'],
    ['{props.more?.row!.cell}', '() => props.more?.row!.cell'],
    ['{own.children}', '() => own.children'],
    ['{(props.children as Render)!}', '() => props.children'],
    ['{kids}', '() => (props.children)', 'const kids = props.children'],
    ['{user().name}', '() => user().name'],
    ['{user.name}', '() => user().name'],
    ['{props.a ? props.b : null}', '() => props.a ? props.b : null'],
    ['{props.a ? null : props.b ? props.c : 1}', '() => props.a ? null : props.b ? props.c : 1'],
    ['{props.a ? <b /> : props.c}', '() => (props.a ? <b /> : props.c)'],
    ['{props.a ? (row) => row.name : null}', '() => props.a ? (row) => row.name : null'],
    ['{props.a ? function () { return 1 } : null}', '() => props.a ? function () { return 1 } : null'],
    ['{count() && props.children}', '() => count() && props.children'],
    ['{props.children || count()}', '() => props.children || count()'],
    ['{props.children ?? "none"}', '() => props.children ?? "none"'],
    ['\n  {/* the row */}\n  {props.children}\n', '() => props.children'],
  ])('%s can be a function', (child, accessor, before?: string) => {
    for (const tag of ['Card', 'ui.Card', 'props.as']) {
      const code = compiled(component(`<${tag} title="t">${child}</${tag}>`, before))
      expect(code).toContain(`{_child(${accessor})}`)
      expect(code).toMatch(IMPORT)
    }
  })

  it.each([
    // A call gives text nearly always. What it returns is handed on with the prop `children`.
    ['{props.render()}', '{() => props.render()}'],
    ['{props.more?.row()}', '{() => props.more?.row()}'],
    ['{count()}', '{() => count()}'],
    ['{count}', '{() => count()}'],
    ['{props.a ? count : null}', '{() => props.a ? count() : null}'],
    ['{props.a ? props.b() : props.c()}', '{() => props.a ? props.b() : props.c()}'],
    ['{props.a() ?? "none"}', '{() => props.a() ?? "none"}'],
    ['{props.children && count()}', '{() => props.children && count()}'],
    // Text, elements and lists.
    ['{props.a ? "yes" : undefined}', '{() => props.a ? "yes" : undefined}'],
    ['{props.a && <b />}', '{() => (props.a && <b />)}'],
    ['{`${props.a} px`}', '{() => `${props.a} px`}'],
    ['{props.a + 1}', '{() => props.a + 1}'],
    ['{[props.a]}', '{() => [props.a]}'],
    // Not an accessor in the first place: read once, or written as a function.
    ['{plain}', '{plain}', 'const plain = (row) => row.name'],
    ['{(row) => row.name}', '{(row) => row.name}'],
  ])('%s is written as before', (child, written, before?: string) => {
    const code = compiled(component(`<Card title="t">${child}</Card>`, before))
    expect(code).toContain(`>${written}</Card>`)
    expect(code).not.toContain('_child')
  })
})

describe('no helper', () => {
  it.each([
    ['several children, which are a list', '<Card>{props.a}{props.b}</Card>'],
    ['text beside it', '<Card>Hello {props.children}</Card>'],
    ['an element beside it', '<Card><b />{props.children}</Card>'],
    ['a spread child beside it', '<Card>{...props.list}{props.children}</Card>'],
    ['a fragment', '<Card><>{props.children}</></Card>'],
    ['an element', '<section>{props.children}</section>'],
    ['an element in a component', '<Card><section title={props.title}>{props.children}</section></Card>'],
    ['the prop `children`', '<Card children={props.children} />'],
  ])('%s', (_what, element) => {
    expect(compiled(component(element))).not.toContain('_child')
  })

  it('a component around it does not matter, the closest one does', () => {
    const code = compiled(component('<Card title={props.a}><b title={props.b}><Row at={props.c}>{props.children}</Row></b></Card>'))
    expect(code.match(/_child\(/g)).toHaveLength(1)
    expect(code).toContain('{_child(() => props.children)}</Row>')
  })
})
