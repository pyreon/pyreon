/**
 * How a path is read before its names are compared: `_readPath` for the rules of zero, `_readAddress` for the router, whose
 * routes have the read path as their `path`.
 */
import { describe, expect, it } from 'vitest'
import { _readPath } from '../internal'
import { _readAddress } from '../match'

const NFD = 'café'.normalize('NFD')

describe('_readPath', () => {
  it.each([
    ['/about/us/', '/about/us/'],
    ['/caf%C3%A9', '/café'],
    ['caf%c3%a9', 'café'],
    ['/a%20b//%40x/', '/a b//@x/'],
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

describe('_readAddress', () => {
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
    ['/a%2fb/a%252Fb', '/a%2Fb/a%252Fb'],
    ['/caf%E9/%40', '/caf%25E9/@'],
    ['/%3Aid/%2A', '/:id/*'],
    ['', ''],
  ])('%s is read as %s, and reading that again changes nothing', (path, read) => {
    for (const isName of [false, true]) expect([_readAddress(path, isName), _readAddress(read, isName)]).toEqual([read, read])
  })

  it('an accent that is a character of its own: joined in a name, as it came in an address', () => {
    expect([_readAddress(`/${NFD}`, true), _readAddress('/cafe%CC%81', true)]).toEqual(['/café', '/café'])
    expect([_readAddress(`/${NFD}`), _readAddress('/cafe%CC%81')]).toEqual([`/${NFD}`, `/${NFD}`])
  })
})

it('two paths that are the same for the router are the same for the rules, and no others', () => {
  const PARTS = ['a', '%61', ' ', '%20', '%2520', '%', '%25', '%2F', '%2f', '%252F', '?', '%3F', '%3f', '<', '%3C', 'é', '%C3%A9', '%c3%a9', 'e\u0301', '%E9', '%25E9', '\u00a0', '%C2%A0', ';', '\u037e', '\u0338', '😀']
  const paths = ['', ...PARTS, ...PARTS.flatMap((one) => PARTS.map((other) => one + other))].map((name) => `/${name}`)
  for (const isName of [false, true]) {
    const byRules = new Map<string, string>()
    const byRouter = new Map<string, string>()
    for (const path of paths) {
      const [rule, address] = [_readPath(path, isName), _readAddress(path, isName)]
      expect([path, byRules.get(rule) ?? address, byRouter.get(address) ?? rule]).toEqual([path, address, rule])
      byRules.set(rule, address)
      byRouter.set(address, rule)
    }
    expect(byRules.size).toBeGreaterThan(150)
  }
})
