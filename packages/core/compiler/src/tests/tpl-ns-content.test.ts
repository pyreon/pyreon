/**
 * Which of the two functions makes a template. `_tplNs` carries what SVG and
 * MathML need, and an app without a template that needs it does not load it, so
 * an icon in a button has to stay with `_tpl`. It is needed when something is
 * mounted INTO such content (flag 16): what is mounted asks for its namespace.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { transformJSX_JS } from '../jsx'
import { tplFlags } from './_tpl-calls'

type Native = (code: string, file: string, ssr: boolean, known: string[] | null, ...rest: unknown[]) => { code: string }

let native: Native | null = null

try {
  native = (createRequire(import.meta.url)(join(dirname(fileURLToPath(import.meta.url)), '../../native/pyreon-compiler.node')) as { transformJsx: Native }).transformJsx
} catch {
  // Not built here: the TypeScript backend alone.
}

/** The flags of the templates of a component that returns `jsx`, the same in both backends. */
function flagsOf(jsx: string): (string | null)[] {
  const src = `export const C = (props) => ${jsx}`
  const out = transformJSX_JS(src, 'c.tsx').code
  if (native !== null) expect(native(src, 'c.tsx', false, null).code).toBe(out)

  return tplFlags(out)
}

describe('`_tpl` makes a template with SVG or MathML content that nothing is mounted into', () => {
  it.each([
    ['an icon', '<svg viewBox="0 0 1 1"><path d="M0" /></svg>'],
    ['an icon in a button with an event and a text', '<button onClick={props.go}><svg><path d="M0" /></svg>{props.label}</button>'],
    ['attributes that change', '<svg class={props.c()}><path d={props.d()} /></svg>'],
    ['an event in it', '<svg><g onClick={props.go}><path d="M0" /></g></svg>'],
    ['a ref in it', '<div><svg ref={props.r}><path d="M0" /></svg></div>'],
    ['a comment in it', '<div class={props.c()}><svg>{/* no path yet */}</svg></div>'],
    ['something is mounted into HTML in it', '<svg><foreignObject><div>{props.x}</div></foreignObject></svg>'],
    ['something is mounted into a token of MathML', '<math><mi>{props.x()}</mi></math>'],
    ['an icon that takes the props of its component', '<svg {...props}><path d="M0" /></svg>'],
    ['a spread on HTML around it', '<div {...props}><svg><path d="M0" /></svg></div>'],
  ])('%s', (_, jsx) => {
    expect(flagsOf(jsx)).toEqual([null])
  })
})

describe('`_tplNs` makes one that something is mounted into', () => {
  it.each([
    ['an expression', '<svg>{props.x}</svg>', '16'],
    ['a text that changes', '<svg><text>{props.x()}</text></svg>', '16'],
    ['a condition', '<div><svg>{props.on() && <g><path d="M0" /></g>}</svg></div>', '16'],
    ['an expression in a fragment', '<svg><><g>{props.x}</g></></svg>', '16'],
    ['an expression in a row of MathML', '<math><mrow>{props.x}</mrow></math>', '16'],
    ['an expression beside a spread', '<svg {...props}><g>{props.x}</g></svg>', '16'],
    ['in a link, whose namespace is that of its place', '<a href="#"><svg><g>{props.x}</g></svg></a>', '80'],
  ])('%s', (_, jsx, flag) => {
    expect(flagsOf(jsx)[0]).toBe(flag)
  })

  it('a component that the template takes in', () => {
    const src = 'export const C = () => <div><svg class="i"><Paths /></svg></div>'
    const options = { templatizeComponentChildren: true }
    expect(tplFlags(transformJSX_JS(src, 'c.tsx', options).code)).toEqual(['16'])
  })

  it('a link in a variable that is shown in HTML', () => {
    const src = `import { url, x } from './x'\nexport const C = () => { const el = <a href={url(1)}><svg><g>{x}</g></svg></a>; return <foreignObject><div>{el}</div></foreignObject> }`
    const out = transformJSX_JS(src, 'c.tsx').code
    if (native !== null) expect(native(src, 'c.tsx', false, null).code).toBe(out)
    expect(tplFlags(out)).toContain('144')
  })
})
