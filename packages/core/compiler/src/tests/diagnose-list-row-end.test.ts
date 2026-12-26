import { diagnoseError } from '../diagnose'

/** The texts of `moveEntryBefore` (runtime-dom), in development and in production. */
describe('diagnoseError: a list that cannot move a row', () => {
  it.each([
    '[Pyreon] A list cannot move one of its rows: the node at the end of the row is gone. Other code removed or moved it, or the row ends in a lazy() component whose chunk came after hydration.',
    '[Pyreon] A list row lost its end',
  ])('explains %s', (message) => {
    const d = diagnoseError(message)
    expect(d?.cause).toContain('that node was no longer in the list')
    expect(d?.cause).toContain('whose chunk came after the page was hydrated')
    expect(d?.fix).toContain('undo the move of the library first')
    expect(d?.fixCode).toContain('await Row.preload()')
  })
})
