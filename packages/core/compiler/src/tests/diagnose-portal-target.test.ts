import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

describe('diagnoseError and a Portal without a target', () => {
  it('explains the warning and shows the function form', () => {
    const found = diagnoseError(
      '[Pyreon] <Portal> received a falsy `target`, so it renders nothing. Provide a DOM element, or a function ' +
        'that returns one. The element must be in the document before the Portal mounts.',
    )
    expect(found?.cause).toContain('`<Portal>`')
    expect(found?.fixCode).toContain('target={() =>')
  })

  it('explains a vnode built by hand, and a target that is no element', () => {
    const byHand = '[Pyreon] A vnode of the Portal type was built by hand, so it renders nothing. Use `<Portal>` or `Portal({ target, children })` from `@pyreon/core`.'
    expect(diagnoseError(byHand)?.fix).toContain('`<Portal>`')
    const teleport = '[Pyreon] <Teleport> found no element for to="#x", so it renders nothing. The target must be in the document before the Teleport mounts.'
    expect(diagnoseError(teleport)?.cause).toContain('`<Teleport>`')
    const notNode = '[Pyreon] <Portal> target must be a DOM node. Received string. Use document.getElementById() or a ref to get the target element.'
    expect(diagnoseError(notNode)?.fix).toContain('function')
  })
})
