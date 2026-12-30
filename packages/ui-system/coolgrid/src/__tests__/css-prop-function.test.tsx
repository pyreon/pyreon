import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { css } from '@pyreon/styler'
import { PyreonUI } from '@pyreon/ui-core'
import { expect, it } from 'vitest'
import { Col, Container, Row } from '../index'

const theme = { rootSize: 16, breakpoints: { xs: 0, md: 768 }, colors: { primary: 'tomato' } }

it('a function in the CSS of a grid part is called with the props of the element', () => {
  const asked: unknown[] = []
  const ask = (part: string) => css`
    color: ${(p) => {
      asked.push([part, (p.theme as unknown as typeof theme).colors.primary])
      return 'red'
    }};
  `
  const root = document.createElement('div')
  const col = h(Col, { size: [12, 6], css: ask('col') as never }, 'a')
  const row = h(Row, { css: ask('row') as never }, col)
  const dispose = mount(
    h(PyreonUI, { theme }, h(Container, { css: ask('container') as never }, row)),
    root,
  )
  dispose()

  expect(asked).toContainEqual(['container', 'tomato'])
  expect(asked).toContainEqual(['row', 'tomato'])
  expect(asked).toContainEqual(['col', 'tomato'])
})
