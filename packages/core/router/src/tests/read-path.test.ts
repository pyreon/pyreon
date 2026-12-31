/** `_readPath`: how a path is read before its names are compared, for the router and for the rules of zero. */
import { describe, expect, it } from 'vitest'
import { _readPath } from '../internal'

const NFD = 'café'.normalize('NFD')

describe('_readPath', () => {
  it.each([
    ['/about/us/', '/about/us/'],
    ['/caf%C3%A9', '/café'],
    ['caf%c3%a9', 'café'],
    ['/a%20b//%40x/', '/a%20b//@x/'],
    ['/a b', '/a%20b'],
    ['/what%3F/c%23', '/what%3F/c%23'],
    ['/%5Cx/%3cb%3e%22%0a', '/%5Cx/%3Cb%3E%22%0A'],
    ['/%e6%9d%b1%e4%ba%ac/%F0%9F%98%80', '/東京/😀'],
    ['/a%C2%A0b/%E2%80%A8', '/a%C2%A0b/%E2%80%A8'],
    ['/100%', '/100%25'],
    ['/100%25', '/100%25'],
    ['/a%2Fb', '/a%2Fb'],
    ['/a%2fb', '/a%2Fb'],
    ['/a%252Fb', '/a%252Fb'],
    ['/caf%E9/%40', '/caf%25E9/@'],
    ['/%3Aid/%2A', '/:id/*'],
    ['', ''],
  ])('%s is read as %s, and reading that again changes nothing', (path, read) => {
    for (const isName of [false, true]) expect([_readPath(path, isName), _readPath(read, isName)]).toEqual([read, read])
  })

  it('an accent that is a character of its own: joined in a name, as it came in an address', () => {
    expect([_readPath(`/${NFD}`, true), _readPath('/cafe%CC%81', true)]).toEqual(['/café', '/café'])
    expect([_readPath(`/${NFD}`), _readPath('/cafe%CC%81')]).toEqual([`/${NFD}`, `/${NFD}`])
  })
})
