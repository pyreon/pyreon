/**
 * The sanitizer comes with the `innerHTML` prop.
 *
 * The runtime cleans what `innerHTML` receives, with a sanitizer that only
 * the modules import that need it. The plugin adds that import, and it is the
 * one import where finding too little does harm: the page then throws in
 * every browser without a sanitizer of its own. So these specs go through the
 * ways a value can take to the prop, in a production build and in dev, and
 * `side-effect-imports.test.ts` builds and runs some of them.
 */
import { describe, expect, it } from 'vitest'
import pyreonPlugin from '../index'

type Transform = (
  this: { warn: () => void; resolve: () => Promise<null> },
  code: string,
  id: string,
) => Promise<{ code: string } | undefined>

async function transform(command: 'build' | 'serve', code: string): Promise<string> {
  const plugin = pyreonPlugin()
  const config = plugin.config as (user: object, env: object) => unknown
  config({ root: '/app' }, { command })
  const out = await (plugin.transform as unknown as Transform).call(
    { warn() {}, resolve: async () => null },
    code,
    '/app/src/a.tsx',
  )

  return out?.code ?? code
}

const SANITIZER = "import '@pyreon/runtime-dom/sanitizer';"

const SIGNAL = "import { signal } from '@pyreon/reactivity'\nconst html = signal('<b>x</b>')\n"

const PASSED: [string, string][] = [
  // An element of its own, or one hole in a template.
  ['a string', 'export const A = () => <div innerHTML="<b>x</b>" />'],
  ['a value', 'export const A = (p) => <div innerHTML={p.html} />'],
  ['a call', 'export const A = () => <div innerHTML={render()} />'],
  ['a signal', `${SIGNAL}export const A = () => <div innerHTML={html} />`],
  ['a signal that is called', `${SIGNAL}export const A = () => <div innerHTML={html()} />`],
  ['an accessor', `${SIGNAL}export const A = () => <div innerHTML={() => html()} />`],
  ['no value', 'export const A = () => <X innerHTML />'],
  [
    'spaces and a line break around the name',
    'export const A = (p) => <div\n  innerHTML\n  = {p.html} />',
  ],
  [
    'an element inside a template',
    'export const A = (p) => <main><h1>t</h1><p class="x" innerHTML={p.html} /></main>',
  ],
  [
    'an element next to static ones',
    'export const A = () => <ul><li>a</li><li innerHTML="<b>x</b>" /></ul>',
  ],
  ['an svg element', 'export const A = (p) => <svg viewBox="0 0 8 8" innerHTML={p.icon} />'],
  [
    'the element behind a URL in JSX text',
    'export const A = (p) => <div>https://pyreon.dev <p innerHTML={p.html} /></div>',
  ],
  [
    'the element behind an apostrophe in JSX text',
    "export const A = (p) => <div>It's <p innerHTML={p.html} /></div>",
  ],
  [
    'the element behind a link that shows its address',
    'export const A = (p) => <main><a href="/">https://x.dev</a><p innerHTML={p.html} /></main>',
  ],
  [
    'the element behind a backtick in JSX text',
    'export const A = (p) => <div>a ` b\n<p innerHTML={p.html} /></div>',
  ],
  [
    'the element behind an opening comment in JSX text',
    'export const A = (p) => <div>src/*.ts\n<p innerHTML={p.html} /></div>',
  ],
  [
    'the element behind a backtick in a regular expression',
    'const tick = /`/\nexport const A = (p) => <p innerHTML={p.html} />',
  ],
  [
    'the element behind a comment in a regular expression',
    'const open = /[/*]/\nexport const A = (p) => <p innerHTML={p.html} />',
  ],
  ['a module that does not parse', 'export const A = (p) => <p innerHTML={p.html} />\nconst = 1'],
  [
    'a conditional',
    'export const A = (p) => <div>{p.html ? <p innerHTML={p.html} /> : null}</div>',
  ],
  [
    'a conditional with &&',
    'export const A = (p) => <div>{p.html && <p innerHTML={p.html} />}</div>',
  ],
  ['a <Show>', 'export const A = (p) => <Show when={() => p.html}><p innerHTML={p.html} /></Show>'],
  [
    'a .map()',
    'export const A = (p) => <ul>{p.rows.map((r) => <li key={r.id} innerHTML={r.html} />)}</ul>',
  ],
  [
    'a <For>',
    'export const A = (p) => <For each={p.rows} by={(r) => r.id}>{(r) => <li innerHTML={r.html} />}</For>',
  ],
  [
    'an interpolation of a template literal',
    'export const A = (p) => <X v={`${render(<p innerHTML={p.html} />)}`} />',
  ],

  // An object that ends up as props.
  ['a spread object', 'export const A = (p) => <div {...{ innerHTML: p.html }} />'],
  [
    'a spread object with a shorthand key',
    'export const A = ({ innerHTML }) => <div {...{ innerHTML }} />',
  ],
  [
    'a spread object with a quoted key',
    "export const A = (p) => <div {...{ 'innerHTML': p.html }} />",
  ],
  [
    'a spread object with a computed key',
    "export const A = (p) => <div {...{ ['innerHTML']: p.html }} />",
  ],
  [
    'a spread object with a getter',
    'export const A = (p) => <div {...{ get innerHTML() { return p.html } }} />',
  ],
  ['a spread choice', 'export const A = (p) => <div {...(p.html ? { innerHTML: p.html } : {})} />'],
  [
    'a spread variable, built in the module',
    'const props = { innerHTML: text }\nexport const A = () => <div {...props} />',
  ],
  [
    'a key set by its name',
    "const props = {}\nprops['innerHTML'] = text\nexport const A = () => <div {...props} />",
  ],
  [
    'h()',
    "import { h } from '@pyreon/core'\nexport const A = (p) => h('div', { innerHTML: p.html })",
  ],
  [
    'a class whose instance is spread',
    'class Props { innerHTML = text }\nexport const A = () => <div {...new Props()} />',
  ],

  // A component that hands it on.
  ['a prop of a component', 'export const A = (p) => <Raw innerHTML={p.html} />'],
  ['a component that names it', 'export const Raw = (p) => <div innerHTML={p.innerHTML} />'],
  [
    'a component that takes it out and passes it',
    'export const Raw = ({ innerHTML: html, ...rest }) => <div {...rest}><p innerHTML={html} /></div>',
  ],
  [
    'a component that only has it in its props type',
    'export const Raw = (p: { innerHTML: string }) => <div {...p} />',
  ],
  [
    'a component that splits it off by name',
    "import { splitProps } from '@pyreon/core'\nexport const Raw = (p) => {\n  const [own] = splitProps(p, ['innerHTML'])\n  return <div {...own} />\n}",
  ],
]

const NOT_PASSED: [string, string][] = [
  [
    'dangerouslySetInnerHTML',
    'export const A = () => <div dangerouslySetInnerHTML={{ __html: trusted }} />',
  ],
  ['an assignment to a node', "export const A = () => <p ref={(el) => { el.innerHTML = '' }} />"],
  ['a read from a node', 'export const A = () => <p onClick={(e) => log(e.target.innerHTML)} />'],
  [
    'a variable of that name',
    'export const A = (p) => {\n  const innerHTML = p.raw\n  return <p dangerouslySetInnerHTML={innerHTML} />\n}',
  ],
  ['a comment', '// innerHTML: raw\nexport const A = () => <p />'],
  ['a longer string', "export const A = () => <p title='innerHTML=x' />"],
  ['JSX text', 'export const A = () => <p>innerHTML: sanitized</p>'],
  ['a module without the word', 'export const A = () => <div class="x">hi</div>'],
]

describe.each(['build', 'serve'] as const)('innerHTML in vite %s', (command) => {
  it.each(PASSED)('brings the sanitizer for %s', async (_, code) => {
    expect(await transform(command, code)).toContain(SANITIZER)
  })

  it.each(NOT_PASSED)('brings none for %s', async (_, code) => {
    expect(await transform(command, code)).not.toContain(SANITIZER)
  })
})
