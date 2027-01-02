// An element whose type a renderer does not know: one of a second copy of
// `@pyreon/core`, or a symbol that is not one of Pyreon's.
import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

const copies = (name: string) =>
  `[Pyreon] Two copies of @pyreon/core are loaded: one made this <${name}>, and the other one renders the page. They do not share elements, signals or contexts.
  Renders the page: file:///app/dist/server/entry-server.js
  Made the <${name}>: file:///app/node_modules/@pyreon/core/lib/index.js`

describe('diagnose: an element that a renderer does not know', () => {
  it.each(['For', 'Portal'])('says how a <%s> of a second copy gets into a page', (name) => {
    const found = diagnoseError(copies(name))
    expect(found?.cause).toContain(`\`<${name}>\` comes from a second copy of \`@pyreon/core\``)
    expect(found?.fix).toContain('`ssr.noExternal`')
  })

  it('says what an element can be', () => {
    const found = diagnoseError('[Pyreon] An element has the type Symbol(mine), which nothing renders. Pass the name of a tag, or a component.')
    expect(found?.cause).toContain('is Symbol(mine).')
    expect(found?.fix).toContain('a component')
  })
})
