/** What `keyframes` returns goes into the CSS of a component as it is. */
import { describe, expect, it } from 'vitest'
import { css, type Interpolation, keyframes, styled } from '../index'

const pulse = keyframes`50% { opacity: 0.5; }`

describe('keyframes in the CSS of a component', () => {
  it('is a value that css and styled take', () => {
    const direct = css`animation: ${pulse} 1s infinite;`
    const chosen = css`animation: ${(props) => (props.fast ? pulse : null)} 1s;`
    const listed: Interpolation = [pulse, ' 1s']
    const Box = styled('div')<{ $on: boolean }>`animation: ${(props) => props.$on && pulse} 1s;`

    expect(String(direct)).toBe(`animation: ${pulse.name} 1s infinite;`)
    expect(String(css`animation: ${listed};`)).toBe(`animation: ${pulse.name} 1s;`)
    expect(chosen).toBeDefined()
    expect(Box).toBeTypeOf('function')
  })

  it('does not let other things with a name in', () => {
    // A function has a `name` too, so it must not pass as an animation.
    // @ts-expect-error the props of a style function are an object
    const wrong: Interpolation = (count: number) => count
    // @ts-expect-error an object that only has a name
    const named: Interpolation = { name: 'pulse' }

    expect([wrong, named]).toHaveLength(2)
  })
})
