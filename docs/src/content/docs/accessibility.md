---
title: Accessibility
---

Pyreon is built so that **accessible UI is the default, not an afterthought**. Most of the work — label/error wiring, focus management, keyboard navigation, correct ARIA serialization — happens automatically when you use the framework's primitives. Where it can't be automatic, it's a one-line opt-in.

This page is the map: what you get for free, and how to reach for the rest.

## What you get out of the box

| Concern | How it's covered | Where |
| --- | --- | --- |
| Form labels / errors / `aria-describedby` | Auto-wired by `useField` / `<Form>` | `@pyreon/form` |
| Modal focus trap + restore | Automatic for modal overlays | `@pyreon/elements`, `@pyreon/primitives` |
| Keyboard models | Built into the interactive packages | `@pyreon/dnd`, `@pyreon/command`, `@pyreon/hotkeys` |
| Reduced motion | Animations auto-respect `prefers-reduced-motion` | `@pyreon/kinetic` |
| Correct ARIA serialization | Boolean `aria-*` render as `"true"`/`"false"`, not presence-only | `@pyreon/runtime-dom`, `@pyreon/runtime-server` |
| Typed `role` | `AriaRole` autocomplete on every element | `@pyreon/core` |
| Live-region announcements | `announce()` — zero setup | `@pyreon/a11y` |
| SPA route announcements | Built into the root `<RouterView>` (on by default); `<RouteAnnouncer>` for custom wording | `@pyreon/router`, `@pyreon/a11y/router` |
| Multi-platform a11y | `accessibilityLabel` / `accessibilityHidden` / `accessibilityRole` → web + iOS + Android | `@pyreon/primitives` |

## Forms — automatic label, error, and description wiring

`@pyreon/form`'s `useField` / `<Form>` generate the ARIA relationships every accessible form needs — you don't hand-wire `id` / `for` / `aria-describedby` / `aria-invalid`:

```tsx
import { useField } from '@pyreon/form'

function EmailField() {
  const email = useField<string>('email')
  return (
    <div>
      <label {...email.labelProps()}>Email</label>
      {/* register() adds the id and reactive aria-invalid / aria-describedby */}
      <input {...email.register()} />
      {() => email.showError() && <span {...email.errorProps()}>Enter a valid email</span>}
    </div>
  )
}
```

The label is associated with the input, the error is linked via `aria-describedby`, and `aria-invalid` flips reactively — all from `useField('email')`. `useField` is web only.

## Screen-reader announcements

### `announce()` — status & errors, zero setup

`announce(message)` speaks to screen-reader users through an `aria-live` region that's created lazily on first call. No provider, no component to mount, SSR-safe (a no-op on the server):

```ts
import { announce } from '@pyreon/a11y'

announce('Settings saved')                          // polite (default)
announce('Connection lost', { politeness: 'assertive' }) // interrupts
announce('Copied to clipboard', { clearAfterMs: 1000 })
```

Use it for things sighted users perceive visually but assistive-tech users need spoken: a saved toast, a validation error, a "5 results" count.

### `<RouteAnnouncer>` — single-page navigations

Client-side navigations change the URL and DOM but fire no page-load event, so screen readers never announce the new page. The root `<RouterView>` from `@pyreon/router` already announces route changes by default, so there is nothing to add. Use `<RouteAnnouncer>` only when you want custom wording or politeness — and then turn the built-in off, or every navigation is announced twice:

```tsx
import { RouteAnnouncer } from '@pyreon/a11y/router'

<RouterProvider router={router}>
  <RouteAnnouncer />
  <RouterView announceRouteChanges={false} />
</RouterProvider>
```

`<RouteAnnouncer>` announces each route's `meta.title` (or `"Navigated to <path>"`) to a polite live region. Customise with `format`, or use the `useRouteAnnouncer()` hook form. The router dependency lives only in the `@pyreon/a11y/router` subpath, so importing just `announce` / `VisuallyHidden` from the main entry stays router-free.

### `<LiveRegion>` — declarative status

`announce()` is fire-and-forget; `<LiveRegion>` is the declarative complement for status that lives somewhere specific in your layout — a form's validation summary, a "Saving…" → "Saved" indicator, an async result count. Place it once and drive its children with a signal; the browser announces every change automatically — no `announce()` call, no effect:

```tsx
import { LiveRegion } from '@pyreon/a11y'

<LiveRegion>{() => status()}</LiveRegion>                    // polite (default → role="status")
<LiveRegion politeness="assertive">{() => error()}</LiveRegion> // interrupts (→ role="alert")
<LiveRegion visible>{() => saveState()}</LiveRegion>         // also shown on screen
```

Screen-reader-only by default (it reuses `VisuallyHidden`'s clipping), `visible` opts into on-screen text, and `politeness="off"` silences it without unmounting. It renders on the server too, so the region exists at hydration and the very first reactive update is announced. Read it inside the accessor (`{() => status()}`) so the region tracks the signal.

## Visually-hidden content & stable IDs

```tsx
import { VisuallyHidden, createA11yId } from '@pyreon/a11y'

// Off-screen but in the accessibility tree (unlike display:none):
<button><SearchIcon /><VisuallyHidden>Search</VisuallyHidden></button>

// Stable, SSR-safe ids for ARIA relationships (no hydration mismatch):
const hintId = createA11yId('hint')
<input aria-describedby={hintId} />
<span id={hintId}>Must be at least 8 characters</span>
```

## Skip to content (WCAG 2.4.1)

Render `<SkipLink>` as the first focusable element on the page. It's clipped out of view until a keyboard user presses Tab, then appears at the top-left; activating it moves **both scroll and keyboard focus** to your main landmark, so the next Tab continues from the content — past the repeated nav.

```tsx
import { SkipLink } from '@pyreon/a11y'

<body>
  <SkipLink href="#main">Skip to content</SkipLink>
  <nav>…</nav>
  <main id="main">…</main>
</body>
```

It adds a programmatic-focus `tabindex` to the target automatically when it isn't natively focusable, so a plain `<main id="main">` just works. Restyle the focused appearance by passing a `style` object (it merges over the built-in reveal styles); the hide-until-focus behavior stays intact.

## Focus management — modals trap & restore automatically

A modal that doesn't trap focus lets keyboard and screen-reader users tab out to the inert background. Pyreon's modal surfaces handle the full WAI-ARIA dialog focus lifecycle for you:

- **`<Overlay type="modal">`** (`@pyreon/elements`) moves focus **into** the dialog on open, **traps** Tab / Shift+Tab within it while open, and **restores** focus to the opener on close.
- The canonical multi-platform **`<Modal>`** (`@pyreon/primitives`) renders a native `<dialog>` on web, getting the trap + inert background from the platform.

No wiring required — open a modal and focus is managed correctly.

For a modal that interrupts with an urgent, response-requiring message (a confirmation, a destructive-action warning, an error), WAI-ARIA uses `role="alertdialog"`, which screen readers announce more assertively; general dialogs use `role="dialog"`. Neither published modal takes an option for it, so put the role on the dialog element you render. In such a dialog, put the **safe** choice (Cancel) first, so it is the first focusable element and receives focus on open: an accidental Enter then cannot confirm the destructive action.

## Keyboard models — built into the interactive packages

The packages that own an interaction ship its keyboard model, so a keyboard user can operate it the moment you render it:

- **Sortable lists** (`@pyreon/dnd` `useSortable`) — Space or Enter picks an item up, the arrow keys move it, Space or Enter drops it, Escape cancels; Alt plus an arrow moves an item directly. Every step is announced, and each item is described by visually hidden instructions. See [Keyboard reordering & accessibility](/docs/dnd#keyboard-reordering-accessibility).
- **Command palette** (`@pyreon/command`) — ArrowUp / ArrowDown, Home / End and PageUp / PageDown move through the results, Enter runs the active one, Escape goes back a page and then closes, and Backspace on an empty query goes back. The input carries the combobox ARIA, and a live region announces results, loading and errors.
- **Shortcuts** (`@pyreon/hotkeys`) — scoped shortcuts that stay quiet while the user types in a form field unless you opt in with `enableOnInputs`.

The headless components Pyreon's own UI kit uses (calendar, color picker, tabs, combobox, tree, file upload) live in `@pyreon/ui-primitives`, which is private and not published, so they are not available to an app.

## Multi-platform accessibility

The canonical primitives in `@pyreon/primitives` carry a **platform-neutral** a11y vocabulary — write it once, each target emits its native model:

| Prop | Web | iOS (SwiftUI) | Android (Compose) |
| --- | --- | --- | --- |
| `accessibilityLabel="…"` | `aria-label` | `.accessibilityLabel(…)` | `.semantics { contentDescription = … }` |
| `accessibilityHidden` | `aria-hidden="true"` | `.accessibilityHidden(true)` | `.clearAndSetSemantics { }` |
| `accessibilityRole` (`"button"` / `"image"` / `"header"`) | `role="button"` / `"img"` / `"heading"` | `.accessibilityAddTraits(.isButton / .isImage / .isHeader)` | `.semantics { role = Role.Button / Role.Image }` / `heading()` |

```tsx
import { Button } from '@pyreon/primitives'

<Button onPress={addToCart} accessibilityLabel="Add to cart">
  <CartIcon />
</Button>
```

Since 0.64 `aria-label`, `aria-hidden` and `role` (`button`, `heading`, `img`) do the same on every target, so a component can keep the names of the web. Another `aria-*` is for the web only, and a native build names it.

## Reduced motion

`@pyreon/kinetic` animations automatically respect the user's `prefers-reduced-motion` setting — when reduced motion is requested, transitions resolve instantly instead of animating. This covers every mode of the `kinetic(tag)` factory (`.preset()`, `.collapse()`, `.stagger()`, `.group()`). No configuration needed.

## Correct ARIA by construction

- **Boolean ARIA attributes serialize correctly.** `aria-checked={true}` renders as `aria-checked="true"`, not the presence-only `aria-checked=""` that assistive tech ignores — on both the client renderer and SSR.
- **`role` is typed.** The `role` attribute is `AriaRole`, so you get autocomplete for the ~70 valid roles and a type error on a typo, while still accepting any string for forward-compatibility.

## Linting for the rest

Some accessibility checks are project conventions rather than framework behaviour — `@pyreon/lint` ships them as **opt-in** best-practice rules (off by default, no noise):

- `pyreon/require-img-alt` — every `<img>` needs `alt`
- `pyreon/primitive-media-needs-label` — the multi-platform analog: a canonical `<Image>` / `<Icon>` from `@pyreon/primitives` needs an `accessibilityLabel` (or `alt`/`aria-label`), or `accessibilityHidden` if decorative — so a label-less media primitive is caught on web, iOS, and Android alike (auto-gated on the `@pyreon/primitives` dependency)
- `pyreon/img-requires-dimensions` — intrinsic `width`/`height` to avoid layout shift
- `pyreon/no-positive-tabindex`, `pyreon/no-autofocus`, `pyreon/no-redundant-role`, `pyreon/anchor-is-valid`, `pyreon/heading-order`, `pyreon/color-contrast`, …

Enable the whole set with the `best-practices` preset, or per-rule in `.pyreonlintrc.json`:

```json
{
  "rules": {
    "pyreon/require-img-alt": "error",
    "pyreon/no-positive-tabindex": "error"
  }
}
```

Several are auto-fixable (`pyreon-lint --fix`), and each carries a prescriptive message so AI assistants and humans alike get the fix, not just the flag.

## Summary

Reach for the framework packages — `@pyreon/form`, `@pyreon/elements`, `@pyreon/primitives`, `@pyreon/dnd`, `@pyreon/command`, `@pyreon/kinetic` — and accessibility comes with them. Add `announce()` and `<LiveRegion>` for the dynamic bits (route changes are already announced by `<RouterView>`), turn on the opt-in lint rules to guard the conventions, and you have an accessible app by default.
