/**
 * An element that a module makes once is shown by every render. When the server renders
 * it as a node (it has a key or a spread, or string templates are off), each render reads
 * its values anew, a plain one next to a live one too, and a built-in method of a list
 * that a function changes.
 */
import * as core from '@pyreon/core'
import * as server from '@pyreon/runtime-server'
import { describe, expect, it } from 'vitest'
import { backends, evalApp, type Target } from './_compiled-app'

const targets: [string, Target][] = [
  ['plain', 'server'],
  ['string templates', 'templates'],
]

const streamed = async (node: core.VNode): Promise<string> => new Response(server.renderToStream(node)).text()

const renderers: [string, (node: core.VNode) => Promise<string>][] = [
  ['renderToString', async (node) => server.renderToString(node)],
  ['renderToStream', streamed],
]

const clean = (html: string): string => html.replace(/<!--[^>]*-->/g, '')

/** Name, the module, the page of the first render, and the page after `change()`. */
const CASES: [name: string, module: string, first: string, second: string][] = [
  [
    'a plain value next to a live one',
    `const el = <p {...attrs}>{state.name} {x()}</p>; given.change = () => { given.name = 'two' }`,
    '<p id="a">one x</p>',
    '<p id="a">two x</p>',
  ],
  [
    'a plain value in a custom element',
    `const el = <my-tag {...attrs}>{state.name} {x()}</my-tag>; given.change = () => { given.name = 'two' }`,
    '<my-tag id="a">one x</my-tag>',
    '<my-tag id="a">two x</my-tag>',
  ],
  [
    'a method of a list, with a key',
    `const names = ['Ada']; const el = <p key="a">{names.join(', ')}</p>; given.change = () => { names.push('Bob') }`,
    '<p>Ada</p>',
    '<p>Ada, Bob</p>',
  ],
  [
    'a method of a list, with a spread',
    `const names = ['Ada']; const el = <p {...attrs}>{names.join(', ')}</p>; given.change = () => { names.push('Bob') }`,
    '<p id="a">Ada</p>',
    '<p id="a">Ada, Bob</p>',
  ],
  [
    'a method of a list, in an attribute',
    `const names = ['Ada']; const el = <p {...attrs} title={names.join(', ')}>x</p>; given.change = () => { names.push('Bob') }`,
    '<p id="a" title="Ada">x</p>',
    '<p id="a" title="Ada, Bob">x</p>',
  ],
  [
    'a method of a text',
    `let unit = ' kg '; const el = <p {...attrs}>{unit.trim()}</p>; given.change = () => { unit = ' lb ' }`,
    '<p id="a">kg</p>',
    '<p id="a">lb</p>',
  ],
]

describe.each(backends)('an element that a module makes: %s', (_backend, compile) => {
  describe.each(targets)('%s', (_form, target) => {
    describe.each(renderers)('%s', (_renderer, render) => {
      it.each(CASES)('%s', async (_name, module, first, second) => {
        const given = { name: 'one', change: () => {} }
        const state = {
          get name() {
            return given.name
          },
        }
        const code = compile(`${module}\nconst App = () => el`, target)
        const App = evalApp(code, { given, state, attrs: { id: 'a' }, x: () => 'x' })
        const page = async (): Promise<string> => clean(await render(core.h(App as never, {})))
        expect(await page()).toBe(first)
        given.change()
        expect(await page()).toBe(second)
      })
    })
  })
})
