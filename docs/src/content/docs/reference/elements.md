---
title: "@pyreon/elements — API Reference"
description: "Five foundational layout primitives — Element, Text, List, Overlay, Portal — plus the useOverlay positioning hook and the Iterator data helper"
---

> **Generated** from `elements`'s `src/manifest.ts` — the same source that powers `llms.txt` and MCP `get_api`. Do not edit this page by hand; edit the manifest. For the conceptual guide, see [elements](/docs/elements).

The structural layer every styled / rocketstyle component renders through. `Element` is the responsive flexbox block (direction / alignX / alignY / gap / block + before/after content slots); `Text` is inline typography; `List` is a flowing-children container with the four-overload Iterator data API; `Overlay` is a positioned layer with backdrop driven by `useOverlay` (viewport flip, ESC, click-outside, scroll tracking, hover delay — never reimplement this); `Portal` renders children outside the DOM hierarchy into a per-instance wrapper. Element has a 2026-Q2 simple-path fast path that inlines the Wrapper helper for non-compound, non-needsFix tags (31-45% faster mount) — its rendered VNode then exposes the HTML tag as `props.as` and layout under `props.$element.{...}` instead of flat props.

## Multiplatform

**Tier:** Shared — the same source runs on web, iOS and Android

Element→Stack, Text, and List (a keyed Stack of its rows: data + component + by / valueName) lower via elements-native; the rich web-only surfaces (Overlay/Portal, List itemProps/wrapProps/wrapComponent) warn per-construct

See [Multiplatform](/docs/multiplatform) for the capability matrix and [Multiplatform libraries](/docs/multiplatform-libraries) for every package's tier.

## Features

- Element — responsive flexbox block: direction / alignX / alignY / gap / block, beforeContent / afterContent slots, equalBeforeAfter (ResizeObserver-tracked)
- Text — inline typography primitive
- List — flowing-children container; data via the four-overload Iterator API
- Overlay + useOverlay — positioned layer (dropdown/modal/tooltip) with viewport flip, ESC, click-outside, scroll tracking, hover delay, and focus management (restore-to-opener on close; for type:"modal" a focus-in on open + Tab/Shift+Tab focus trap — the WAI-ARIA dialog pattern, out of the box)
- Portal — renders children into a per-instance wrapper inside a DOMLocation (default document.body)
- Iterator — Simple / Object / Children / Loose overloads keep primitive-vs-object iteration modes type-safe
- Util — adds className / style to its child without adding a DOM node
- Simple-path fast path: non-compound Elements skip a component invocation + splitProps + mountChild

## Exports

| Symbol | Kind | Summary |
| --- | --- | --- |
| [`Element`](#element-component) | component | The responsive flexbox block primitive every layout-bearing component renders through. |
| [`Text`](#text-component) | component | Inline typography primitive — the text counterpart to `Element`. |
| [`List`](#list-component) | component | The Iterator data API with an OPTIONAL container. |
| [`Overlay`](#overlay-component) | component | A positioned layer (dropdown / modal / tooltip / popover) with an optional backdrop, driven internally by `useOverlay`. |
| [`useOverlay`](#useoverlay-hook) | hook | The positioning + interaction engine `Overlay` is built on, exposed for headless consumers. |
| [`OverlayProvider`](#overlayprovider-component) | component | Context provider that lets nested overlays coordinate (a child overlay blocks its parent from closing while it is open). |
| [`Portal`](#portal-component) | component | Renders children OUTSIDE the parent DOM hierarchy — into a PER-INSTANCE wrapper element (default `<div>`, configurable… |
| [`Iterator`](#iterator-component) | component | The data-iteration helper backing `List`, exported as `Iterator` from the package root. |
| [`Util`](#util-component) | component | Adds a `className` and an inline `style` to its child, with NO DOM node of its own. |

## API

### `Element` `component`

```ts
Element(props: ElementProps): VNodeChild
```

The responsive flexbox block primitive every layout-bearing component renders through. Layout props live here (NOT in a styler `.theme()`): `direction` (`inline` | `rows` | `reverseInline` | `reverseRows` — note `row` is INVALID), `alignX`, `alignY`, `gap`, `block`, plus `beforeContent` / `afterContent` slot wrappers and `equalBeforeAfter` (equalizes the slot widths on mount AND keeps them equal via ResizeObserver). On a SIMPLE element (no slots) the wrapper reads the `content*` trio — `contentDirection` (default `rows`) / `contentAlignX` / `contentAlignY` — while the bare trio governs the slot axis of compound elements; `gap` renders CSS gap on the simple path and the button/fieldset/legend flex-fix layer (slot spacing on compound elements stays margin-based). Alignment values are AXIS-FIXED (X always horizontal): `left|center|right|spaceBetween|spaceAround|block` / `top|center|bottom|block`. The 2026-Q2 simple-path fast path inlines the Wrapper for non-compound, non-needsFix tags: the rendered VNode then exposes the HTML tag as `props.as` and layout under `props.$element.{direction,alignX,alignY,block,equalCols,extraStyles}` rather than flat props (styled-components consumers see no change since `as` is the canonical tag selector).

**Example**

```tsx
import { Element } from "@pyreon/elements"

// SIMPLE element (no before/after slots) — the content* trio lays it out.
// A numeric gap is converted to rem against the theme rootSize.
<Element tag="section" block contentDirection="rows" contentAlignX="center" gap={16}>
  <Header />
  <Body />
</Element>

// COMPOUND element — the bare trio lays out the slots
<Element direction="inline" alignY="center" gap={8} beforeContent={<Icon />}>
  Label
</Element>
```

**Common mistakes**

- Using `direction="row"` — invalid; the values are `inline` / `rows` / `reverseInline` / `reverseRows`
- Putting layout props in a styler `.theme()` callback — `direction` / `alignX` / `alignY` / `gap` / `block` are Element ATTRS, not CSS; theme is for colors / spacing / borders. Re-declaring `display`/`flex-direction`/`align-items` in a theme fights the wrapper CSS Element already emits (and never reaches the button/fieldset/legend flex-fix inner layer at all)
- Setting `direction`/`alignX`/`alignY` on a SIMPLE element (no before/after slots) and wondering why nothing moves — the simple path reads the `content*` trio (`contentDirection` / `contentAlignX` / `contentAlignY`); the bare trio governs the SLOT axis on compound elements
- Treating `alignX`/`alignY` as main/cross axis — they are AXIS-FIXED (X is always horizontal, Y vertical) regardless of direction; `contentAlignX: "spaceBetween"` on an `inline` row is justify-content, on `rows` it is align-items
- Expecting an app-root Element to fill the viewport — Element renders `inline-flex` by default and shrink-wraps; pass `block` for a full-width flex root
- Reading flat `props.direction` on a simple-path Element in a test or styled consumer — the fast path moves layout to `props.$element.*` and the tag to `props.as`; read both shapes via a helper
- Passing children to a void `tag` (`hr` / `img` / `br` / `input`) — Element correctly drops them; do not rely on a children slot for void tags
- Relying on `equalBeforeAfter` measuring async slot content where `ResizeObserver` is undefined (older runtimes / SSR) — it falls back to the one-shot mount measurement there
- Reaching for a theme-level flex `gap` because the `gap` prop "does nothing" — historical: before 0.51 `gap` was wired only into the before/after slot margins; it now renders CSS gap on simple elements and the button flex-fix layer too
- Passing a design-token NAME as `gap` (`gap="md"`) — `gap` is a length: a number (converted to rem) or a CSS length string (`"1rem"`); a bare token name is emitted verbatim as invalid CSS
- Styling one instance through `css` (`css="grid-template-columns: …"`) — a raw string no longer type-checks, and CSS through a prop is the wrong tool for a look: add a named `.multiple()` modifier to the rocketstyle component and apply it by name (`multiple="threeUp"`). Keep `css` (a tagged `css` template or a `(css) => …` callback) for a selector or an at-rule

**See also:** `Text` · `List` · `Portal`

---

### `Text` `component`

```ts
Text(props: TextProps): VNodeChild
```

Inline typography primitive — the text counterpart to `Element`. Carries typography props and renders an inline element; use it for runs of text that need the design-system typography contract rather than a raw `<span>`. Like `Element`, visual styling belongs in the styler/rocketstyle layer; `Text` owns the inline-flow structure.

**Example**

```tsx
import { Text } from "@pyreon/elements"

<Text tag="span">Inline label</Text>
```

**Common mistakes**

- Expecting a signal-driven `tag={sig()}` / `paragraph={sig()}` to swap the rendered element — `tag` and `paragraph` are STATIC (mount-time) by design; the styled layer applies `as` once per mount and a reactive tag swap is architecturally unsupported. To change the tag, REMOUNT (e.g. wrap in `<Show>`).
- Passing BOTH `children` and `label` expecting them to concatenate — Text resolves `children ?? label`, so `children` WINS and `label` is ignored. `label` is the inline-syntax alternative to `children`, not an extra slot.
- Driving structure through a signal but styling through a static value — it is the inverse: `css` IS reactive (a signal-driven `css` re-resolves with a class swap, no remount), while `tag` is NOT. Put dynamic STYLING in a signal-driven modifier list on the rocketstyle component (`multiple={["base", on() && "active"]}`); put dynamic STRUCTURE behind a remount.

**See also:** `Element`

---

### `List` `component`

```ts
List(props: ListProps): VNodeChild
```

The Iterator data API with an OPTIONAL container. By default it renders only the items, as a fragment — no wrapping element, so `tag` and every other Element prop are ignored. Pass `rootElement` to render the items inside an `Element` that receives the remaining props (`tag="ul"`, layout, `ref`); `rootElement` itself is read once, at mount. Render children directly OR drive it with `data` + a `component` renderer; for object data each entry's FIELDS are spread as the component's props (so `component={(p) => …}` reads `p.name`, not `p.item.name`). `component` is a component or a tag name: `component="li"` makes one `<li>` per item, with a primitive as its content and the fields of an object as its attributes. A tag name is written in the code, a text in the data stays data: an entry can bring a component of its own in its field `component`, and a text there is a field like the others. `innerHTML`, `dangerouslySetInnerHTML` and `srcdoc` of an element come from `itemProps`, not from an entry. Since 0.64 a child is an item wherever it stands, alone, in an array or in a fragment: an element or text as it is, a component that is not made yet (`{Row}`) made with what `itemProps` gives, and a function without parameters, which the compiler makes of `{open() ? … : …}`, as its value of now. Inherits Iterator’s four typed overloads (Simple / Object / Children / Loose) and additionally blocks Element-only `label` / `content` props at the type level.

**Example**

```tsx
import { List } from "@pyreon/elements"

const items = [{ id: 1, name: "Ada" }, { id: 2, name: "Linus" }]

// rootElement → a real <ul> container; without it only the <li>s render
<List rootElement tag="ul" data={items} component={(p) => <li>{p.name}</li>} />
```

**Common mistakes**

- Mixing primitive and object entries in `data` (`[1, {id:1}, null]`) — primitive arrays and object arrays are mutually exclusive iteration modes; the typed overloads reject the mix for direct callers
- Passing `valueName` with an object-array `data` — `valueName` is a Simple-mode (primitive) prop only
- Passing `children` AND `data`/`component` — Children mode and Object mode are distinct overloads; pick one
- Passing `itemProps` with children that are written out (`<List itemProps={…}><li>…</li></List>`) — such a child is made before the list sees it and gets none of them; development builds warn. Pass the items as `data` with a `component`, or write the props on the child
- A function that shows one item as the child, `<List data={items}>{(item) => …}</List>` — List does not call it per item, and development builds warn. Pass it as `component={(item) => …}`: it gets the fields of an item as its props. The position comes through `itemProps={(item, { index, last }) => ({ last })}`
- Setting `tag="ul"` (or layout props) without `rootElement` — List then renders a fragment and drops them silently; add `rootElement` to get the container

**See also:** `Iterator` · `Element`

---

### `Overlay` `component`

```ts
Overlay(props: OverlayProps): VNodeChild
```

A positioned layer (dropdown / modal / tooltip / popover) with an optional backdrop, driven internally by `useOverlay`. It handles viewport flipping, ESC-to-close, click-outside, scroll tracking, and hover delay — do NOT reimplement any of that in a primitive; compose `Overlay` (or `useOverlay`) instead. Takes a `trigger` render prop and a content render prop as `children`; the content renders through `Portal` (into `DOMLocation`, default `document.body`) so the layer escapes overflow/stacking contexts. The trigger receives `ref` (attach to the anchor), `active`, and the ARIA wiring `aria-expanded` / `aria-haspopup` / `aria-describedby` (tooltips); the content receives `ref` (attach to the floating node), `active`, `align` / `alignX` / `alignY`, plus `role` (`dialog` / `tooltip`), `id` and `aria-modal`. Forward the ARIA props onto the DOM element. `showContent` / `hideContent` are passed to both only for manual / `clickOutsideContent` configurations. `triggerRefName` / `contentRefName` rename the `ref` key (default `"ref"`). `active` and the aligns arrive as LIVE reactive props, so a viewport-edge flip re-styles the content in place without remounting it. Both render-prop parameters are contextually typed, so inline callbacks typecheck under strict TypeScript without annotations.

**Example**

```tsx
import { Overlay } from "@pyreon/elements"

<Overlay
  type="dropdown"
  openOn="click"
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

**Common mistakes**

- Hand-rolling positioning / flip / click-outside / ESC logic in a tooltip or dropdown primitive — `useOverlay` already owns all of it; reimplementing drifts from the shared behavior
- Forgetting to attach the `ref` the trigger / content render props receive — without it the hook cannot measure, position, wire click-outside, or restore focus (the layer renders at the document origin)
- Reading the rendered overlay as `document.body.firstChild` — it renders through `Portal` into a per-instance wrapper; traverse the wrapper, not body’s direct child
- Calling `t.showContent()` from the trigger with the default `openOn="click"` — the handlers are only passed in manual / `clickOutsideContent` configurations; the default click/hover wiring is automatic
- Dropping the ARIA props the render props carry — a trigger that renders only `ref` loses `aria-expanded` / `aria-haspopup`, so assistive tech never hears the popup open. A trigger or content that is a plain element (`trigger={<button>Open</button>}`) gets the `ref` and the ARIA attributes by itself

**See also:** `useOverlay` · `OverlayProvider` · `Portal`

---

### `useOverlay` `hook`

```ts
useOverlay(props?: Partial<UseOverlayProps>): { triggerRef, contentRef, active, align, alignX, alignY, showContent, hideContent, blocked, setBlocked, setUnblocked, setContentPosition, setupListeners, Provider }
```

The positioning + interaction engine `Overlay` is built on, exposed for headless consumers. Returns `triggerRef` / `contentRef` (attach to the anchor + floating node), the `active` open-state signal, the resolved `align` accessor + `alignX` / `alignY` signals, `showContent` / `hideContent` (programmatic control), and `setContentPosition` (reposition when the content SIZE changes while open — async option lists). Options: `isOpen` (INITIAL open state only — seeds `active`, later changes are ignored; `throttleMs` is read once too, every other option follows a changed value), `openOn` (`click` | `hover` | `manual`) / `closeOn` (`click` | `clickOnTrigger` | `clickOutsideContent` | `hover` | `manual`), `type` (`dropdown` | `tooltip` | `popover` | `modal` | `custom`), `position` (`fixed` | …), `align` + `alignX` / `alignY` + `offsetX` / `offsetY`, `closeOnEsc`, `hoverDelayMs`, `throttleMs`, `parentContainer`, `disabled`, `onOpen` / `onClose`. Focus management is built in: focus returns to the opener on close (all types), and `type: "modal"` additionally moves focus into the content on open and traps Tab / Shift+Tab within it (the WAI-ARIA dialog pattern — no extra wiring). Listeners auto-attach on mount (idempotent) — a hover overlay keeps open while the pointer is over its content (the content listeners re-bind as it mounts). SSR-safe: the internal positioning + focus helpers early-return under no-`window`.

**Example**

```tsx
import { useOverlay } from "@pyreon/elements"

const o = useOverlay({ openOn: "hover", type: "tooltip", hoverDelayMs: 150 })
// attach o.triggerRef to the anchor and o.contentRef to the floating layer;
// read o.active() for open state; call o.showContent() / o.hideContent()
```

**Common mistakes**

- Reading `o.isOpen` / spreading `o.triggerProps` / `o.overlayProps` — those do not exist; the hook returns `active` (a signal), `triggerRef` / `contentRef` (ref callbacks), and `showContent` / `hideContent`
- Passing `align` as a function accessor — it is a value option, not a signal accessor; let the compiler wrap reactive values
- Expecting positioning to run during SSR — the helpers are guarded and no-op without `window`; positioning happens post-mount on the client
- Reaching for `addEventListener` for outside-click / scroll instead of letting `useOverlay` own the listener lifecycle — it self-cleans on unmount

**See also:** `Overlay` · `OverlayProvider`

---

### `OverlayProvider` `component`

```ts
OverlayProvider(props?: Partial<OverlayContext> & { children?: VNodeChild }): VNodeChild
```

Context provider that lets nested overlays coordinate (a child overlay blocks its parent from closing while it is open). The coordination props (`blocked` / `setBlocked` / `setUnblocked`) are OPTIONAL — a root `<OverlayProvider>` establishes the context with no-op defaults, while `Overlay` supplies real ones internally via `useOverlay`. `useOverlay` reads it through `useOverlayContext`. Marked `nativeCompat` so it works correctly inside `@pyreon/{react,preact,vue,solid}-compat` apps (its `provide()` runs in Pyreon’s setup frame, not the compat wrapper accessor).

**Example**

```tsx
import { OverlayProvider } from "@pyreon/elements"

<OverlayProvider>
  <App />
</OverlayProvider>
```

**See also:** `useOverlay` · `Overlay`

---

### `Portal` `component`

```ts
Portal(props: PortalProps): VNodeChild
```

Renders children OUTSIDE the parent DOM hierarchy — into a PER-INSTANCE wrapper element (default `<div>`, configurable via `tag`) created inside a `DOMLocation` (default `document.body`). `tag` and `DOMLocation` are read once, at mount. Multiple Portals sharing a location each get their OWN wrapper so children never intermingle, which gives cleanup isolation when several modals / tooltips share a portal root.

**Example**

```tsx
import { Portal } from "@pyreon/elements"

<Portal>
  <Modal />
</Portal>
```

**Common mistakes**

- Asserting `document.body.firstChild === modalRoot` in a test — the Portal nests one level deeper; query the per-instance wrapper (`document.body.querySelector("[data-…]").parentElement`) instead
- Assuming all Portals share one container — each instance gets its own wrapper inside the DOMLocation; they do not merge

**See also:** `Overlay` · `Element`

---

### `Iterator` `component`

```ts
Iterator<T>(props: IteratorProps<T>): VNodeChild
```

The data-iteration helper backing `List`, exported as `Iterator` from the package root. It renders items only — no container element. For object data each entry's fields are spread as the item component's props (a component in an entry's own `component` field overrides the renderer for that item; a text there is a field like the others); for primitive data the value is passed as `children`, or under the `valueName` key. Without `data` the children are the items, by the rule that `List` has. A tag name as `component` makes one element per item, with the fields as text and attributes; its `innerHTML`, `dangerouslySetInnerHTML` and `srcdoc` come from `itemProps`. FOUR typed overloads keep iteration modes honest: `SimpleProps<T>` (primitive arrays — `valueName` allowed), `ObjectProps<T>` (object arrays — `valueName` and `children` FORBIDDEN), `ChildrenProps` (no data/component, only children), and a `LooseProps` fallback that exists so rocketstyle/attrs forwarding patterns (`<Iterator {...wrapperProps} />`) bind without a per-call-site overload error. The discriminator picks the overload via `unknown extends T ? Loose : T extends SimpleValue ? Simple : T extends ObjectValue ? Object : Children`.

**Example**

```tsx
import { Iterator } from "@pyreon/elements"

const users = [{ id: 1, name: "Ada" }, { id: 2, name: "Linus" }]

// Object data — each entry's FIELDS are spread as the component's props
<Iterator data={users} component={(u) => <span>{u.name}</span>} />

// Primitive data — the value arrives as `children` (or under `valueName`)
<Iterator data={["a", "b"]} valueName="label" component={(p) => <b>{p.label}</b>} />
```

**Common mistakes**

- Mixed-shape `data` (`[1, {id:1}, null]`) — primitive and object iteration are mutually exclusive; the narrow overloads reject it (the Loose fallback only catches forwarding-pattern shapes)
- `valueName` with object-array `data` — Simple-mode only; ObjectProps forbids it
- `children` together with `data`/`component` — Children and Object are distinct overloads; the runtime picks the mode by which props are populated, but the types steer you to one
- Importing from a deep path (`@pyreon/elements/helpers/Iterator`) — the package exports only its root; use `import { Iterator } from "@pyreon/elements"`
- Writing the item component as `(item) => <Row user={item} />` expecting the original object — it receives the entry's fields spread as props (plus `key`), so read `props.name` directly

**See also:** `List`

---

### `Util` `component`

```ts
Util(props: { children: VNodeChild; className?: ClassValue | (() => ClassValue); style?: object }): VNodeChild
```

Adds a `className` and an inline `style` to its child, with NO DOM node of its own. The child is an element or a component, also one that a condition shows; in a list or a fragment each child gets them. What the child sets itself stays: the classes are joined, and where both set the same CSS property, the value of the child wins. A component gets `className` and `style` as props and has to put them on its element. Reactive: `className={cls()}` and `style={css()}` follow. An element keeps its state when they change; a component is made again with the new values, and so is what stands beside it. It is NOT an Element-family layout node — it has no `tag` / `direction` / `alignX` / `alignY` / `gap`.

**Example**

```tsx
import { Util } from "@pyreon/elements"

// <p class="note highlight" style="opacity: 0.5">, no element around it
<Util className="highlight" style={{ opacity: 0.5 }}>
  <p class="note">Saved</p>
</Util>
```

**Common mistakes**

- Expecting Util to render its own wrapper element (a `<div>`) — it adds NO DOM node; the child gets the class and the style. There is no `tag`.
- Putting `<Show>` or `<For>` directly into Util — it is a component that takes no class. Write a condition, `{open() ? <A /> : <B />}`, or put Util inside
- Passing layout props (`direction` / `alignX` / `gap`) — Util only accepts `children` / `className` / `style`; layout props are ignored. Use `Element` for layout.

**See also:** `Element`

---

## Package-level notes

> **No styles through props; css is the escape hatch:** A one-off look is a named `.multiple()` modifier on the rocketstyle component (`Grid.multiple({ threeUp: { gridTemplateColumns: { md: "repeat(3, 1fr)" } } })` → `<Grid multiple="threeUp" />`), typed and resolved through the theme. `css` (Element `css` / `contentCss` / `beforeContentCss` / `afterContentCss`, Text `css`) is only for a selector or an at-rule: a `css` tagged-template result or a `(css) => css`…`` callback, per breakpoint or as an array; a raw string does not type-check (and renders with a one-time dev warning when a cast or `h()` lets one through). It renders into `@layer instance`, declared after `@layer elements` (base layout) and `@layer rocketstyle` (`.theme()`): `@layer elements, rocketstyle, instance;`, so it beats the component theme, pseudo-classes included; unlayered CSS beats every layer. Lint: `pyreon/prefer-style-modifier` (warn) flags `css` on a component, `pyreon/no-raw-css-string` (error) flags raw CSS text.

> **Layout in attrs, not theme:** Element/Text/List layout props (`direction`, `alignX`, `alignY`, `gap`, `block`, `tag`) are primitive ATTRS — they target the inner flex wrapper. Colors / spacing / borders / shadows belong in the styler or rocketstyle `.theme()` layer. `direction` accepts `inline` / `rows` / `reverseInline` / `reverseRows` — `row` is invalid.

> **Simple-path fast path changed the VNode shape:** A non-compound, non-needsFix Element renders a VNode exposing the HTML tag as `props.as` and layout under `props.$element.{direction,alignX,alignY,block,equalCols,extraStyles}` — NOT flat `props.{tag,direction,…}`. Production styled-components consumers are unaffected (`as` is canonical); test/introspection code must read both shapes.

> **Overlay positioning is centralised:** Viewport flip, ESC, click-outside, scroll tracking, hover delay all live in `useOverlay`. Never reimplement them in a tooltip / dropdown / popover primitive — compose `Overlay` or `useOverlay`. The positioning helpers are SSR-guarded (no-op without `window`).

> **Portal nests a per-instance wrapper:** `Portal` renders into its OWN wrapper element inside the DOMLocation (default `document.body`), not directly as a body child. DOM assertions must traverse one extra level; multiple Portals do not share a container.
