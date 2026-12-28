import { describe, expect, it } from 'vitest'
import { booleanAttr, renamedAttr } from '../attributes'
import { _entered, _notCounted, _placeCount } from '../place-count'
import { escapeJsonForScript } from '../script-json'

/** The small rules the client, the server and `@pyreon/head` share, held here, in the package that has them. */
describe('booleanAttr', () => {
  it.each(['aria-hidden', 'ariaHidden', 'contentEditable', 'draggable', 'spellCheck', 'value'])(
    'writes the word on %s',
    (name) => {
      expect(booleanAttr(name, true)).toBe('true')
      expect(booleanAttr(name, false)).toBe('false')
    },
  )

  it.each(['disabled', 'checked', 'data-open', 'values'])('writes the presence of %s', (name) => {
    expect(booleanAttr(name, true)).toBe('')
    expect(booleanAttr(name, false)).toBeNull()
  })
})

describe('renamedAttr', () => {
  it.each([
    ['htmlFor', 'for'],
    ['httpEquiv', 'http-equiv'],
    ['acceptCharset', 'accept-charset'],
    ['ariaExpanded', 'aria-expanded'],
    ['ariaValueNow', 'aria-valuenow'],
  ])('%s is written as %s', (prop, attribute) => {
    expect(renamedAttr(prop)).toBe(attribute)
  })

  it.each(['title', 'className', 'tabIndex', 'accept', 'acceptTypes', 'httpStatus', 'aria-label', 'area'])(
    '%s has no other name',
    (name) => {
      expect(renamedAttr(name)).toBeNull()
    },
  )
})

describe('the count of components at a place', () => {
  it('goes up by one for a component without a rule', () => {
    expect(_entered(() => null, 0)).toBe(1)
    expect(_entered(() => null, 4)).toBe(5)
  })

  it('stays for a component that is as if it was not there', () => {
    const Provider = () => null

    expect(_placeCount(Provider, _notCounted)).toBe(Provider)
    expect(_entered(Provider, 0)).toBe(0)
    expect(_entered(Provider, 4)).toBe(4)
  })

  it('is what the rule of the component says', () => {
    expect(_entered(_placeCount(() => null, (entered) => entered + 3), 2)).toBe(5)
  })
})

describe('escapeJsonForScript', () => {
  it.each(['</script>', '<!--<script>', '<', 'a < b', 'line\u2028and\u2029paragraph', 'plain "text" \\ too'])(
    'leaves nothing of %j that the script element reads, and the value as it was',
    (text) => {
      const written = escapeJsonForScript(JSON.stringify({ [text]: [text] }))

      expect(written).not.toMatch(/[<\u2028\u2029]/)
      expect(JSON.parse(written)).toEqual({ [text]: [text] })
    },
  )
})
