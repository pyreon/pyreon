# @pyreon/elements

> **Status: Stable.** Covered by the [semver policy](https://pyreon.dev/docs/stability-and-direction). Experimental subpaths, which may change in a minor release: `./native-plugin`.

Five foundational layout primitives — Element, Text, List, Overlay, Portal — plus an Iterator helper.

`@pyreon/elements` is the layer between `@pyreon/styler`/`@pyreon/unistyle` and the high-level UI components. Every layout prop is responsive (single value, mobile-first array, or breakpoint object). `Element` is a three-section flex container (`beforeContent` / `content` / `afterContent`) with an internal fast path that collapses one wrapper layer when only `content` is present — measured 31-45% faster across mount benchmarks. `Overlay` ships a full `useOverlay` hook handling open/close, viewport flipping, ESC, click-outside, scroll tracking, hover delay, and modal overflow-locking — no positioning logic to reinvent. `Iterator` and `List` cover data-driven children with positional metadata; `Portal` renders into an isolated wrapper inside a configurable DOM location.

## Install

```bash
bun add @pyreon/elements @pyreon/core @pyreon/reactivity @pyreon/ui-core @pyreon/unistyle
```

## Quick start

```tsx
import { PyreonUI } from '@pyreon/ui-core'
import { Element, Text, List, Overlay, Portal } from '@pyreon/elements'

<PyreonUI theme={theme}>
  <Element
    tag="button"
    direction="inline"
    alignX="center"
    alignY="center"
    gap={8}
    beforeContent={<Icon name="star" />}
    afterContent={<Icon name="chevron-right" />}
  >
    Click me
  </Element>
</PyreonUI>
```

Render `<PyreonUI>` from `@pyreon/ui-core` once near the app root — it provides breakpoints, root-size, and theme defaults to every element.

## `Element` — three-section flex layout

Most-used primitive. Renders an outer container with optional `beforeContent` / `afterContent` slots flanking the main `content` (children).

```tsx
<Element
  tag="button"
  direction="inline"        // 'inline' | 'rows' | 'reverseInline' | 'reverseRows'
  alignX="center"            // 'left' | 'center' | 'right' | 'spaceBetween' | ...
  alignY="center"            // 'top' | 'center' | 'bottom' | 'stretch' | ...
  gap={8}
  block                     // flex vs inline-flex
  equalCols                  // equalize before/after widths via ResizeObserver
  equalBeforeAfter
  beforeContent={<Icon />}
  afterContent={<Icon />}
>
  Action
</Element>
```

**Content slots** (priority: `children` > `content` > `label`):

| Prop | Type | Notes |
|---|---|---|
| `children` | `VNodeChild` | Standard JSX children |
| `content` | `VNodeChild` | Alternative slot when `children` is awkward |
| `label` | `VNodeChild` | Third fallback; useful in data-driven `List` |
| `beforeContent` | `VNodeChild` | Rendered before the main slot |
| `afterContent` | `VNodeChild` | Rendered after the main slot |

**Layout props** (all responsive):

| Prop | Default | Description |
|---|---|---|
| `tag` | `'div'` | Outer HTML tag |
| `direction` | `'inline'` | `'inline'` (row) / `'rows'` (column) / `'reverseInline'` / `'reverseRows'` |
| `alignX` | `'left'` | Horizontal alignment along the flex direction |
| `alignY` | `'center'` | Cross-axis alignment |
| `gap` | — | Gap between sections |
| `block` | — | `flex` vs `inline-flex` |
| `equalCols` | — | Equal width for before/after columns (snapshot at mount) |
| `equalBeforeAfter` | — | Equalize before/after via live `ResizeObserver` (resilient to async font/content changes) |
| `dangerouslySetInnerHTML` | — | Forwards to `runtime-dom` / `runtime-server` |

Per-section overrides: `contentDirection`, `contentAlignX`, `beforeContentAlignY`, `afterContentDirection`, etc. — every section accepts the same axis props prefixed with the section name.

**No styles through props.** A one-off look of a rocketstyle component built on `Element` is a named modifier on the component, applied by name; `css` is only the escape hatch for a selector or an at-rule, written as a tagged template (``css={css`…`}`` or ``css={(css) => css`…`}``), and a raw CSS string does not type-check. `css` renders into `@layer instance`, after the component's theme.

```tsx
const Grid = BaseGrid.multiple({ threeUp: { gridTemplateColumns: { md: 'repeat(3, minmax(0, 1fr))' } } })
<Grid multiple={['threeUp', compact() && 'dense']} />
```

**Simple-path fast path**: when there's no `beforeContent` / `afterContent` and the tag doesn't need the button/fieldset/legend two-layer flex fix, Element inlines the wrapper helper into ONE styled invocation. Saves one component invocation + one `splitProps` + one `mountChild` per Element. Real-Chromium benchmark drops a 500-child mount from 2.9ms to 1.6ms (-45%).

## `Text` — semantic typography

```tsx
<Text tag="h1">Heading</Text>
<Text paragraph>This renders as a <p>.</Text>
<Text tag="strong">Bold</Text>
```

| Prop | Type | Notes |
|---|---|---|
| `tag` | `'h1'`-`'h6'` / `'p'` / `'span'` / `'strong'` / `'em'` / `'small'` / … | Inline-by-default |
| `paragraph` | `boolean` | Shorthand for `tag="p"` |
| `children` / `label` | `VNodeChild` | Text content |
| `css` | `ExtendCss` | Escape hatch for a selector or an at-rule: a tagged `css` template or a `(css) => …` callback (no raw string) |

## `List` — data-driven children with positional metadata

```tsx
<List
  component={ListItem}
  data={[
    { id: 1, name: 'Alice' },
    { id: 2, name: 'Bob' },
  ]}
  by="id"
  itemProps={(item, { first, last, odd, even, index }) => ({
    highlighted: first,
    separator: !last,
  })}
/>

// With root Element wrapper — gap/direction/align take effect
<List
  rootElement
  direction="rows"
  gap={8}
  component={Card}
  data={items}
/>
```

| Prop | Type | Notes |
|---|---|---|
| `data` | `Array<string \| number \| object>` | Source data |
| `component` | `ComponentFn \| HTMLTags` | Renders per item. A tag name makes one element, with the fields as text and attributes: `component="li"`. An item can bring a component (not a tag name) in its own field `component` |
| `valueName` | `string` | Prop name for scalar values (default `'children'`) |
| `by` | `string \| (item) => Key` | Key extractor |
| `itemProps` | `object \| (item, meta) => object` | Extra props for the `component` of each item. A child that is written out (`<List><li>…</li></List>`) gets none; development builds warn. With a tag name, `innerHTML`, `dangerouslySetInnerHTML` and `srcdoc` come from here, not from the item |
| `wrapComponent` | `ComponentFn \| HTMLTags` | Wrapper around each item |
| `rootElement` | `boolean` | Wrap in an `Element` (enables `direction` / `gap` / `align`) |

The callbacks of `itemProps` and `wrapProps` get the position of an item as their second argument: `{ index, first, last, odd, even, position }`.

Without `data` the children are the items. Since 0.64 it does not matter if one stands alone, in an array or in a fragment:

- An element or text is shown as it is.
- A component that is not made yet, `<List itemProps={…}>{Row}</List>`, is made with what `itemProps` gives.
- A function without parameters is a value that can change. The compiler makes one of `{open() ? <A /> : <B />}`, and the list shows the value of now.

`Util` and `Overlay` read their children by the same rule. Write `<Panel />` for a component. `{Panel}` without parameters is a function that is read, so the panel is made again when a signal changes that it reads in its setup. Its effects and `onCleanup` callbacks of the time before end then; `onMount` and `onUnmount` in it are for the first time only.

In an app that is written for React, Preact, Vue or Solid, `{Panel}` keeps its state when the app renders again, and `A` and `B` of `{flag ? A : B}` each have their own. In React and Preact the text of the function tells them apart, because a function that stands in the JSX is a new one in each render. Two components that one function of yours makes have the same text: write `<A />` and `<B />`, or give them a `displayName`.

JavaScript counts no parameter in `(props = {}) => …` and `(...all) => …`. Such a component is read as a value too and gets no props from `itemProps`. Remove the default, give it a `displayName`, or pass it as `component`.

## `Iterator` — lower-level data iterator

Same data/component model as `List`, four typed overloads (simple values, object values, children-only, loose forwarding) so spread-pattern wrapping (`<Iterator {...wrapperProps} />`) typechecks. Use when you don't need List's auto-wrap layout — e.g. emitting a flat array of `<option>` elements inside a `<select>`.

## `Overlay` + `useOverlay` — dropdowns / tooltips / popovers / modals

`Overlay` takes a `trigger` and a content (`children`) render prop — each receives a
`ref` it MUST attach to its root node (that's how the hook measures, positions,
wires click-outside, and restores focus):

```tsx
<Overlay
  openOn="click"
  closeOn="clickOutsideContent"
  type="dropdown"
  align="bottom"
  alignX="left"
  offsetY={4}
  closeOnEsc
  trigger={(t) => <button ref={t.ref}>Open menu</button>}
>
  {(c) => (
    <ul ref={c.ref}>
      <li>Profile</li>
      <li>Sign out</li>
    </ul>
  )}
</Overlay>
```

The content also receives the resolved `align` / `alignX` / `alignY` as LIVE
reactive props, so a viewport-edge flip re-styles it in place — the content
subtree is NOT remounted (any input the user is typing in a popover survives).

For headless control, use the hook directly:

```tsx
const o = useOverlay({
  openOn: 'click',
  closeOn: 'clickOnTrigger',
  type: 'tooltip',
  align: 'top',
  onOpen: () => track('tooltip-open'),
})
// attach o.triggerRef to the anchor, o.contentRef to the floating node;
// o.active() is the open-state signal; o.showContent() / o.hideContent()
// control it; o.setContentPosition() reflows when the content SIZE changes.
```

Built-in behaviour:
- **Viewport-edge flipping** — automatically flips align when the content would overflow. A centered layer lines up with its trigger on that side, or stands at the edge of the window.
- **Position-on-open** — content is anchored to the trigger the moment it opens (no scroll/resize needed).
- **Throttled positioning** — scroll + resize listeners throttled (default `throttleMs` 200ms).
- **ESC + click-outside** — opt-in via `closeOnEsc` / `closeOn: 'clickOutsideContent'`.
- **Hover delay + reachable content** — `hoverDelayMs` debounces open/close for `openOn: 'hover'`, and the tooltip/dropdown STAYS OPEN while the pointer is over its content (the content-hover listeners re-bind as the content mounts).
- **Focus management** — focus returns to the opener on close (all types); `type: 'modal'` also focuses into the content on open and traps Tab / Shift+Tab (the WAI-ARIA dialog pattern), also after a click on its text. A layer that was opened from it keeps its own Tab order. It shares one stack with `useFocusTrap` of `@pyreon/hooks`: only the dialog on top answers.
- **Modal overflow lock** — `type: 'modal'` ref-counts `document.body` overflow so nested modals don't double-lock.

`OverlayProvider` + `useOverlayContext` coordinate nested overlays (a child overlay blocks its parent from closing while open). A root `<OverlayProvider>` establishes the context with no-op defaults; its coordination props are optional.

## `Portal` — render into a different DOM location

```tsx
<Portal tag="section">
  <Modal />
</Portal>
```

Creates a per-instance wrapper element (default `<div>`, configurable via `tag`) INSIDE `DOMLocation` (default `document.body`). Multiple portals share `DOMLocation` without intermingling children — each gets its own wrapper. The wrapper takes no other props: put classes, `data-*` and `aria-*` on your own element inside it. The server renders nothing for a Portal.

| Prop | Default | Notes |
|---|---|---|
| `DOMLocation` | `document.body` | Destination element (`HTMLElement`) |
| `tag` | `'div'` | Wrapper HTML tag |

## `Util` — a class and a style for the child, without an element around it

```tsx
// <p class="note highlight" style="opacity: 0.5">
<Util className="highlight" style={{ opacity: 0.5 }}>
  <p class="note">Saved</p>
</Util>
```

The child is an element or a component; in a list or a fragment each one gets them. What the child sets itself stays: the classes are joined, and where both set the same CSS property, the value of the child wins. A component gets `className` and `style` as props and has to put them on its element. `<Show>` and `<For>` take no class: write a condition, or put `Util` inside.

## Responsive values

```ts
direction="inline"                                  // single value
direction={['rows', 'inline']}                       // mobile-first array
direction={{ xs: 'rows', md: 'inline', lg: 'inline' }} // breakpoint object
```

Applies to `tag`, `direction`, `alignX`, `alignY`, `gap`, `block`, `equalCols`, and every per-section variant.

## Gotchas

- **Wrapper drops the children slot for void tags** (`<hr>`, `<input>`, `<img>`, `<br>`, etc.) so `{undefined}` JSX slots don't trip runtime-dom's "void element cannot have children" warning. If you author a custom wrapper that forwards `children`, branch on `getShouldBeEmpty(tag)` first.
- **`<Portal>` creates a per-instance wrapper INSIDE `DOMLocation`** — `document.body.firstChild` is not your modal, and the wrapper takes no attributes; give an element of your own content an `id` or `data-*` and query for that.
- **`equalBeforeAfter` uses `ResizeObserver`** and falls back to a one-shot measurement when the API is unavailable (SSR, older runtimes). For async content (font swaps, lazy images) you want `equalBeforeAfter`, not `equalCols`.
- **Element's `direction` accepts `'inline' | 'rows' | 'reverseInline' | 'reverseRows'`** — `'row'` is invalid (caught by TS).
- **`Iterator` ships 4 overloads with a `LooseProps` fallback** so `<Iterator {...wrapperProps} />` forwarding patterns typecheck. The trade-off: mixed-shape arrays (`[1, {id:1}, null]`) bind to the fallback rather than failing at the type level. Runtime still picks the right mode based on which props are populated.

## Documentation

Full docs: [pyreon.dev/docs/elements](https://pyreon.dev/docs/elements) (or `docs/src/content/docs/elements.md` in this repo).

## Native (iOS / Android)

`Element` lowers to the canonical `Stack` on SwiftUI and Compose; `Text`, `List`, `Overlay` and `Portal` are DOM-based and stay web-only (the compiler names them). The compile-time half ships in this package (`src/native-plugin/`, declared in `package.json` as `pyreon.native.plugin` and discovered by `pyreon-native`), not in `@pyreon/native-compiler`.

## License

MIT
