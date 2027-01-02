import { ForSymbol } from '../for'
import { h } from '../h'
import { _fromOtherCopy } from '../other-copy'
import { PortalSymbol } from '../portal'
import { MatchSymbol } from '../show'

/** The file that this copy says it is, in the message about another one. */
const here = /Renders the page: (.*)/.exec(_fromOtherCopy(Symbol('pyreon.For file:///b/for.js'))!)![1]!

describe('an element of a second copy of @pyreon/core', () => {
  it('is named with the file of each copy', () => {
    const said = _fromOtherCopy(Symbol('pyreon.For file:///b/for.js'))

    expect(here).toMatch(/^file:.*\/for\.ts/)
    expect(said).toContain('[Pyreon] Two copies of @pyreon/core are loaded: one made this <For>')
    expect(said).toContain('Made the <For>: file:///b/for.js\n')
    expect(said).toContain('`ssr.noExternal`')
  })

  it('may be from the same file, loaded by Vite and by Node', () => {
    expect(_fromOtherCopy(Symbol(ForSymbol.description))).toContain(`Made the <For>: ${here} (the same file, loaded a second time: by Vite and by Node)`)
  })

  it('may be from a version that does not say where it is', () => {
    expect(_fromOtherCopy(Symbol('pyreon.Portal'))).toContain('Made the <Portal>: a version that does not say where it is')
  })

  it('is no other type that a renderer does not know', () => {
    for (const type of [Symbol('mine'), MatchSymbol, 'pyreon.For', {}, undefined]) expect(_fromOtherCopy(type)).toBeUndefined()
  })
})

describe('the symbols in development', () => {
  it('say which file they are from', () => {
    expect(ForSymbol.description).toMatch(/^pyreon\.For file:.*\/for\.ts/)
    expect(PortalSymbol.description).toMatch(/^pyreon\.Portal file:.*\/portal\.ts/)
    expect(h(ForSymbol, null).type).toBe(ForSymbol)
  })
})
