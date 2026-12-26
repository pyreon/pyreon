---
title: "Styling and theming"
summary: "One theme for the app with PyreonUI. A signal changes an attribute, a CSS variable or a variant. A special look gets a name instead of CSS where the component is used."
seeAlso: [reactive-context]
---

This page is the short version, with the rules to keep. For a first look, start with [Style your app](/docs/guides/style-your-app). To build a set of components with variants, follow [Build a design system](/docs/guides/styling-theming).

## The pattern

Describe the theme once, and tell TypeScript what is in it:

```ts title="src/theme.ts"
export const theme = {
  colors: { primary: '#1d4ed8', primaryDark: '#1e40af', text: '#18181b' },
  spacing: { sm: 8, md: 16 },
}

type AppTheme = typeof theme

declare module '@pyreon/styler' {
  interface DefaultTheme extends AppTheme {}
}
```

Put `PyreonUI` around the app. It gives the theme and the light or dark mode to everything inside it:

```tsx title="src/app.tsx"
import { PyreonUI } from '@pyreon/ui-core'
import { Page } from './page'
import { theme } from './theme'

export function App() {
  return (
    <PyreonUI theme={theme} mode="system">
      <Page />
    </PyreonUI>
  )
}
```

`mode` takes `"light"`, `"dark"` or `"system"`, which follows the device. It also takes a signal, when your app has a switch of its own.

Then write CSS that reads the theme:

```tsx title="src/save-button.tsx"
import { styled } from '@pyreon/styler'

export const SaveButton = styled('button')`
  padding: ${(props) => props.theme?.spacing.sm}px ${(props) => props.theme?.spacing.md}px;
  color: white;
  background: ${(props) => props.theme?.colors.primary};
  border: 0;
  border-radius: 6px;

  &:hover {
    background: ${(props) => props.theme?.colors.primaryDark};
  }
`
```

Two buttons with the same CSS share one class on the page.

## When something changes

A component runs once, and so do the functions in its CSS. Let the signal change something that the CSS already knows about:

| What changes | What to use |
| --- | --- |
| Something is on or off | a class |
| One state out of a few | a `data-*` or `aria-*` attribute |
| A number, a size or a colour | a CSS variable, set in `style` |
| The state or size of a component in your design system | `<Button state={failed() ? 'danger' : 'primary'}>` |

```tsx
import { signal } from '@pyreon/reactivity'
import { styled } from '@pyreon/styler'

const Bar = styled('div')`
  width: var(--progress);
  height: 8px;
  background: #1d4ed8;

  &[data-state='failed'] {
    background: #b91c1c;
  }
`

export function Upload() {
  const percent = signal(20)
  const failed = signal(false)

  return (
    <>
      <Bar data-state={failed() ? 'failed' : 'running'} style={{ '--progress': `${percent()}%` }} />
      <button onClick={() => percent.set(100)}>Finish</button>
      <button onClick={() => failed.set(true)}>Fail</button>
    </>
  )
}
```

## Light and dark

- **With [rocketstyle](/docs/rocketstyle)**, write both values with `mode(light, dark)` in the theme of the component. It follows the mode, and it follows a new theme.
- **With plain `styled()`**, use CSS variables and let one attribute choose their values, as in the [dark mode example](/docs/styler#dark-mode-example). A plain `styled()` component keeps the theme it started with.
- **In your own code**, `useColorMode()` returns a function that follows the mode:

```tsx
import { useColorMode } from '@pyreon/core'

export function Logo() {
  const mode = useColorMode()
  return <img src={mode() === 'dark' ? '/logo-dark.svg' : '/logo.svg'} alt="Acme" />
}
```

For a page that comes from a server, call `init({ cssVariables: true })` once, before the app renders. The theme then becomes CSS variables, and a switch between light and dark changes one attribute on `<html>`. With `colorMode: true` in the options of `zero()`, which create-zero writes for you, that attribute is set before the first paint, so the page appears in the right colours. On a server of your own, add [`cssVariablesPrePaintScript()`](/docs/ui-core#fouc-prevention-cssvariablesprepaintscript) to the `<head>` for that. An app without a server needs no `init()` at all.

## The packages that bring their own look

`@pyreon/calendar`, `@pyreon/command`, `@pyreon/flow`, `@pyreon/toast` and the blog styles of `@pyreon/zero-content` are drawn with CSS variables. Each one reads its own variable first (`--pyreon-calendar-accent`), then the one they share (`--pyreon-accent`), then its default. One block gives all of them the colours of the app:

```css
:root {
  --pyreon-bg: var(--surface);
  --pyreon-fg: var(--text);
  --pyreon-accent: var(--brand);
}
```

| Variable | Used for | Read by |
| --- | --- | --- |
| `--pyreon-bg` | surfaces | calendar, command, flow, toast |
| `--pyreon-fg` | text | calendar, command, flow, toast |
| `--pyreon-muted` | secondary text | calendar, command, toast, blog |
| `--pyreon-border` | lines and frames | calendar, command, flow, toast, blog |
| `--pyreon-accent` | what is selected or active | calendar, command, flow, toast, blog |
| `--pyreon-accent-fg` | text on the accent colour | calendar |
| `--pyreon-radius` | corners | calendar, command, toast, blog |
| `--pyreon-font` | the font | calendar |

Set a variable of the package to change only that one: `.pcal { --pyreon-calendar-accent: teal }`.

## A special look gets a name

Sometimes a few instances have to look different. Do not pass CSS where the component is used. On a rocketstyle component, give the look a name with `.multiple()`:

```tsx
import { signal } from '@pyreon/reactivity'
import { base } from './design/base'

const Grid = base
  .config({ name: 'Grid' })
  .theme({ display: 'grid', gap: 24 })
  .multiple({
    threeUp: { gridTemplateColumns: { md: 'repeat(3, minmax(0, 1fr))' } },
    dense: { gap: 8 },
  })

export function Photos() {
  const compact = signal(false)

  return (
    <>
      <button onClick={() => compact.set(!compact())}>Change the spacing</button>
      <Grid multiple={['threeUp', compact() && 'dense']}>…</Grid>
    </>
  )
}
```

The name says why it looks different, a typo is a type error, and the look wins over the theme, the state and the size. `base` is the file from [Build a design system](/docs/guides/styling-theming#2-a-base-for-all-components).

- When the caller picks a value, such as a number of columns, use [`.params()`](/docs/rocketstyle#caller-chosen-values-params).
- When the look belongs to the whole product, make it a variant with `.variants()`.
- The `css` prop is for a selector or an at-rule that has no property name.

[`@pyreon/lint`](/docs/lint) checks this: `pyreon/prefer-style-modifier` warns about `css` on a component, and `pyreon/no-raw-css-string` rejects CSS as plain text.

## Anti-pattern

```tsx
// Stays blue when `failed` changes: the CSS read the prop once.
const Wrong = () => <Button $kind={failed() ? 'danger' : 'primary'}>Retry</Button>

// Follows the signal.
const Right = () => <Button data-kind={failed() ? 'danger' : 'primary'}>Retry</Button>
```

```tsx
// Keeps the colours of the first theme.
function Wrong() {
  const { colors } = useTheme()
  return <span style={{ color: colors.text }}>Hello</span>
}

// Follows a new theme.
function Right() {
  const getTheme = useThemeAccessor()
  return <span style={{ color: getTheme().colors.text }}>Hello</span>
}
```

```tsx
// CSS repeated at every place, with no name and no theme.
const Wrong = () => <Card css="padding: 4px; background: #fafafa;" />

// One name, one place to change it.
const CompactCard = Card.multiple({ compact: { padding: 4, backgroundColor: '#fafafa' } })
const Right = () => <CompactCard multiple="compact" />
```

Extend `DefaultTheme` in one place only. When a component library that you use has already done it with its own theme, a second block with another theme is a type error.

## Related

- [Styler](/docs/styler): `styled`, `css`, `keyframes` and everything about the theme
- [Rocketstyle](/docs/rocketstyle): states, sizes, variants and your own choices
- [Reactive context](/docs/patterns/reactive-context): how a value such as the theme reaches the components
- For AI assistants: `get_api({ package: "styler", symbol: "styled" })` returns the reference
