import { diagnoseError } from '../diagnose'

/** The texts of `moveEntryBefore` (runtime-dom), in development and in production. */
describe('diagnoseError: a list that cannot move a row', () => {
  it.each([
    '[Pyreon] A list cannot move one of its rows: other code removed or moved nodes of it. Change the data of the list instead.',
    '[Pyreon] A list row lost its end',
  ])('explains %s', (message) => {
    const d = diagnoseError(message)
    expect(d?.cause).toContain('that node was no longer in the list')
    expect(d?.fix).toContain('through its signal')
  })
})
