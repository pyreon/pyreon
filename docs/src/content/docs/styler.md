---
title: Styler
description: Write the CSS of a component next to the component, with styled(), css, keyframes and a theme, on the server and in the browser.
---

`@pyreon/styler` lets you write the CSS of a component in the same file as the component. Each component gets its own class name, so its styles stay with it. Use it for the components of your app. For a design system with many variants and sizes, use [rocketstyle](/docs/rocketstyle), which builds on this package.

<PackageBadge name="@pyreon/styler" href="/docs/styler" />

## Installation

:::code-group

```bash [npm]
npm install @pyreon/styler
```

```bash [bun]
bun add @pyreon/styler
```

```bash [pnpm]
pnpm add @pyreon/styler
```

```bash [yarn]
yarn add @pyreon/styler
```

:::

## Quick Start

```tsx
import { styled } from '@pyreon/styler'

const Button = styled('button')<{ $kind?: 'primary' | 'danger' }>`
  padding: 8px 16px;
  color: white;
  background: ${(props) => (props.$kind === 'danger' ? '#b91c1c' : '#1d4ed8')};
  border: none;
  border-radius: 4px;

  &:hover {
    filter: brightness(0.9);
  }
`

export function Toolbar() {
  return (
    <div>
      <Button onClick={() => console.log('Saved')}>Save</Button>
      <Button $kind="danger">Delete</Button>
    </div>
  )
}
```

- `styled('button')` makes a component that renders a `<button>`. It needs no provider and no setup.
- The type in angle brackets lists the props that the CSS reads. TypeScript checks them where you use the button.
- A function in the CSS gets the props and returns the value to write there.
- A prop whose name starts with `$` is only for the CSS. It does not appear in the HTML.

## What follows a signal

A Pyreon component runs once. A styled component works out its CSS in that one run, when it appears on the page. Its attributes and children can still follow a signal afterwards:

| Follows a signal | Stays as it was at the start |
| --- | --- |
| `class`, `style`, `data-*`, `aria-*` and other HTML attributes | every function in the CSS, with the props and the theme it reads |
| the children | the tag in the `as` prop |

So write every look into the CSS once, and let the signal change an attribute or a CSS variable:

```tsx
import { signal } from '@pyreon/reactivity'
import { styled } from '@pyreon/styler'

const Panel = styled('section')`
  max-width: 400px;
  padding: 16px;
  border: 1px solid #d4d4d8;

  &.is-wide {
    max-width: none;
  }

  &[data-state='failed'] {
    border-color: #b91c1c;
  }
`

const Bar = styled('div')`
  width: var(--progress);
  height: 8px;
  background: #1d4ed8;
`

export function Upload() {
  const wide = signal(false)
  const state = signal<'running' | 'failed'>('running')
  const percent = signal(20)

  return (
    <Panel class={wide() ? 'is-wide' : ''} data-state={state()}>
      <Bar style={{ '--progress': `${percent()}%` }} />
      <button onClick={() => wide.set(!wide())}>Change the width</button>
      <button onClick={() => percent.set(100)}>Finish</button>
      <button onClick={() => state.set('failed')}>Fail</button>
    </Panel>
  )
}
```

| What changes | What to use |
| --- | --- |
| Something is on or off | A class |
| One state out of a few | A `data-*` attribute. An `aria-*` attribute such as `aria-invalid` works the same way, and screen readers understand it too. |
| A number, a size or a colour | A CSS variable, set in `style` |
| The variant or size of a component in a design system | A [rocketstyle](/docs/rocketstyle) component |

Each message gets its colour from `$tone` once. The text size is a CSS variable that follows a signal:

<Example file="./examples/styler/dynamic-styling" title="Fixed colours, live text size" />

:::warning{title="A prop that the CSS reads does not follow a signal"}
```tsx
// Stays blue when `failed` changes later.
<Button $kind={failed() ? 'danger' : 'primary'}>Retry</Button>
```

With a rocketstyle component, a signal in `state`, `size` or `variant` does change the class: `<Button state={failed() ? 'danger' : 'primary'}>`. [Styling and theming](/docs/guides/styling-theming) shows how to build one.
:::

## Types for your props

List the props that the CSS reads in angle brackets after `styled('…')` or `styled.button`. Without that list every prop has the type `unknown`. You can test an `unknown` prop, as in `props.$active ? 'blue' : 'gray'`, but TypeScript does not let you write its value into the CSS.

TypeScript checks only the props in the list. To have the values of HTML attributes checked too, and to get the right type for an event, add the types from `@pyreon/core`:

```tsx
import type { ButtonAttributes } from '@pyreon/core'
import { styled } from '@pyreon/styler'

const IconButton = styled('button')<ButtonAttributes & { $size?: number }>`
  width: ${(props) => props.$size ?? 32}px;
  height: ${(props) => props.$size ?? 32}px;
`

export const CloseButton = () => (
  <IconButton $size={24} aria-label="Close" onClick={(event) => event.currentTarget.blur()}>
    ×
  </IconButton>
)
```

TypeScript does not report a name that it does not know. Check the spelling when an attribute has no effect.

There is also `InputAttributes`, `AnchorAttributes`, `FormAttributes`, `ImgAttributes`, `SelectAttributes` and `TextareaAttributes`, and `PyreonHTMLAttributes` for every other element. With these types, write a CSS variable as text: ``style={`--progress: ${percent()}%`}``.

The types for a theme are described under [Theming](#theming).

## `css` Tagged Template

`css` holds a piece of CSS that you can use in several components. On its own it adds nothing to the page. Put it inside a `styled()` template, or turn it into a class with [`useCSS`](#usecsscssresult-props).

```ts
import { css } from '@pyreon/styler'

const baseStyles = css`
  font-size: 14px;
  line-height: 1.5;
`
```

`css` returns a `CSSResult` instance that stores the template strings and interpolated values as-is. No CSS processing happens at creation time.

### Interpolations

Values interpolated into `css` templates can be:

- **Strings and numbers** -- inserted directly into the CSS string.
- **Functions** -- called with the props when the component mounts. The return value can be any value from this list.
- **Nested `CSSResult`** -- resolved and inlined.
- **Arrays** -- each item is resolved, and the results are joined.
- **Booleans, `null`, `undefined`** -- produce an empty string (useful for conditional styles).

```ts
const dynamicStyles = css`
  color: ${(props) => (props.active ? 'blue' : 'gray')};
  opacity: ${(props) => (props.disabled ? 0.5 : 1)};
`
```

**A value stays in the rule of its component.** The sheet writes the CSS of a component so that it ends where its rule ends, on the server and on the client. A declaration that would end the rule (`'red}'`, `"it's"`) is not used, and the other declarations stay. A bracket that stays open (`'rgb(1, 2, 3'`) holds what follows it, as in a browser, and is closed at the end of the component's CSS. A development build warns in both cases. `createGlobalStyle` has no rule of its own around the text: a value in it is CSS for the whole page, so only use values the app controls there.

An interpolated value is CSS source: a balanced value can still add declarations and nested rules to the component. For a value the app does not control (user input, a profile colour), set it in the `style` prop, directly or as a CSS variable. There it can only affect that element:

```tsx
const Badge = styled('span')`
  color: var(--badge-color, inherit);
`

<Badge style={{ '--badge-color': user.color }} />
```

### Static Interpolations

String and number interpolations are static -- their value never depends on props, so it's fixed for the life of the `CSSResult`. When a `css` result made entirely of static interpolations is nested inside another `css`/`styled` template (`` ${resetStyles} ``), the resolved text is memoized on first use and reused on every subsequent resolve instead of being recomputed:

```ts
const color = 'red'
const size = 16
const styles = css`
  color: ${color};
  font-size: ${size}px;
`
```

### Nested CSS Results

You can compose `css` results by nesting them:

```ts
const resetStyles = css`
  margin: 0;
  padding: 0;
  box-sizing: border-box;
`

const cardStyles = css`
  ${resetStyles}
  border: 1px solid #ddd;
  border-radius: 8px;
`
```

A shared piece that reads a prop and writes its value into the CSS needs a type for the prop. Write it as a function that returns `css`:

```ts
const padded = (props: { $padding: number }) => css`
  padding: ${props.$padding}px;
`

const Box = styled('div')<{ $padding: number }>`
  ${padded}
  border: 1px solid #ddd;
`
```

### Conditional Styles

Use boolean/null returns for conditional inclusion:

```ts
const styles = css`
  display: flex;
  ${(props) => (props.centered ? 'align-items: center; justify-content: center;' : false)}
  ${(props) => (props.gap ? `gap: ${props.gap}px;` : null)}
`
```

### Multiple Interpolations

A single `css` template can contain any number of interpolations:

```ts
const styles = css`
  color: ${'red'};
  font-size: ${16}px;
  padding: ${8}px ${16}px;
`
```

### `CSSResult`

`CSSResult` holds the raw template strings and values — it is the (type-only)
type returned by `css`. Create one with the `css` tagged template, not `new`:

```ts
import { css, type CSSResult } from '@pyreon/styler'

const result: CSSResult = css`color: ${'red'};`
```

Properties:

- `strings: TemplateStringsArray` -- the static template parts
- `values: Interpolation[]` -- the interpolated values

### Resolving a `CSSResult` to a string

A `CSSResult` is lazy — call `.toString()` for the static form, or the exported
`resolve(strings, values, props)` to supply props for function interpolations.
(To get an injected **class name** instead of a raw string, use `useCSS(result, props)`.)

```ts
// @check
import { css } from '@pyreon/styler'

const result = css`
  color: red;
  font-size: 14px;
`
const cssString: string = result.toString()
// => "\n  color: red;\n  font-size: 14px;\n" — the RAW interpolated text,
// whitespace and all. `.toString()` / `resolve()` do NOT normalize.
```

With dynamic props:

```ts
import { css, resolve } from '@pyreon/styler'

const dynamicResult = css`
  color: ${(props) => (props.active ? 'blue' : 'gray')};
`
const cssString2 = resolve(dynamicResult.strings, dynamicResult.values, { active: true })
// => "\n  color: blue;\n"
```

`.toString()` / `resolve()` are intentionally the raw, un-normalized form — they're the primitive the rest of the package builds on. Every consumer that actually inserts CSS (`styled()`, `createGlobalStyle`, `keyframes`, `useCSS`) additionally passes the result through `normalizeCSS()` before hashing/inserting it, which is where comment-stripping and whitespace-collapsing happen (see [CSS Normalization](#css-normalization) below):

```ts
// @check
import { normalizeCSS, resolve } from '@pyreon/styler'

const raw = resolve([`\n  color: red;\n  /* note */ font-size: 14px;\n`] as unknown as TemplateStringsArray, [], {})
const normalized: string = normalizeCSS(raw)
// => "color: red; font-size: 14px;"
```

## `styled(tag, options?)`

Makes a component with its own CSS. `tag` is the name of an HTML element, or a component that puts the `class` it receives on its element.

```ts
import { styled } from '@pyreon/styler'

const Card = styled('div')`
  padding: 16px;
  border: 1px solid #ddd;
  border-radius: 8px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
`
```

The two-step API: `styled(tag)` returns a tagged template function, and calling that with a template literal returns the component.

### Static CSS (Fast Path)

When a template has no functions, its class is worked out once, when the file loads. Every use of the component shares it.

```ts
const StaticBox = styled('div')`
  display: flex;
  padding: 16px;
  background: #f5f5f5;
`
```

Strings and numbers count as static too:

```ts
const color = 'royalblue'
const padding = 12

const StaticButton = styled('button')`
  color: ${color};
  padding: ${padding}px;
`
```

### Dynamic Styles

A function in the template gets the props of the component. It runs once for each component, when that component mounts:

```tsx
const looks = {
  info: { background: '#dbeafe', color: '#1e40af' },
  success: { background: '#dcfce7', color: '#166534' },
  error: { background: '#fee2e2', color: '#991b1b' },
}

const Alert = styled('div')<{ $kind: keyof typeof looks }>`
  padding: 12px 16px;
  border-radius: 4px;
  background: ${(props) => looks[props.$kind].background};
  color: ${(props) => looks[props.$kind].color};
`

const failed = <Alert $kind="error">Something went wrong</Alert>
const done = <Alert $kind="success">Saved</Alert>
```

Two alerts of the same kind have the same CSS, so they share one class. A signal in `$kind` does not change the class later: see [What follows a signal](#what-follows-a-signal).

### Polymorphic `as` Prop

Every styled component takes an `as` prop that changes the HTML tag where you use it:

```tsx
const Text = styled('span')`
  font-size: 16px;
  color: #333;
`

const paragraph = <Text as="p">This is a paragraph.</Text>
const heading = <Text as="h1">This is a heading.</Text>
```

Without `as`, the component uses its own tag. The tag is read once, when the component mounts.

### `shouldForwardProp`

By default, standard HTML attributes, event handlers (`on*`), `data-*`, and `aria-*` props are forwarded to the DOM element. Custom styling props (like `primary`, `variant`, `spacing`) are filtered out automatically to prevent invalid DOM attributes.

A DOM element gets:

- **Every attribute of the HTML standard**, in the standard's spelling and in camelCase: `tabindex` and `tabIndex`, `popovertarget` and `popoverTarget`.
- **Event handlers**: every prop that starts with `on` and a capital letter, such as `onClick`, `onToggle` or a custom event.
- **Every name with a dash**: `data-*`, `aria-*`, `stroke-width`.

A few HTML attributes are also common names for styling props. They pass only on the elements that have them: `color` on `<link>`, `label` on `<option>`, `<optgroup>` and `<track>`, `content` and `property` on `<meta>`, `data` on `<object>`, `kind` on `<track>`, `command` on `<button>`, and `alpha`, `colorspace` and `switch` on `<input>`. A custom element gets all of these.

To keep any other styling prop out of the DOM, start its name with `$`.

On `styled('svg')` these rules let `width`, `height` and names with a dash through, but not `viewBox`, `fill` or `d`. Name the ones you use with `shouldForwardProp`:

```tsx
const Icon = styled('svg', {
  shouldForwardProp: (prop) => ['viewBox', 'width', 'height', 'fill', 'aria-hidden'].includes(prop),
})`
  display: block;
`
```

`children` is **not** part of this list — component children are extracted from `props.children` and passed through separately (as the element's rendered children), never as a spread-in prop, so they always reach the element regardless of `shouldForwardProp`.

Override this behavior with the `shouldForwardProp` option:

```ts
const Box = styled('div', {
  shouldForwardProp: (prop) => prop !== 'spacing',
})<{ spacing: number }>`
  padding: ${(props) => props.spacing}px;
`

// 'spacing' is used for styles but not forwarded to the DOM
<Box spacing={16} id="my-box" />
// Renders: <div id="my-box" class="pyr-...">
```

Block all prop forwarding:

```ts
const PureStyled = styled('div', {
  shouldForwardProp: () => false,
})`
  display: flex;
`
// Only class is set, no other props forwarded
```

### `layer` — CSS `@layer` wrapping

`styled(tag, { layer })` wraps every rule this component generates in `@layer <name> { ... }`. This is how the framework's own UI layers avoid specificity wars: `@pyreon/elements` inserts its base layout rules under `layer: 'elements'`, `@pyreon/rocketstyle` inserts theme rules under `layer: 'rocketstyle'`, and a per-instance `css` prop on an Elements primitive lands in `instance`. The framework declares the cascade order once (`@layer elements, rocketstyle, instance;`), so a rocketstyle theme rule always beats an Elements base rule, and a `css` prop passed on one instance beats both, regardless of source order or selector specificity. Unlayered CSS still beats every layer.

```ts
const Panel = styled('div', { layer: 'app-base' })`
  padding: 16px;
`
// Emits: @layer app-base { .pyr-xyz { padding: 16px; } }
```

A NAMED `@layer <name> { … }` block written inside a component's CSS goes into that top-level layer, under the same class name, instead of becoming a sublayer of the component's own `layer`. That is how one Elements class puts its base layout in `elements` and the instance `css` escape hatch in `instance`:

```ts
const Box = styled('div', { layer: 'elements' })`
  display: flex;
  @layer instance { @media (min-width: 768px) { display: grid; } }
`
// Emits: @layer elements{.pyr-xyz{display: flex;}}
//        @layer instance{@media (min-width: 768px){.pyr-xyz{display: grid;}}}
```

A layer block nested inside another becomes the dotted sublayer (`@layer a { @layer b {…} }` → `a.b`), and anonymous `@layer { … }` blocks are left as they are.

#### With Tailwind, or another sheet with layers

A layer takes its place in the order where the page first names it. If Tailwind loads after the styler, its reset (`base`) comes after `elements` and `rocketstyle` and takes the padding off these components. Name the order in the first sheet of the page, before Tailwind and before the styler:

```html title="index.html"
<head>
  <style>@layer theme, base, elements, rocketstyle, instance, components, utilities;</style>
```

The components then win over the reset, and a class such as `p-4` wins over the components. The same line further down, for example in your `global.css`, can be too late: a layer that has its place keeps it. Under a policy with `style-src 'self'`, put the line into a file of its own and link that file first.

`insertLayer` on `sheet.insert()` is the lower-level per-call equivalent (see below). The sheet feature-detects `@layer` support once, when it first mounts its `<style>` element (by attempting to insert an `@layer` ordering rule and catching the failure): on the **client**, if that probe fails (e.g. a very old browser, or happy-dom in tests), every later `layer` wrapper is omitted entirely and rules are inserted un-layered — an unsupported `@layer` block would otherwise have its whole body dropped by the parser, which is worse than no layering. On the **server** the `@layer` wrapper is always emitted (SSR output is served to real, `@layer`-capable browsers). See [`sheet.insertGlobal(css)`](#sheetinsertglobalcss) for the equivalent fallback in the global-CSS path.

### Restyling a Component: `styled(Base)`

`styled()` also takes a component. Over one that `styled()` made itself, it adds a level to it:

```ts
const Button = styled('button')<{ $color?: string }>`
  color: white;
  background: ${(p) => p.$color ?? 'gray'};
`

const Wide = styled(Button)`
  padding: 0 48px;
  background: navy;
`

<Wide $color="red" as="a" href="/start" />
// one <a> with the class of Button and the class of Wide
```

- The element has **the class of every level**, and the rule of the outer one comes later. `Wide` wins over `Button` on every page, also where one of the two depends on props. Each level keeps its own `layer`, and layers come before the order of the levels.
- A selector that names the class of `Button` applies to `Wide` too: with `& + & { margin-left: 8px; }` in `Button`, the two next to each other have the gap.
- **Props** reach the functions of every level, the `$` ones too: `$color` above is read by the CSS of `Button`.
- **`as`** changes the element and keeps the CSS of all levels.
- **`shouldForwardProp`** on several levels: a prop reaches the element only if each of these filters allows it. A `Base` without one allows what an element takes by default, and a `$` prop never passes.
- A **global style** that sets the same property as both stands between them if it is defined between them: it wins over `Button`, and `Wide` wins over it.

With another kind of component between the two (a plain function, one from `attrs()` or `rocketstyle()`), `styled()` passes its class on through the `class` prop. The rule that was written later wins then: that is the outer one, except where only the inner one depends on props. If both set the same property, give the inner one a [`layer`](#layer-css-layer-wrapping): CSS without a layer wins over it.

### Class Merging

A `class` that you pass is added after the generated class name:

```tsx
const Box = styled('div')`display: flex;`

const box = <Box class="custom-class" />
// class="pyr-1gsnvr5 custom-class"
```

The value can be anything a plain element takes: text, a list, an object, a mix of them, or an accessor. The generated name always comes first, and a value that reads a signal stays live:

```tsx
<Box class={['card', isWide() && 'is-wide']} />
// class="pyr-abc123 card is-wide", then class="pyr-abc123 card"

<Box class={{ active: isActive(), muted: false }} />
// class="pyr-abc123 active"
```

When the CSS is empty, only the user class is applied:

```tsx
const Empty = styled('div')``

const empty = <Empty class="only-this" />
// class="only-this"
```

### Children Forwarding

Children go into the element, and they follow signals as in any other component:

```tsx
const Wrapper = styled('div')`padding: 16px;`

const one = <Wrapper>Hello</Wrapper>
const several = (
  <Wrapper>
    <span>A</span>
    <span>B</span>
  </Wrapper>
)
```

### Empty CSS

When the CSS template resolves to an empty string (or only whitespace), no class name is generated:

```ts
const NoStyles = styled('div')``
// Renders <div> with no class attribute
```

## `styled.<tag>` Proxy shorthand

For common HTML tags there is a shorter form. `styled.div` is the same as `styled('div')`:

```ts
import { styled } from '@pyreon/styler'

const Title = styled.h1`
  margin-bottom: 16px;
  font-size: 24px;
  font-weight: bold;
`

const Link = styled.a`
  color: royalblue;
  text-decoration: none;

  &:hover {
    text-decoration: underline;
  }
`

const Input = styled.input<{ $wide?: boolean }>`
  width: ${(props) => (props.$wide ? '100%' : 'auto')};
  padding: 8px 12px;
  border: 1px solid #ccc;
  border-radius: 4px;
`
```

TypeScript knows this form for the tags that are used most. For others, such as `dialog` or `kbd`, write `styled('dialog')`. That form takes every tag, and it is also the one that accepts options.

## `keyframes`

Defines a CSS `@keyframes` animation. The result has a `name`, which you write into the `animation` of a component:

```ts
import { keyframes, styled } from '@pyreon/styler'

const spin = keyframes`
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
`

const Spinner = styled('div')`
  width: 24px;
  height: 24px;
  border: 2px solid #ccc;
  border-top-color: royalblue;
  border-radius: 50%;
  animation: ${spin.name} 1s linear infinite;
`
```

`spin.name` is a name such as `pyr-kf-15hwl6b`, made from the content of the keyframes. The `@keyframes` rule is added to the stylesheet right away.

Since 0.62, TypeScript also accepts the result itself, without `.name`: `animation: ${spin} 1s`. That works in `css`, in `styled` and in the `.styles()` of a Rocketstyle component.

Do not write a `@keyframes` rule inside the CSS of a component. It ends up inside the rule of the class, and browsers ignore it there. Since 0.62, the development build shows a warning when that happens. It does the same for other rules that work only at the top level of a stylesheet, such as `@font-face`: those go into [`createGlobalStyle`](#createglobalstyle).

### Fade In/Out

```ts
const fadeIn = keyframes`
  from { opacity: 0; transform: translateY(-10px); }
  to { opacity: 1; transform: translateY(0); }
`

const fadeOut = keyframes`
  from { opacity: 1; transform: translateY(0); }
  to { opacity: 0; transform: translateY(10px); }
`

const FadeInBox = styled('div')`
  animation: ${fadeIn.name} 0.3s ease-out forwards;
`
```

### Pulse

```ts
const pulse = keyframes`
  0% { transform: scale(1); }
  50% { transform: scale(1.05); }
  100% { transform: scale(1); }
`

const PulseButton = styled('button')`
  animation: ${pulse.name} 2s ease-in-out infinite;
  padding: 12px 24px;
  background: royalblue;
  color: white;
  border: none;
  border-radius: 4px;
`
```

### Slide In

```ts
const slideInFromLeft = keyframes`
  from { transform: translateX(-100%); opacity: 0; }
  to { transform: translateX(0); opacity: 1; }
`

const slideInFromRight = keyframes`
  from { transform: translateX(100%); opacity: 0; }
  to { transform: translateX(0); opacity: 1; }
`

const SlidePanel = styled('div')<{ $from: 'left' | 'right' }>`
  animation: ${(props) => (props.$from === 'left' ? slideInFromLeft.name : slideInFromRight.name)} 0.4s
    ease-out;
`
```

### Skeleton Loading

```ts
const shimmer = keyframes`
  0% { background-position: -200% 0; }
  100% { background-position: 200% 0; }
`

const Skeleton = styled('div')<{ $width?: string; $height?: string }>`
  background: linear-gradient(90deg, #f0f0f0 25%, #e0e0e0 50%, #f0f0f0 75%);
  background-size: 200% 100%;
  animation: ${shimmer.name} 1.5s ease-in-out infinite;
  border-radius: 4px;
  height: ${(props) => props.$height ?? '20px'};
  width: ${(props) => props.$width ?? '100%'};
`
```

## `createGlobalStyle`

Injects **unscoped** CSS — not wrapped in a generated class selector — for resets, `@font-face`, `:root` custom properties, and other document-level rules. It returns a `ComponentFn` you mount once, typically near the app root.

```tsx
import { createGlobalStyle } from '@pyreon/styler'

const GlobalStyle = createGlobalStyle`
  *, *::before, *::after {
    box-sizing: border-box;
  }

  body {
    margin: 0;
    font-family: system-ui, sans-serif;
  }

  :root {
    --primary: royalblue;
  }
`

export function App() {
  return (
    <>
      <GlobalStyle />
      <main>…</main>
    </>
  )
}
```

`<GlobalStyle />` adds no element to the page. Place it once, near the top of the app.

Without functions in the template, the CSS is added when the file loads. With a function, it is worked out when the component mounts, and the function gets the props and the theme:

```tsx
const ThemedGlobalStyle = createGlobalStyle`
  body {
    background: ${(props) => props.theme?.colors.background};
  }
`
```

As in `styled()`, a theme that changes later does not change this CSS. For light and dark, use the variables from the [Dark Mode Example](#dark-mode-example). `props.theme?.colors` has a type once you [describe your theme](#typescript-theme-augmentation).

A static global style has its place where it is defined. If it and a static component set the same property on an element with the same specificity, the one defined later wins, on a server-rendered page as on a client-only one. A dynamic global style comes after the static components.

"Defined later" means that its module is loaded later. If one of the two is in a module that loads on demand, the result depends on which one loads first, and on the server the first load decides for the whole process. To be sure, load the global style before the components, or give one of the two rules a higher specificity.

## `sheet` (StyleSheet)

The singleton stylesheet manager that handles all CSS injection. You rarely need to interact with it directly, but it is available for advanced use cases.

### How It Works

The `StyleSheet` class maintains:

- A **cache** (`Map<string, string>`) that maps CSS strings to generated class names for deduplication
- A **`<style>` element** (client-side) injected into `document.head` with a `data-pyreon-styler` attribute. On a server-rendered page the sheet takes over the server's element with its rules and writes only new ones. A streamed page has one more element for each part that brought rules (`data-pyreon-stream`), in front of it, which the sheet takes over in the same way. Since 0.62, a page that links stylesheets and has no rules yet marks the place of the element with `<meta name="pyreon-styler">`, in front of those links. The nonce of the request is on that mark, and the sheet gives it to the elements that it adds. The variables of the theme (`init({ cssVariables: true })`) are in an element of their own in front of it, marked with `data-pyreon-vars`
- An **SSR rules buffer** (server-side) that collects rules as strings

The sheet automatically detects whether it is running in a browser or server environment via `typeof document === 'undefined'`.

### `sheet.insert(cssText, insertLayer?)`

Inserts a CSS rule and returns the generated class name. Rules are deduplicated -- inserting the same CSS text in the same layer twice returns the same class name without creating a duplicate rule. The same text in another layer is another rule, with its own class name.

```ts
import { sheet } from '@pyreon/styler'

const className = sheet.insert('color: red; font-size: 14px;')
// => "pyr-abc123"

// Same CSS returns same class (deduplication)
const same = sheet.insert('color: red; font-size: 14px;')
// same === className

// Optional second argument wraps the rule in `@layer <name> { ... }`
const layered = sheet.insert('color: blue;', 'app-base')
```

Use the `insertLayer` argument (or `layer` in `StyledOptions`/`StyleSheetOptions`) if you need cascade control.

The generated class name has the format `pyr-{hash}` where the hash is a base-36 FNV-1a hash of the CSS string and, if it has one, its layer.

### Cache Eviction

The sheet keeps up to 10,000 entries. When there are more, it removes the oldest ones, about 10% of the limit at a time, together with their rules on the page. It keeps the class names that an element on the page still has, all keyframes, and the global styles that are in use.

The browser orders `@layer` names by the first rule of each. If your app has layer names of its own, declare their order once, before the components, in a static global style (createGlobalStyle`@layer kit, app;`). It is never evicted. Otherwise a layer whose rules were all evicted comes last when they are written again.

### `sheet.hold(cssText)`

Like `sheet.insert()`, for CSS whose variants depend on the visitors and not on your code, for example a hue that a visitor picks. The rule ends with its last user, so it does not fill the sheet. A nested `PyreonUI` uses it for the variables of its theme.

```ts
// The text is CSS: check a value that comes from a visitor.
const { className, release } = sheet.hold(`--hue: ${Number(hue)};`)
element.className = className

// when the element is gone, or has another class
release()
```

- **In the browser**, `release` drops the rule when nobody else holds the same CSS and no element of the page has the class any more. If you do not call it, the rule stays.
- **On the server**, the rule belongs to the request that asked for it, and nothing of it stays in the process. In a render outside a request (`renderToString` without `runWithRequestContext`) it stays until `sheet.reset()`. `release` does nothing.

Give the class only to elements of the caller, and do not keep it in a cache. For the style of a component use `styled` or `sheet.insert()`: they keep a rule, so the next use costs nothing.

### `sheet.insertKeyframes(name, body)`

Inserts a `@keyframes` rule under the given `name` and returns `void` — unlike `sheet.insert()`, it does **not** generate the name for you; the caller (the `keyframes` tagged template) computes it first via `hash(body)` and passes it in. Deduplicated by `name`: calling it again with the same name is a no-op regardless of `body`.

```ts
import { hash, sheet } from '@pyreon/styler'

const body = 'from { opacity: 0; } to { opacity: 1; }'
const animName = `pyr-kf-${hash(body)}`
sheet.insertKeyframes(animName, body)
// Injects: @keyframes pyr-kf-<hash> { from { opacity: 0; } to { opacity: 1; } }
```

In practice you rarely call this directly — use the `keyframes` tagged template above, which does exactly this and returns an object with the name.

### `sheet.insertGlobal(css)`

Inserts a global (unscoped) CSS rule. The rule is not wrapped in a class selector.

```ts
sheet.insertGlobal('body { margin: 0; font-family: system-ui; }')
sheet.insertGlobal('*, *::before, *::after { box-sizing: border-box; }')
sheet.insertGlobal(':root { --primary: royalblue; --text: #333; }')
```

Multi-rule input is split string/comment/`url()`-aware (braces inside quoted
strings, comments, or unquoted `url(…)` tokens never split a rule), and
semicolon-terminated at-statements (`@layer a, b;`, `@import …;`,
`@namespace …;`) are inserted as their own rules.

**@layer fallback.** On engines without `@layer` support (happy-dom in
tests, pre-2022 browsers), `insertGlobal` flattens `@layer` blocks — named,
anonymous, nested, and nested inside `@media`/`@supports`/`@container` — to
their inner rules so the content still lands. This changes cascade
semantics; it is not an emulation: flattened rules become unlayered (they
can now win specificity ties they were authored to lose, since unlayered
beats layered in a real `@layer` engine), and `@layer a, b;` ordering
statements are dropped with a dev warning — rules fall back to plain source
order. Apps that must reproduce layer-order inversions in pre-`@layer`
browsers need a specificity/source-order strategy instead.

### `sheet.getStyleTag(nonce?)`

Returns all accumulated rules as a `<style>` tag string for server-side rendering. Returns an empty (still-tagged) `<style>` if no rules have been inserted. Any literal `</style` sequence inside the accumulated CSS is escaped (`<\/style`) so a value that happens to contain it can't prematurely close the tag. If the request has theme variables, they come first, in a `<style data-pyreon-vars>` of their own.

```ts
const html = sheet.getStyleTag()
// => '<style data-pyreon-styler="">.pyr-abc123{color: red; font-size: 14px;}@keyframes pyr-kf-xyz{...}</style>'
```

#### CSP nonce (strict `style-src`)

Under a strict Content-Security-Policy (`style-src 'nonce-…'`, no `'unsafe-inline'`), the SSR-inlined critical `<style>` needs a nonce or the browser blocks it on first paint. Pass the nonce of the request. In the browser, styler goes on using the same `<style>` element:

```ts
const html = sheet.getStyleTag(nonce)
// => '<style data-pyreon-styler="" nonce="…">…</style>'
```

(Client-side CSSOM `insertRule` is CSP-exempt regardless, so this only matters for the SSR-inlined `<style>` and the initial client `<style>` element.)

#### Without a nonce (`style-src 'self'`)

Since 0.63 the styler also works where the policy has no nonce for it. If the browser refuses the `<style>` that the styler creates, the styler writes its rules into a `CSSStyleSheet` in `document.adoptedStyleSheets`, or into the linked file of a [static page](/docs/ssg#under-style-src-self). Such a policy allows both. There is nothing to set. It covers a page that only the browser renders and a component that is not on a prerendered page.

- **Order.** Such a sheet comes after every other sheet of the page. A rule of the styler without a layer (a plain `styled()`) therefore wins over your own CSS file at equal specificity, also where the file comes after the `<style>` of the styler on a page without the policy. The hash in the next point keeps that place. The order of the layers stays the same, and your global styles still win over the theme variables of `init({ cssVariables: true })`. A static page with its CSS in files (`ssg.cssMode: 'asset'`) has no such difference if the styler has rules on it: the new rules go into that linked file. A page without any gets the sheet.
- **Theme variables.** They move the other way, because in such a sheet they are in a layer: a `:root { --px-… }` in your own CSS file wins over them. On a page that only the browser renders, without the policy, the variables win.
- **`@import`** in `createGlobalStyle` does not work in such a sheet. Use a `<link>`.
- **One message.** The browser reports the refused element once in the console, and to `report-to` if the policy has it. Add the hash of an empty text to `style-src`, and it accepts the element: `'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='`. It allows only a `<style>` without content.
- **Your own list.** If your app sets `document.adoptedStyleSheets`, add to the list instead of replacing it.

A `<style>` or a `style="…"` attribute in the HTML of the server is still refused under such a policy. See [Critical CSS](/docs/ssg#under-style-src-self) for static pages.

### `sheet.reset()`

Clears the dedup cache Maps, the SSR rules buffer and the registry of module-level keyframes and static global styles. It does **not** remove any CSS rule already injected into a live `<style>` element on the client, nor the element itself. Use it for test isolation and teardown.

:::warning{title="Not at a request boundary"}
Do not call `sheet.reset()` between server requests. Keyframes and static `createGlobalStyle` CSS are inserted **once**, when their module evaluates; after a reset, every later response ships without them. Per-request isolation is already automatic: `runWithRequestContext` (which `@pyreon/server`'s `createHandler` and zero use for every request) gives each request its own styler scope, so its `getStyleTag()` carries exactly the rules its render used plus those module-level rules. See [Per-Request Isolation](#per-request-isolation).
:::

### `sheet.clearAll()` — full reset (client / HMR)

Clears the same caches as `reset()` **and** deletes the live CSS rules from the mounted `<style>` element's `sheet.cssRules` (the `<style>` tag itself stays in the DOM), and notifies internal subscribers so downstream component caches (e.g. `styled()`'s per-source-location component cache) invalidate too. The order of the layers, `keyframes`, the root variables of the current theme, the variables of `mode()` pairs and the rules of collapsed components stay, because nothing writes them a second time. A static `createGlobalStyle` is removed, and comes back when its module runs again (a hot update of that module, or a page reload). This is what you want on the client for a full teardown — e.g. dev-time hot reload:

```ts
sheet.clearAll()
// The rules are gone from the page. A styled() component adds its CSS again,
// under the same class name, the next time it mounts.
```

:::tip{title="Which one in `afterEach`?"}
For test isolation, `sheet.reset()` (clear caches only) is enough in most vitest suites — a fresh happy-dom/jsdom document per test file means there's no persistent `<style>` element to worry about, and the package's own tests use it for the common case. Reach for `sheet.clearAll()` when the test actually asserts on live CSS rules in the DOM across multiple `it()` blocks sharing one document (real-Chromium browser tests, or any suite that reuses a single mounted `<style>` element) — it's the only one of the two that empties `sheet.cssRules`.
:::

### Other `sheet` methods

- **`sheet.has(className)`** — `true` if `className` is already in the dedup cache (O(1)).
- **`sheet.getStyleRules()`** — the raw array of accumulated SSR rule strings (advanced; most consumers want `getStyleTag()`).
- **`sheet.cacheSize`** — number of distinct CSS rules currently cached (getter).
- **`sheet.clearCache()`** — clears the dedup caches (including the `normalizeCSS` cache) without touching live DOM rules or the SSR request state; a middle ground between `reset()` and `clearAll()`, rarely needed directly.

## SSR (Server-Side Rendering)

On the server, the sheet collects the rules in memory. You write them into the page as a `<style>` tag, and the browser then uses the same tag and the same class names.

`createHandler` from [`@pyreon/server`](/docs/server) and an app built with [zero](/docs/zero) do this for you. The rest of this section is for a server of your own.

### Basic SSR Flow

Render first, then read the styles. The sheet returns only the rules that were used up to that point:

```tsx
import { renderToString } from '@pyreon/runtime-server'
import { sheet, styled } from '@pyreon/styler'

const Button = styled('button')`
  padding: 8px 16px;
  color: white;
  background: royalblue;
`

const body = await renderToString(<Button>Save</Button>)

const html = `<!doctype html>
<html lang="en">
  <head>${sheet.getStyleTag()}</head>
  <body>${body}</body>
</html>`
```

### Per-Request Isolation

A server answers many requests at the same time. Render each of them inside `runWithRequestContext`, so that a page gets only its own styles, plus the keyframes and static global styles of the app:

```tsx
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { sheet } from '@pyreon/styler'
import { App } from './app'

export async function handle(request: Request): Promise<Response> {
  const html = await runWithRequestContext(
    async () => {
      const body = await renderToString(<App />)

      return `<!doctype html>
<html lang="en">
  <head>${sheet.getStyleTag()}</head>
  <body>${body}</body>
</html>`
    },
    { request },
  )

  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })
}
```

Do **not** call `sheet.reset()` between requests. It drops the keyframes and the static global styles from every later response.

## `hash(str)`

FNV-1a hash function that produces compact base-36 strings. Used internally for class name and animation name generation.

```ts
// @check
import { hash } from '@pyreon/styler'

const a: string = hash('color: red;') // => "1pvnhim"
const b: string = hash('display: flex;') // => "1gsnvr5"
```

The hash uses the standard FNV-1a algorithm with offset basis `2166136261` (`HASH_INIT`) and prime `16777619`, then converts to base-36 for compact string representation. `hashUpdate(init, str)` / `hashFinalize(h)` expose the streaming form — `hashFinalize(hashUpdate(hashUpdate(HASH_INIT, 'ab'), 'cd'))` produces the same result as `hash('abcd')`, useful for hashing a value incrementally without concatenating it first.

### Deterministic Output

The hash is deterministic -- the same input always produces the same output. This means:

- The same CSS in the same layer always gets the same class name
- SSR and client hydration produce matching class names
- No runtime randomness or counters

## Theming

A theme is an object with your colours, sizes and fonts. The functions in your CSS read it as `props.theme`.

### Providing a theme: `provide(ThemeContext, ...)`

Put the theme into its own file, and tell TypeScript what is in it:

```ts title="src/theme.ts"
export const theme = {
  colors: { primary: 'royalblue', text: '#333', background: '#fff' },
  spacing: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 },
  radii: { sm: 4, md: 8, lg: 16, full: 9999 },
  fonts: { body: 'system-ui, sans-serif', mono: 'ui-monospace, monospace' },
}

type AppTheme = typeof theme

declare module '@pyreon/styler' {
  interface DefaultTheme extends AppTheme {}
}
```

Then provide it in a component at the top of your app:

```tsx title="src/app.tsx"
import { provide } from '@pyreon/core'
import { styled, ThemeContext } from '@pyreon/styler'
import { theme } from './theme'

const PrimaryButton = styled('button')`
  padding: ${(props) => props.theme?.spacing.sm}px ${(props) => props.theme?.spacing.md}px;
  font-family: ${(props) => props.theme?.fonts.body};
  color: white;
  background: ${(props) => props.theme?.colors.primary};
  border: none;
  border-radius: ${(props) => props.theme?.radii.sm}px;
`

export function App() {
  provide(ThemeContext, () => theme)

  return <PrimaryButton>Save</PrimaryButton>
}
```

`provide` gives the theme to everything that this component renders. It takes a function that returns the theme, not the theme itself. Every component that reads the theme needs this above it: without it the theme is empty, and reading `props.theme?.colors.primary` fails with an error.

If you use the other UI packages, write `<PyreonUI theme={theme}>` from [`@pyreon/ui-core`](/docs/ui-core) around your app instead. It gives the same theme to styler and to those packages.

### Accessing the Theme

Outside of a template, call `useTheme()` in the component:

```tsx
import type { VNodeChild } from '@pyreon/core'
import { useTheme } from '@pyreon/styler'

export function ThemedCard(props: { children?: VNodeChild }) {
  const theme = useTheme()

  return (
    <div
      style={{
        padding: `${theme.spacing.md}px`,
        borderRadius: `${theme.radii.md}px`,
        fontFamily: theme.fonts.body,
        color: theme.colors.text,
      }}
    >
      {props.children}
    </div>
  )
}
```

### `useTheme()` vs `useThemeAccessor()`

- **`useTheme()`** returns the theme as it is at the moment of the call. Use it when the theme does not change while the app runs.
- **`useThemeAccessor()`** returns a function. Call that function in your JSX, in an `effect` or in a `computed`, and that place follows a new theme.

```tsx
import type { VNodeChild } from '@pyreon/core'
import { useThemeAccessor } from '@pyreon/styler'

export function LiveThemedText(props: { children?: VNodeChild }) {
  const getTheme = useThemeAccessor()

  return <span style={{ color: getTheme().colors.text }}>{props.children}</span>
}
```

:::warning{title="CSS in a template keeps the theme it started with"}
A function in a `styled()` template reads the theme once, when the component mounts. When you give the app another theme later, the components on the page keep their CSS. To switch between light and dark, use CSS variables, as in the [Dark Mode Example](#dark-mode-example). Components made with [rocketstyle](/docs/rocketstyle) do follow a new theme.
:::

### TypeScript Theme Augmentation

The `declare module` block above adds your theme to the `DefaultTheme` interface, so `props.theme`, `useTheme()` and `useThemeAccessor()` know what is in it:

```ts
const theme = useTheme()
theme.colors.primary // string
theme.spacing.md // number
theme.colors.invalid // TypeScript error
```

Extend `DefaultTheme` in one place only. The block has to be in a file that has an `import` or an `export`. In a file without them, for example a `.d.ts` file with only this block, it replaces the types of the package, and every import from `@pyreon/styler` becomes an error. Add `export {}` to such a file.

Without this block, name the type where you read the theme: `useTheme<AppTheme>()`.

### Dark Mode Example

Let the components read CSS variables, and let one attribute choose the values. When the attribute changes, everything inside changes with it, and no component has to mount again:

```tsx
import { signal } from '@pyreon/reactivity'
import { styled } from '@pyreon/styler'

const Page = styled('main')`
  --text: #18181b;
  --surface: #ffffff;
  --border: #d4d4d8;
  --link: #1d4ed8;

  min-height: 100vh;
  padding: 24px;
  color: var(--text);
  background: var(--surface);
  color-scheme: light;

  &[data-theme='dark'] {
    --text: #fafafa;
    --surface: #18181b;
    --border: #3f3f46;
    --link: #93c5fd;

    color-scheme: dark;
  }
`

const Card = styled('section')`
  margin-top: 16px;
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: 8px;
`

const Link = styled('a')`
  color: var(--link);
`

export function App() {
  const dark = signal(false)

  return (
    <Page data-theme={dark() ? 'dark' : 'light'}>
      <button onClick={() => dark.set(!dark())}>{dark() ? 'Light mode' : 'Dark mode'}</button>
      <Card>
        Read the <Link href="/docs">documentation</Link>.
      </Card>
    </Page>
  )
}
```

`color-scheme` tells the browser to draw its own parts, such as form fields, to match.

An app from [create-zero](/docs/create-zero) already has a switch between light and dark, and it remembers the choice. Its `src/global.css` has the colours of both themes as variables. Use those in your components, for example `color: var(--c-text);`.

If the light and dark values are in your theme object, use [rocketstyle](/docs/rocketstyle). It picks a value for each mode.

## Nested Selectors and Pseudo-Classes

Inside a template, `&` stands for the element itself. Use it for pseudo-classes, pseudo-elements, attributes and nested selectors:

```ts
const InteractiveButton = styled('button')`
  background: royalblue;
  color: white;
  padding: 8px 16px;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  transition: all 0.2s ease;

  &:hover {
    background: #3154c4;
    transform: translateY(-1px);
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
  }

  &:active {
    transform: translateY(0);
    box-shadow: none;
  }

  &:focus-visible {
    outline: 2px solid royalblue;
    outline-offset: 2px;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
    transform: none;
  }
`
```

## Media Queries

Use standard CSS media queries inside styled components:

```ts
const ResponsiveGrid = styled('div')`
  display: grid;
  gap: 16px;
  grid-template-columns: 1fr;

  @media (min-width: 768px) {
    grid-template-columns: repeat(2, 1fr);
  }

  @media (min-width: 1024px) {
    grid-template-columns: repeat(3, 1fr);
  }

  @media (min-width: 1280px) {
    grid-template-columns: repeat(4, 1fr);
  }
`

const ResponsiveText = styled('p')`
  font-size: 14px;
  line-height: 1.5;

  @media (min-width: 768px) {
    font-size: 16px;
    line-height: 1.6;
  }

  @media (min-width: 1024px) {
    font-size: 18px;
  }
`
```

## Browser Support

The CSS on the page uses **native CSS nesting** for `&:hover`, `&::before` and nested selectors. These browsers support it:

- **Chrome / Edge 112+** (April 2023)
- **Safari 16.5+** (May 2023)
- **Firefox 117+** (August 2023)

Media queries do not depend on nesting. Styler writes them as rules of their own.

Styler creates the CSS while the app runs, so Lightning CSS and PostCSS do not process it during the build. If you support older browsers, put the nested rules into a normal stylesheet, which these tools can convert.

## Real-World Component Examples

### Button with Variants

```tsx
import { styled } from '@pyreon/styler'

const sizes = {
  sm: { padding: '4px 8px', font: '12px' },
  md: { padding: '8px 16px', font: '14px' },
  lg: { padding: '12px 24px', font: '16px' },
}

const variants = {
  neutral: { background: '#e2e2e2', color: '#333', border: 'transparent' },
  primary: { background: 'royalblue', color: 'white', border: 'transparent' },
  danger: { background: '#c82333', color: 'white', border: 'transparent' },
  outline: { background: 'transparent', color: 'royalblue', border: 'royalblue' },
}

interface ButtonStyle {
  $size?: keyof typeof sizes
  $variant?: keyof typeof variants
}

const Button = styled('button')<ButtonStyle>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: ${(props) => sizes[props.$size ?? 'md'].padding};
  font-size: ${(props) => sizes[props.$size ?? 'md'].font};
  font-weight: 500;
  color: ${(props) => variants[props.$variant ?? 'neutral'].color};
  background: ${(props) => variants[props.$variant ?? 'neutral'].background};
  border: 1px solid ${(props) => variants[props.$variant ?? 'neutral'].border};
  border-radius: 4px;
  cursor: pointer;

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`

export const Actions = () => (
  <div>
    <Button $variant="primary" $size="lg">Submit</Button>
    <Button $variant="outline">Cancel</Button>
    <Button $variant="danger" $size="sm">Delete</Button>
  </div>
)
```

The `$` matters here. `size` is also an HTML attribute, so a prop with that name would appear in the HTML.

### Card Component

```tsx
import { styled } from '@pyreon/styler'

const Card = styled('div')`
  background: white;
  border: 1px solid #e0e0e0;
  border-radius: 8px;
  overflow: hidden;
  transition: box-shadow 0.2s ease;

  &:hover {
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
  }
`

const CardHeader = styled('div')`
  padding: 16px 20px;
  border-bottom: 1px solid #e0e0e0;
  font-weight: 600;
  font-size: 16px;
`

const CardBody = styled('div')`
  padding: 20px;
`

const CardFooter = styled('div')`
  padding: 12px 20px;
  border-top: 1px solid #e0e0e0;
  background: #fafafa;
  display: flex;
  justify-content: flex-end;
  gap: 8px;
`

export const InviteCard = () => (
  <Card>
    <CardHeader>Invite someone</CardHeader>
    <CardBody>They get an email with a link.</CardBody>
    <CardFooter>
      <button>Cancel</button>
      <button>Send</button>
    </CardFooter>
  </Card>
)
```

### Input with States

The error comes and goes while the input is on the page, so the CSS reads an attribute. `aria-invalid` is the right one, because a screen reader reads it too:

```tsx
import { createUniqueId } from '@pyreon/core'
import type { InputAttributes } from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'
import { styled } from '@pyreon/styler'

const Label = styled('label')`
  display: block;
  margin-bottom: 4px;
  font-size: 14px;
  font-weight: 500;
`

const Input = styled('input')<InputAttributes>`
  display: block;
  width: 100%;
  padding: 8px 12px;
  font-size: 14px;
  color: #333;
  background: white;
  border: 1px solid #767676;
  border-radius: 4px;

  &:focus-visible {
    outline: 2px solid royalblue;
    outline-offset: 1px;
  }

  &:disabled {
    background: #f5f5f5;
    cursor: not-allowed;
  }

  &[aria-invalid='true'] {
    border-color: #c82333;
  }
`

const ErrorMessage = styled('span')`
  display: block;
  min-height: 1.5em;
  font-size: 12px;
  color: #c82333;
`

export function EmailField() {
  const id = createUniqueId()
  const email = signal('')
  const error = computed(() => (email() === '' || email().includes('@') ? '' : 'An email address has an @ in it.'))

  return (
    <div>
      <Label for={id}>Email</Label>
      <Input
        id={id}
        type="email"
        value={email()}
        aria-invalid={error() !== ''}
        aria-describedby={`${id}-error`}
        onInput={(event) => email.set(event.currentTarget.value)}
      />
      <ErrorMessage id={`${id}-error`}>{error()}</ErrorMessage>
    </div>
  )
}
```

### Badge Component

A badge that can change its look while it is on the page takes the look from an attribute:

```tsx
import { styled } from '@pyreon/styler'

const BadgeBase = styled('span')`
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  font-size: 12px;
  font-weight: 500;
  color: #333;
  background: #f0f0f0;
  border-radius: 9999px;

  &[data-tone='green'] {
    color: #166534;
    background: #dcfce7;
  }

  &[data-tone='red'] {
    color: #991b1b;
    background: #fee2e2;
  }
`

export function Badge(props: { tone?: 'green' | 'red'; text: string }) {
  return <BadgeBase data-tone={props.tone}>{props.text}</BadgeBase>
}
```

`<Badge tone={online() ? 'green' : 'red'} text={online() ? 'Online' : 'Offline'} />` changes together with the signal.

## Performance: Static vs Dynamic Splitting

A template without functions is worked out once, when its file loads. A template with a function is worked out for every component that mounts. This matters most for a component that appears many times on a page, such as a table cell. Keep the functions out of its template, and let an attribute choose the look:

```tsx
const Cell = styled('td')`
  padding: 4px 8px;

  &[data-kind='number'] {
    text-align: right;
  }
`

const price = <Cell data-kind="number">42</Cell>
```

Components with the same CSS in the same layer share one class and one rule. A `css` piece without functions is worked out once, also when the template around it has functions.

## CSS Normalization

Every caller that resolves a template (`styled()`, `createGlobalStyle`, `keyframes`, `useCSS`) passes the raw `resolve(...)` output through `normalizeCSS()` before hashing/inserting it. `resolve()` itself does not normalize — call it directly (e.g. via `CSSResult.toString()`) and you get the raw interpolated text, comments and all. `normalizeCSS` is a single-pass, memoized (`Map<string, string>`) scanner that:

- Strips **block comments** (`/* ... */`)
- Strips **line comments** (`//`), but preserves `://` inside URLs
- Collapses **newlines, tabs, carriage returns** to single spaces
- Collapses **consecutive spaces** to a single space
- Trims **leading and trailing whitespace**
- Drops redundant semicolons (e.g. after `{`, `}`, or another `;`). The one after a value in braces (`--x: {a:b};`) stays

This ensures consistent hashing regardless of how the template is formatted — two templates differing only in whitespace/comments/formatting resolve to the same class name. `clearNormCache()` clears the memoization (used during HMR).

## Advanced: `useCSS`, `buildProps`, `filterProps`

These lower-level exports are what `styled()` itself is built on. Reach for them only when `styled()` doesn't fit — e.g. attaching computed styles to a plain element without a dedicated component, or building your own styled-like wrapper.

### `useCSS(cssResult, props?)`

Turns a `css` template and some props into a class name, for an element that is not a styled component:

```tsx
import type { VNodeChild } from '@pyreon/core'
import { css, useCSS } from '@pyreon/styler'

const highlighted = css`
  background: ${(props) => (props.active ? 'yellow' : 'transparent')};
`

export function Row(props: { selected: boolean; children?: VNodeChild }) {
  return <li class={useCSS(highlighted, { active: props.selected })}>{props.children}</li>
}
```

Written inside `class={…}`, as here, it runs again when `props.selected` or the theme changes. Written at the top of the component, it runs once. The functions in the template also get the theme, as `props.theme`.

### `buildProps` and `filterProps`

`filterProps(props, tag?)` returns a new object with only the props that `styled()` would forward to a DOM element (see [`shouldForwardProp`](#shouldforwardprop)), without `$`-prefixed props and unknown names. Pass the `tag` to keep the attributes that only some elements have, such as `label` on `<option>`. `buildProps(rawProps, generatedClassName, target, customFilter?)`, where `target` is the tag, or `false` for a component, does the same filtering **plus** merges in a generated class name and wires up `ref` — it's the single-pass helper `styled()`'s render functions call internally. Both preserve getter-shaped reactive props (they copy property *descriptors*, not resolved values) so wrapping them around a signal-driven prop doesn't freeze it.

```ts
import { filterProps } from '@pyreon/styler'

function PassthroughDiv(props) {
  return <div {...filterProps(props, 'div')}>{props.children}</div>
  // $variant, $size, etc. are stripped; id/class/onClick/data-*/aria-* pass through
}
```

## Common Mistakes

- **Reaching for `<ThemeContext.Provider value={...}>`.** There is no `.Provider` component. Call `provide(ThemeContext, () => theme)` inside a component, or use `<PyreonUI theme={theme}>` from `@pyreon/ui-core`. See [Theming](#theming) above.
- **Expecting a signal or a new theme to change the CSS of a component on the page.** A `styled()` component works out its CSS once. See [What follows a signal](#what-follows-a-signal) for the ways that do follow, and the [Dark Mode Example](#dark-mode-example) for themes.
- **Calling `sheet.reset()` on the client expecting it to remove already-injected CSS.** It only clears the internal dedup caches — any rule already in the live `<style>` element's `sheet.cssRules` stays there. `reset()` is for test isolation; use `sheet.clearAll()` on the client (e.g. for a full HMR-style wipe).
- **Getting silently-wrong CSS from a theme-token expression and not noticing.** In development, every resolved CSS string is scanned for common footguns before insertion — a `NaN` (JS arithmetic on a CSS-variable token, e.g. `${(props) => props.theme.spacing.sm * 2}` where `spacing.sm` is a `var(--...)` string), the text `undefined` or `null` as a value, a malformed `var(--x)concat` (string concatenation instead of `calc()`/`color-mix()`), or `content-visibility: auto` without `contain-intrinsic-size` (a Cumulative Layout Shift footgun) all print a `[Pyreon] styler: ...` console warning naming the exact declaration. Watch for these when styles silently don't apply. A function that returns `undefined` writes nothing and prints no warning. [Describe your theme](#typescript-theme-augmentation), and TypeScript finds a token name that does not exist.
- **Extending `DefaultTheme` in two places.** Two versions that do not agree give type errors far from the cause, or the types of the wrong theme. Extend it once, next to your theme.

## API Reference

Every runtime export from `@pyreon/styler`'s `index.ts` (type-only exports are listed separately under [Types](#types)):

| Export             | Type     | Description                                                                 |
| ------------------ | -------- | ---------------------------------------------------------------------------- |
| `css`               | Function | Tagged template for lazy CSS representation                                  |
| `resolve`           | Function | Resolves template strings + values (+ props) into a CSS string               |
| `resolveValue`      | Function | Resolves a single `Interpolation` value (used internally by `resolve`)       |
| `normalizeCSS`      | Function | Single-pass CSS normalizer (strip comments, collapse whitespace)             |
| `clearNormCache`    | Function | Clears the `normalizeCSS` memoization cache (HMR use)                        |
| `isDynamic`         | Function | `true` if an `Interpolation` value contains a function anywhere              |
| `hash`              | Function | FNV-1a hash producing base-36 class name suffixes                            |
| `hashUpdate`        | Function | Streaming FNV-1a — feed one string segment into a running hash state         |
| `hashFinalize`      | Function | Finalize a streaming hash state into the base-36 string                      |
| `HASH_INIT`         | Constant | FNV-1a offset basis, the starting state for `hashUpdate`                     |
| `keyframes`         | Function | Define `@keyframes`; the result has the animation `name`                     |
| `createGlobalStyle` | Function | Inject global (unscoped) CSS via a mounted component (always renders `null`) |
| `sheet`             | Object   | Singleton `StyleSheet` instance for CSS injection                            |
| `StyleSheet`        | Class    | The class behind `sheet`                                                     |
| `createSheet`       | Function | A second `StyleSheet` for rules you insert yourself; `styled()` uses `sheet` |
| `styled`            | Function | Create a styled component; `styled.div` is the short form                    |
| `defineTheme`       | Function | Identity helper for declaring theme tokens (typing + multiplatform hook)     |
| `ThemeContext`       | Context  | Reactive Pyreon context (`() => Theme`) for theme distribution               |
| `useTheme`          | Function | Read the current theme **once**, at call time                                |
| `useThemeAccessor`  | Function | Get the raw `() => Theme` accessor, for tracked reads inside reactive scopes |
| `useCSS`            | Function | Turn a `css` template and props into a class name (no component)            |
| `buildProps`        | Function | Build final DOM/component props (class merge + ref + filtering) in one pass |
| `filterProps`       | Function | Filter a props object down to forwardable HTML/data/aria attributes         |

## Types

| Type                | Description                                                                                              |
| ------------------- | ---------------------------------------------------------------------------------------------------------- |
| `CSSResult`          | Lazy CSS result holding template strings and interpolated values (returned by `css`)                        |
| `Interpolation<P>`   | Union of valid interpolation types: `string \| number \| boolean \| null \| undefined \| CSSResult \| Interpolation<P>[] \| ((props: StyledProps<P>) => Interpolation<P>)` — the function form is not a separately-named export, just the last union member |
| `StyledOptions`      | Options for `styled()`: `shouldForwardProp?: (prop: string) => boolean` and `layer?: string`               |
| `StyledFunction`     | Type of the `styled` export itself (the callable + the `styled.<tag>` proxy properties)                     |
| `StyleSheet`         | Type of the `sheet` singleton / a `createSheet()` instance                                                  |
| `StyleSheetOptions`  | Options for `createSheet()`: `maxCacheSize?`, `layer?`, `nonce?`, `registerSSRFlush?`                        |
| `DefaultTheme`       | Augmentable (empty by default) interface for theme typing — augment via `declare module '@pyreon/styler'`  |
