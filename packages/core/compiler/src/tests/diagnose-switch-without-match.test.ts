// `<Switch>` does not look into other elements and components, and its warning
// names the one it passed by. The diagnosis says where the `<Match>` belongs.
import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

const warning = (name: string) =>
  `[Pyreon] <Switch> found no <Match> that applies, and it does not look into <${name}>. It finds a <Match> in a list, a fragment or an accessor, but not in another component or element.`

describe('diagnose: a <Switch> without a <Match> that applies', () => {
  it.each(['For', 'div', 'Component'])('names <%s>', (name) => {
    const found = diagnoseError(warning(name))
    expect(found?.cause).toContain(`inside \`<${name}>\``)
    expect(found?.fix).toContain('.map()')
  })
})
