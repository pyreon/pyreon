# @pyreon/coolgrid

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction). Experimental subpaths, which may change in a minor release: `./native-plugin`.

Context-cascading responsive grid — Container, Row, Col with custom columns and breakpoints.

`@pyreon/coolgrid` is a Bootstrap-style flexbox grid where every numeric prop is responsive (single value, mobile-first array, or breakpoint-keyed object). Configuration (`columns`, `gap`, `gutter`, `padding`, `contentAlignX`) cascades through Pyreon's context system — set it on `Container` and every nested `Row` / `Col` inherits, with explicit per-element overrides. Breakpoint names and column counts are not hardcoded: ship with the default Bootstrap-4 theme or define your own (`{ phone: 0, tablet: 600, desktop: 1024 }` × `columns: 24`). Built on `@pyreon/unistyle` + `@pyreon/styler`.

## Install

```bash
bun add @pyreon/coolgrid @pyreon/core @pyreon/reactivity @pyreon/ui-core @pyreon/unistyle @pyreon/styler
```

## Quick start

```tsx
import { PyreonUI } from '@pyreon/ui-core'
import { Container, Row, Col, theme } from '@pyreon/coolgrid'

<PyreonUI theme={theme}>
  <Container>
    <Row>
      <Col size={{ xs: 12, md: 8 }}>Main content</Col>
      <Col size={{ xs: 12, md: 4 }}>Sidebar</Col>
    </Row>
  </Container>
</PyreonUI>
```

`<PyreonUI>` (from `@pyreon/ui-core`) provides breakpoints, root-size, and grid defaults to the subtree. One at the app root; nest another `<PyreonUI theme={…}>` to scope different breakpoints to a subtree.

## Components

### `<Container>` — outermost grid boundary

Sets max-width and seeds the configuration context for descendants.

```tsx
<Container columns={12} gap={16} gutter={24} padding={16} width={{ xs: '100%', lg: 1140 }}>
  <Row>…</Row>
</Container>
```

| Prop | Type | Description |
|---|---|---|
| `columns` | `ValueType` | Number of grid columns (default 12) |
| `gap` | `ValueType` | Space between columns |
| `gutter` | `ValueType` | Vertical space between the rows; needs a `gap` (`gap={0}` works) |
| `padding` | `ValueType` | Column inner padding |
| `contentAlignX` | `'center' \| 'left' \| 'right' \| 'spaceAround' \| 'spaceBetween' \| 'spaceEvenly'` | Horizontal alignment |
| `width` | `ContainerWidth \| (widths) => ContainerWidth` | Container max-width override |
| `as` | tag string | The tag of the container, `'div'` by default |
| `component` | `HTMLTags \| ComponentFn` | A component of your own or another tag as the container |
| `css` | `ExtraStyles` | Extend container styling |

Container-level configuration props cascade to every nested Row and Col through context.

### `<Row>` — flex wrapper

Inherits Container config; can override any cascading prop.

```tsx
<Row contentAlignX="center" gap={[8, 16, 24]}>
  <Col>One</Col>
  <Col>Two</Col>
</Row>
```

Setting `size` on Row applies it as the DEFAULT for every Col inside:

```tsx
<Row size={6}>
  <Col>Half</Col>
  <Col>Half</Col>
</Row>
```

### `<Col>` — individual column

Width is calculated as `(size / columns)` of the parent Row.

```tsx
<Col size={4}>1/3 width on every breakpoint</Col>
<Col size={{ xs: 12, sm: 6, lg: 4 }}>Responsive</Col>
<Col size={{ xs: 0, md: 6 }}>Hidden on xs (size 0 → moved off-screen)</Col>
```

| Prop | Type | Description |
|---|---|---|
| `size` | `ValueType` | Column span (of `columns`) |
| `padding` | `ValueType` | Override inner padding |
| `as` | tag string | The tag of the column, `'div'` by default |
| `component` | `HTMLTags \| ComponentFn` | A component of your own or another tag as the column |
| `css` | `ExtraStyles` | Extend column styling |

## Responsive values

Every numeric prop accepts three shapes:

```tsx
const columns = (
  <Row>
    {/* one value for every breakpoint */}
    <Col size={6} />

    {/* from the smallest breakpoint up: xs, sm, md, lg, xl */}
    <Col size={[12, 6, 4]} />

    {/* by the name of the breakpoint */}
    <Col size={{ xs: 12, md: 6, lg: 4 }} />
  </Row>
)
```

## Custom breakpoints / columns

```tsx
<PyreonUI
  theme={{
    rootSize: 16,
    breakpoints: { phone: 0, tablet: 600, desktop: 1024, wide: 1440 },
    grid: {
      columns: 24,
      container: { phone: '100%', tablet: 540, desktop: 960, wide: 1400 },
    },
  }}
>
  <Container columns={24}>
    <Row>
      <Col size={16}>Two thirds of 24</Col>
      <Col size={8}>One third of 24</Col>
    </Row>
  </Container>
</PyreonUI>
```

## Default theme

The `theme` export ships Bootstrap-4 defaults:

```ts
{
  rootSize: 16,
  breakpoints: { xs: 0, sm: 576, md: 768, lg: 992, xl: 1200 },
  grid: {
    columns: 12,
    container: { xs: '100%', sm: 540, md: 720, lg: 960, xl: 1140 },
  },
}
```

## Cascading model

```text
<Container columns={12} gap={16}>
   ↓ context push
  <Row>          inherits columns=12, gap=16; can override
     ↓ context push
    <Col size={4}> inherits columns, gap → width = 4 / 12 = 33.33%
```

Each level pushes its overrides into the context; children read the merged stack. Props set at a deeper level override the ancestor for that subtree only.

## Custom underlying elements

`as` sets the tag of any layer, `component` puts a component of your own or another tag in its place:

```tsx
<Container component={MyContainerWrapper}>
  <Row as="section">
    <Col as="article">…</Col>
  </Row>
</Container>
```

## Gotchas

- **coolgrid has no provider of its own** — it reads the theme `<PyreonUI>` (from `@pyreon/ui-core`) provides. When the theme has no grid keys, coolgrid falls back to its defaults (12 columns, xs–xl breakpoints, and the default container widths when the theme has no breakpoints of its own).
- **`size: 0` is meaningful** — it hides the column at that breakpoint by moving it off-screen (`position: fixed; left: -9999px` — not `display: none`), not "zero-width but still in flow".
- **`gutter` is the vertical space between rows**, not a padding of the container. Without a numeric `gap` it does nothing; `gap={0}` is enough.
- **The layout props follow a signal** (since 0.62): `size`, `gap`, `padding`, `columns`, `gutter`, `contentAlignX`, `width` and `css`, also from the Row or Container above. `<Col size={wide() ? 12 : 6}>` gets a new class; the element stays. A prop that is `undefined` counts as not set. The tag (`component`, `as`) is chosen once.
- **Set `columns` on the Container.** A Row can have its own count, for that Row only, but the cascade is easier to follow with one count for the whole grid.
- **A nested `<PyreonUI theme={…}>` starts fresh.** The inner one uses its own theme — it does not merge the outer theme's overrides.

## Documentation

Full docs: [pyreon.dev/docs/coolgrid](https://pyreon.dev/docs/coolgrid) (or `docs/src/content/docs/coolgrid.md` in this repo).

## Native (iOS / Android)

`Container` and `Row` lower to native stacks, and a `<Col size={n}>` with a literal integer span to a fractional width of a 12-column grid (a responsive or non-literal `size` collapses to an equal-fill child with a named warning). The compile-time half ships in this package (`src/native-plugin/`, declared in `package.json` as `pyreon.native.plugin` and discovered by `pyreon-native`), not in `@pyreon/native-compiler`.

## License

MIT
