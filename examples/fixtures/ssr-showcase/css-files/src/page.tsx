/**
 * A static site with its CSS in files and no inline style, as a page under
 * `style-src 'self'` has to be. Two pages with different themes, one component
 * that reads the theme, a global style that changes a variable of it, and a
 * component that only the browser renders, so that its rule is in no file.
 */
import { Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { createGlobalStyle, styled } from '@pyreon/styler'
import { init, PyreonUI } from '@pyreon/ui-core'
import '@pyreon/unistyle'

init({ cssVariables: true })

export const themeOf = (text: string, more: Record<string, string> = {}) => ({
  rootSize: 16,
  breakpoints: { xs: 0 },
  color: { text, brand: text, ...more },
})

export const day = themeOf('rgb(200, 0, 0)', { dayOnly: 'rgb(1, 1, 1)' })
export const night = themeOf('rgb(0, 200, 0)')

type Theme = ReturnType<typeof themeOf>

const Brand = createGlobalStyle`:root { --px-color-brand: rgb(0, 0, 255); }`

const Box = styled('p')<{ theme?: Theme }>`
  color: ${({ theme }) => theme?.color.text};
  background-color: ${({ theme }) => theme?.color.brand};
`

const Late = styled('p')<{ theme?: Theme }>`color: ${({ theme }) => theme?.color.text};`

export function Page(props: { start: Theme }) {
  const theme = signal(props.start)
  const more = signal(false)

  return (
    <PyreonUI theme={() => theme()}>
      <Brand />
      <Box data-testid="box">text</Box>
      <button type="button" data-testid="switch" onClick={() => theme.set(theme() === day ? night : day)}>
        Another theme
      </button>
      <output data-testid="theme">{() => (theme() === day ? 'day' : 'night')}</output>
      <button type="button" data-testid="more" onClick={() => more.set(true)}>
        More
      </button>
      <Show when={() => more()}>
        <Late data-testid="late">more</Late>
      </Show>
    </PyreonUI>
  )
}
