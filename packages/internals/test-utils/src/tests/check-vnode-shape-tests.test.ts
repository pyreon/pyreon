/**
 * Contract for `scripts/check-vnode-shape-tests.ts`: it reports a package that
 * decides by an object's keys that it is a VNode, in every spelling the repo
 * has had, and nothing else that happens to read a `type`.
 */
import { describe, expect, it } from 'vitest'
import { findShapeTests, scannedFiles, staleExemptions } from '../../../../../scripts/check-vnode-shape-tests'

const lines = (text: string, file = 'packages/x/y/src/a.ts') => findShapeTests(file, text).map((f) => f.line)

describe('findShapeTests reports a copy of the shape test', () => {
  it.each([
    ['on one line', "const isVNode = (v: object) => 'type' in v && 'props' in v"],
    ['with casts', "if ('type' in (value as object) && 'props' in (value as object)) mount(value)"],
    ['with double quotes', 'return "type" in v && "props" in v && "children" in v'],
    ['with typeof', "return typeof v.type === 'string' && typeof v.props === 'object'"],
    ['of the type alone, on a value cast to VNode', "if ('type' in (children as VNode)) render(children)"],
    ['of the flag the mark replaced', 'if (child.__isNative) return child.el'],
    ['of the flag, optional-chained behind a cast', 'return (v as { __isNative?: boolean }).x'],
    ['of the mark itself', 'return v.$$pyreon === mark'],
    ['of the mark with `in`', "return '$$pyreon' in v"],
    ['that writes the mark', 'return { type, props, children, key, $$pyreon: mark }'],
  ])('%s', (_label, text) => {
    expect(lines(text)).toEqual([1])
  })

  it('written over several lines', () => {
    const text = ['return (', '  value !== null &&', "  'type' in value &&", "  'props' in value &&", "  'children' in value", ')']
    expect(lines(text.join('\n'))).toEqual([3])
  })
})

describe('findShapeTests does not report', () => {
  it.each([
    ['the shared test', "import { _isVNode } from '@pyreon/core/internal'\nif (_isVNode(v)) mount(v)"],
    ['a type on its own', "if ('type' in payload && payload.type === 'move') run(payload)"],
    ['a component check on a known VNode', "if (typeof vnode.type === 'function') call(vnode.type)"],
    ['a line comment', "// 'type' in v && 'props' in v used to decide this"],
    ['a message that names the mark', "why: 'h() gives it a mark (`$$pyreon`, a symbol).'"],
    ['a block comment', "/**\n * 'type' in v && 'props' in v\n */\nconst x = 1"],
  ])('%s', (_label, text) => {
    expect(lines(text)).toEqual([])
  })

  it('the files that own the mark', () => {
    expect(lines('const mark = child.$$pyreon', 'packages/core/runtime-dom/src/mount.ts')).toEqual([])
  })
})

describe('scannedFiles', () => {
  it('covers the shipped source of every category and no tests', () => {
    const files = scannedFiles()
    for (const file of [
      'packages/core/runtime-dom/src/hydrate.ts',
      'packages/fundamentals/table/src/flex-render.ts',
      'packages/tools/react-compat/src/index.ts',
      'packages/ui-system/kinetic/src/child-shape.ts',
    ]) {
      expect(files).toContain(file)
    }
    expect(files.filter((f) => /\/(?:tests|__tests__)\/|\.test\./.test(f))).toEqual([])
  })
})

describe('staleExemptions', () => {
  it('names an exemption whose file is gone or holds no shape test', () => {
    expect(staleExemptions(() => null)).not.toEqual([])
    expect(staleExemptions(() => 'const x = 1')).toEqual(staleExemptions(() => null))
    expect(staleExemptions(() => "'type' in v")).toEqual([])
  })
})
