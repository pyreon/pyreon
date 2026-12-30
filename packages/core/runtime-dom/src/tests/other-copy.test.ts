import { h } from '@pyreon/core'
import { hydrateRoot, mount } from '../index'

const foreign = () => h('ul', null, h(Symbol('pyreon.For file:///other/index.js'), { each: [1], by: (n: number) => n }))

describe('an element of a second copy of @pyreon/core in the browser', () => {
  let said: string[] = []
  const box = document.createElement('div')

  beforeEach(() => {
    said = []
    vi.spyOn(console, 'warn').mockImplementation((text: unknown) => void said.push(String(text)))
  })

  afterEach(() => {
    vi.restoreAllMocks()
    box.innerHTML = ''
  })

  it('is left out, with a message that names both copies', () => {
    mount(foreign(), box)()
    expect(said.join('\n')).toMatch(/Two copies of @pyreon\/core are loaded[^]*Renders the page: file:[^]*Made the <For>: file:\/\/\/other\/index\.js/)
  })

  it('says so while hydrating as well', () => {
    box.innerHTML = '<ul></ul>'
    hydrateRoot(box, foreign())()
    expect(said.join('\n')).toContain('Two copies of @pyreon/core are loaded')
  })
})
