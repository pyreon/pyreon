/** The `css` of `.styles()` takes the same values as the `css` of the styler. */
import { css as stylerCss, keyframes } from '@pyreon/styler'
import { describe, expect, it } from 'vitest'
import rocketstyle from '../init'
import type { RocketCss } from '../types/styles'

const pulse = keyframes`50% { opacity: 0.5; }`
const shared = stylerCss`color: red;`
const Base = (props: { title: string }) => String(props.title)

describe('the css of .styles()', () => {
  it('takes keyframes and a css of the styler', () => {
    const Card = rocketstyle()({ name: 'Card', component: Base }).styles(
      (css) => css`
        ${shared}
        animation: ${pulse} 1s infinite;
        ${({ $rocketstyle }) => css`color: ${$rocketstyle.hover.color as string};`}
      `,
    )
    expect(Card).toBeTypeOf('function')
  })

  it('refuses a function that asks for other props', () => {
    const css = stylerCss as RocketCss
    // @ts-expect-error the props of a style function are an object
    const wrong = css`color: ${(count: number) => count};`
    expect(wrong).toBeDefined()
  })
})
