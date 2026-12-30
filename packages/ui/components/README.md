# @pyreon/ui-components

> **Private — internal to the Pyreon monorepo. Not published to npm.**

80 rocketstyle components across 14 categories, built on `@pyreon/elements` + `@pyreon/rocketstyle` + `@pyreon/styler` and themed by `@pyreon/ui-theme`. Every component carries the rocketstyle dimension surface (`state` / `size` / `variant` / `useDarkMode`) with `useBooleans: false` semantics — props accept string values (`state="primary"`, `size="medium"`), not booleans. The component library Pyreon demos itself with — the canonical real-app shape that's used by example apps under `examples/` and exercised end-to-end in the `ui-showcase` Playwright suite.

## Quick start

```tsx
import { PyreonUI } from '@pyreon/ui-core'
import { theme } from '@pyreon/ui-theme'
import {
  Button, Card, Badge, Alert,
  Input, Modal, Tabs, Tab, TabPanel,
} from '@pyreon/ui-components'

<PyreonUI theme={theme} mode="system">
  <Card>
    <Badge state="success" size="small">Active</Badge>
    <Alert state="info">Welcome back.</Alert>

    <Tabs defaultValue="account">
      <Tab value="account">Account</Tab>
      <Tab value="security">Security</Tab>
      <TabPanel value="account">
        <Input label="Email" type="email" />
      </TabPanel>
      <TabPanel value="security">
        <Input label="Current password" type="password" />
      </TabPanel>
    </Tabs>

    <Button state="primary" size="medium">Save</Button>
  </Card>
</PyreonUI>
```

## Components by category

### Layout (8)

`Box`, `Stack`, `Group`, `Center`, `Divider`, `AspectRatio`, `ScrollArea`, plus the simple-grid trio `GridContainer` / `GridRow` / `GridCol`.

### Typography (2)

`Title`, `Paragraph`.

### Buttons (5)

`Button`, `CloseButton`, `IconButton`, `ButtonGroup`, `ActionIcon`.

`Button` ships dimensions:
- **states**: `primary`, `secondary`, `danger`, `success`
- **sizes**: `small`, `medium`, `large`
- **variants**: `solid` (default), `outline`, `subtle`, `ghost`, `link`

### Forms (13)

`FormField` (+ `FieldLabel`, `FieldDescription`, `FieldError`), `Fieldset` (+ `FieldsetLegend`), `Input`, `PasswordInput`, `Textarea`, `Checkbox` (+ `CheckboxIndicator`), `Radio` (+ `RadioGroup`, `RadioIndicator`, `RadioDot`), `Switch` (+ `SwitchThumb`), `Select`, `Slider`, `RangeSlider`.

### Data display (10)

`Badge`, `Chip`, `Card`, `Avatar` (+ `AvatarGroup`), `Image`, `Kbd`, `Table`, `Timeline`, `Code`, `Highlight`.

### Feedback (6)

`Alert`, `Notification`, `Progress`, `RingProgress`, `Loader`, `Skeleton`.

### Indicators (1)

`Indicator`.

### Overlays (7)

`Modal`, `Drawer`, `Dialog`, `Tooltip`, `Popover`, `HoverCard`, `Menu` (+ `MenuItem`).

### Navigation (6)

`Tabs` (+ `Tab`, `TabPanel`), `Breadcrumb` (+ `BreadcrumbItem`), `Pagination`, `NavLink`, `Stepper` (+ `Step`).

### Disclosure (2)

`Accordion` (+ `AccordionItem`, `AccordionTrigger`, `AccordionContent`), `Spoiler`.

### Date & time (6)

`Calendar`, `DatePicker`, `DateRangePicker`, `TimePicker`, `DateTimePicker`, `MonthPicker`.

### Advanced inputs (12)

`Combobox`, `Autocomplete`, `MultiSelect`, `TagsInput`, `FileUpload`, `ColorPicker`, `ColorSwatch`, `InputGroup`, `NumberInput`, `PinInput`, `Rating`, `SegmentedControl` (+ `SegmentedControlItem`).

### Data (1)

`Tree` (+ `TreeItem`).

### Accessibility (1)

`VisuallyHidden`.

## Architecture

Components are built from three base factories re-exported from `src/factory.ts`:

| Factory | Renders | Use for |
|---|---|---|
| `el` | `<Element>` (block layout) | Buttons, Cards, Layouts — anything that needs `direction`, `gap`, `alignX`, `alignY` |
| `txt` | `<Text>` (inline typography) | Headings, paragraphs, links |
| `list` | `<List>` (data-driven children) | Lists with positional metadata |
| `rs` | Bare rocketstyle | Components that don't need Element's layout surface |

Plus `MaybeNull`, `ObjectValue`, `SimpleValue` types for `list` data shapes.

### Layout in `.attrs()`, CSS in `.theme()`

```tsx
const Button = el
  .config({ name: 'Button' })
  // Layout — targets Element's inner layout
  .attrs({ tag: 'button', direction: 'inline', alignX: 'center', alignY: 'center', gap: 8 })
  // Visual styles — targets the styled outer wrapper
  .theme((t) => ({
    fontSize: t.fontSize.base,
    borderRadius: t.borderRadius.base,
    cursor: 'pointer',
    transition: t.transition.base,
    // Pseudo-states are objects inside .theme()
    focus: { boxShadow: `0 0 0 3px ${t.color.system.primary[200]}`, outline: 'none' },
    disabled: { opacity: 0.5, cursor: 'not-allowed', pointerEvents: 'none' },
    active: { transform: 'scale(0.98)' },
  }))
  .states((t) => ({
    primary: { backgroundColor: t.color.system.primary.base, color: t.color.system.light.base,
               hover: { backgroundColor: t.color.system.primary[800] } },
    secondary: { /* … */ },
    danger:    { /* … */ },
    success:   { /* … */ },
  }))
  .sizes((t) => ({
    small:  { fontSize: t.fontSize.small,  paddingTop: t.spacing.xSmall, /* … */ },
    medium: { fontSize: t.fontSize.base,   paddingTop: t.spacing.small,  /* … */ },
    large:  { fontSize: t.fontSize.medium, paddingTop: t.spacing.medium, /* … */ },
  }))
  .variants((t) => ({
    solid:   {},
    outline: { backgroundColor: t.color.system.transparent, borderColor: t.color.system.primary.base, /* … */ },
    subtle:  { /* … */ },
    ghost:   { /* … */ },
    link:    { /* … */ },
  }))
```

## Conventions

- **`useBooleans: false`** — `<Button state="primary" size="medium">`, NOT `<Button primary medium>`. This is the rocketstyle default; consumers shouldn't try to opt back in via `{ useBooleans: true }`.
- **`:hover` is unconditional** — applied to every component that defines hover theme, not just interactive ones. Only `cursor: pointer` is gated on `onClick` / `href`.
- **CSS property names are `@pyreon/unistyle`'s**: the CSS names in camel case, plus its short forms (`paddingX`, `borderWidthTop`).
- **Pseudo-states are objects** — `hover: {…}`, `focus: {…}`, `active: {…}`, `disabled: {…}` inside `.theme()` callbacks. The bases generate `:hover` / `:focus-visible` / `:active` / `:disabled` CSS.
- **Sizes are touch-friendly** — menu items, dropdown options, and interactive list items use `t.spacing.small` (8px) vertical / `t.spacing.medium` (12px) horizontal at minimum.
- **Every component follows `<PyreonUI mode>`** — opaque neutral colours (surfaces, text, a control's boundary) come from the mode-aware tones in `factory.ts` (`tones(t, m)`, `fieldSurface`), and text in a status tone from `tintText(t, m, tone)`,, never straight from `t.color.system.light` / `dark`, which are light-only. The translucent `base[50]`–`base[300]` steps are fine as tints, dividers and hover fills (they composite on either page) but never as text. In both modes a control's boundary is ≥ 3:1 and text ≥ 4.5:1 against the page the mode implies (white, or the theme's `dark.base`), and a component that paints a surface keeps it on the mode's side; `form-controls-contrast.browser.test.tsx` and the `*-mode-contrast.browser.test.tsx` suites (sharing `src/tests/mode-contrast.ts`) measure them in real Chromium. A `mode(light, dark)` value cannot be interpolated into an `extendCss` string: set a theme key and draw it in `.styles()` with `themeColor` (Timeline's marker, Tree's and Combobox's selected row). `<PyreonUI>` does not paint the page: set the app background to match the mode.
- **`Checkbox` / `Radio` / `Switch` draw their own box, dot and thumb.** Compose `CheckboxIndicator` / `RadioIndicator` / `SwitchThumb` only to replace them; the built-in one steps aside when one is present.
- **Form controls use the page font.** Native `<button>` / `<input>` / `<select>` / `<textarea>` do not inherit `font-family` (the browser gives them its control font), so the `el` base emits one rule, `&:where(button, input, select, textarea) { font-family: inherit }`, for every `el` component whose theme sets no `fontFamily` — only those tags, so a `font-serif` / `font-mono` utility on a non-control component (a Box) applies exactly as before. A component that sets `fontFamily` itself still wins; `Kbd` and `Code` (on `txt`) stay monospace. Do not add `fontFamily: 'inherit'` per component.
- **`placeholder: {…}` in `.theme()` styles `::placeholder`** (the `el` base emits it).
- **Semantic HTML via `.config({ component })`** — sets the outer rocketstyle element tag (e.g. `component: 'nav'` for nav containers). `tag` in `.attrs()` sets the Element's inner tag.

## Behaviour primitives

Components that need state machines (combobox filtering, calendar date math, tabs keyboard nav, focus trap, ARIA, etc.) compose on top of `@pyreon/ui-primitives` — the headless `*Base` components. `@pyreon/ui-components` provides the styled UI; `@pyreon/ui-primitives` provides the behaviour. Example: `Combobox` (this package) wraps `ComboboxBase` (primitives package) and adds rocketstyle theming.

## Hooks composition

Where DOM behaviour is needed (event listeners, scroll lock, click-outside, overlay positioning), components use `@pyreon/hooks` (`useEventListener`, `useScrollLock`, `useClickOutside`) and `@pyreon/elements`' `Overlay` + `useOverlay`. Components do NOT call raw `addEventListener` / `removeEventListener`.

## Accessibility

ARIA responsibility is split by where behaviour lives:

- **Interactive components delegate role/state ARIA to their `*Base` primitive.** `Switch`/`Checkbox`/`Radio`/`Tabs`/`Select`/`Combobox`/`Slider`/`Modal`/`Calendar` etc. are styling shells over `@pyreon/ui-primitives` — the primitive emits `role`, `aria-checked`/`aria-selected`/`aria-expanded`, keyboard handlers, and focus management. This package adds only theming.
- **Presentational components that own no primitive carry correct ARIA defaults** via `.attrs()`, all overridable:
  - `Loader` → `role="status"` + `aria-label="Loading"` (a bare spinner has no text — `role="status"` is a polite live region and the label names it).
  - `Pagination` → `aria-label="Pagination"` on its `<nav>` landmark (multiple nav landmarks must be distinguishable — WAI-ARIA APG Pagination pattern).
  - `Tooltip` → `role="tooltip"` (the trigger still owns `aria-describedby` linkage).
  - `CloseButton` → `aria-label="Close"`.
  - `Alert` → a **live region whose politeness follows severity**: `state="error"`/`"warning"` → `role="alert"` + `aria-live="assertive"` (interrupts); `state="info"`/`"success"`/none → `role="status"` + `aria-live="polite"`. `aria-live` is set alongside `role` because an alert banner usually pre-exists in the DOM and its content changes while mounted (explicit `aria-live` is more reliable across screen readers than the role's implicit live region). Pass `role`/`aria-live` to override. `state` is read once at setup — for a runtime severity flip that must move the role, set `role`/`aria-live` explicitly.
  - `Notification` → `role="status"` + `aria-live="polite"` **regardless of severity** — a notification is an ambient, dismissable card, so it never interrupts by default (the interrupting role is reserved for `Alert`). Escalate a genuinely urgent one with `role="alert"` / `aria-live="assertive"`.
  - `Breadcrumb` → a `<nav aria-label="Breadcrumb">` navigation landmark (WAI-ARIA APG Breadcrumb pattern; the `list` base's root is a styled flex container, not `<ol>/<li>`, so the nav tag applies cleanly). Mark the current crumb with `aria-current="page"` on its `<BreadcrumbItem>` — it forwards the literal string through to the DOM (never pass a boolean; `aria-current={true}` renders a value-less `aria-current=""` that AT ignores).
- **Screen-reader-only content**: use `VisuallyHidden` (sr-only CSS — clipped, not `display:none`, so assistive tech still reads it).

> **Known cross-cutting gap (tracked, NOT in this package):** the interactive primitives' DIRECT-JSX `aria-invalid` / `aria-disabled` / `data-*` attributes with an `undefined` branch (e.g. `aria-disabled={x ? 'true' : undefined}`) render the literal string `="undefined"` in real (`@pyreon/vite-plugin`-compiled) apps, because the compiled template `attrSetter` emits an un-guarded `setAttribute(name, undefined)` that the DOM coerces to `"undefined"`. It is masked in the primitives' browser tests, which use the oxc automatic JSX runtime (the `h()`/`applyProps` path, which correctly drops null attributes) rather than the real compiler. Root-cause fix is a `@pyreon/compiler` template-attr-setter follow-up (mirror `applyStaticProp`'s null handling). See `.agents/rules/anti-patterns.md` → "Boolean ARIA-STATE … Compiled-template-path caveat".

## Theme augmentation

`@pyreon/ui-theme` globally augments `ThemeDefault extends Theme` and `StylesDefault extends ITheme` — consumer apps MUST NOT re-augment those interfaces (would trigger TS2320). The `t` parameter inside `.theme()` / `.states()` / `.sizes()` / `.variants()` is typed as the full theme shape from `@pyreon/ui-theme`.

### Text on fills and tints

A component that puts text on a coloured fill reads that colour's `contrast`, and its hover fill from `hover`: `solidFill(t, 'primary')` from `factory.ts` returns all three. A glyph drawn on a fill reads the same `contrast`: the Checkbox check mark and indeterminate dash and a glyph in a checked `CheckboxIndicator` use `primary.contrast`, the Timeline check `success.contrast`. The Switch thumb is the exception: it is a knob that moves between the off and the on track, so it stays `light.base` (white measures 3.06:1 or more on both tracks in the default and brand themes, in both modes). Text in a tone (outline, subtle, ghost and link buttons, Badge, Alert, NavLink, the selected Tab, Chip, FieldError, the selected Tree row and Combobox option) reads `tintText(t, m, tone)`, which is the theme's `text` in light mode and `textDark` in dark mode. Never assume white text or glyphs on a fill, and never use an opacity step (`[700]`, `[800]`) as a text colour. `text-on-fill-contrast.browser.test.tsx` measures every such component in real Chromium, with the default and the brand theme, in both modes: text against 4.5:1, and the Checkbox / Radio / Switch glyphs against 3:1 (WCAG 1.4.11), with a pale-primary probe theme for the glyphs on the fill.

## Gotchas

- **Dimensions are string-valued.** `state="primary"` not `state` (boolean). The TS types reject the boolean form.
- **Components run once.** Don't reach for "re-render" mental models — signal-driven changes patch DOM in place. Reactive props need to be read inside reactive scopes (JSX expression thunks, effects, computeds).
- **Theme augmentation conflict.** Re-declaring `ThemeDefault` in your app's `pyreon.d.ts` causes `TS2320: Interface incorrectly extends`. Don't.
- **`useBooleans: true` is unsupported as a global default.** The components in this package compile against `useBooleans: false`.

## License

MIT (private to the Pyreon monorepo).
