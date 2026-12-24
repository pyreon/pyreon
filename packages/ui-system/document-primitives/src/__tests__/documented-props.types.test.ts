/**
 * Every documented prop of every primitive, with a value from the docs. `tsc`
 * fails on this file when a component does not accept one of them.
 */
import type { VNodeChild } from '@pyreon/core'
import { describe, expect, it } from 'vitest'
import * as primitives from '../index'

type PropsOf<T> = T extends (props: infer P) => VNodeChild ? P : never
type Props<K extends keyof typeof primitives> = PropsOf<(typeof primitives)[K]>

const title = (): string => 'Report'

const documented: {
  [K in Extract<keyof typeof primitives, `Doc${string}`>]?: Props<K>[]
} = {
  DocDocument: [
    { title: 'Report', author: 'Ada', subject: 'Q4' },
    { title, author: title, subject: title },
  ],
  DocPage: [{ size: 'A4', orientation: 'landscape' }],
  DocSection: [{}, { direction: 'column' }, { direction: 'row' }],
  DocColumn: [{ width: '30%' }, { width: 200 }],
  DocHeading: [{ level: 'h1' }, { level: 'h6' }],
  DocText: [{ variant: 'caption', weight: 'bold' }],
  DocLink: [{ href: 'https://example.com' }],
  DocImage: [{ src: '/chart.png', alt: 'Chart', width: 400, height: '50%', caption: 'Sales' }],
  DocTable: [
    {
      columns: ['Name'],
      rows: [['Ada']],
      headerStyle: {},
      striped: true,
      bordered: true,
      caption: 'People',
    },
  ],
  DocList: [{ ordered: true }],
  DocCode: [{ language: 'ts' }],
  DocDivider: [{ color: '#ccc', thickness: 2 }],
  DocSpacer: [{ height: 24 }],
  DocButton: [{ href: 'https://example.com', variant: 'primary' }],
  DocQuote: [{ borderColor: '#ccc' }],
}

describe('the documented props of the document primitives', () => {
  it('names only components that exist', () => {
    for (const name of Object.keys(documented)) {
      expect(primitives).toHaveProperty(name)
    }
  })

  it('refuses a direction that the section does not have', () => {
    // @ts-expect-error `inline` belongs to Element, a section has `column` and `row`
    const props: Props<'DocSection'> = { direction: 'inline' }
    expect(props).toBeDefined()
  })
})
