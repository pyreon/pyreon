import { h } from '@pyreon/core'
import { renderToStream, renderToString } from '../index'

/** As `<For>` of another copy of `@pyreon/core` is one. */
const foreign = () => h('ul', null, h(Symbol('pyreon.For file:///other/index.js'), { each: [1], by: (n: number) => n }))

describe('an element of a second copy of @pyreon/core on the server', () => {
  it('fails with a message that names both copies', async () => {
    await expect(renderToString(foreign())).rejects.toThrow(/Two copies of @pyreon\/core are loaded[^]*Renders the page: file:[^]*Made the <For>: file:\/\/\/other\/index\.js/)
  })

  it('does so in a stream as well', async () => {
    const read = async (): Promise<void> => {
      const reader = renderToStream(foreign()).getReader()
      while (!(await reader.read()).done);
    }

    await expect(read()).rejects.toThrow('Two copies of @pyreon/core are loaded')
  })

  it('says of any other symbol that nothing renders it', async () => {
    await expect(renderToString(h(Symbol('mine'), null))).rejects.toThrow('[Pyreon] An element has the type Symbol(mine), which nothing renders.')
  })
})
