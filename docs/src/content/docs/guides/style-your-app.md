---
title: "Style your app"
description: "Colours, buttons, form fields, a dialog and dark mode with plain HTML and CSS, starting from the app that create-zero makes. Plus CSS Modules and Tailwind."
---

A style in Pyreon is a class from a CSS file. A signal decides which class is on:

```tsx title="src/components/like-button.tsx"
import { signal } from '@pyreon/reactivity'
import './like-button.css'

export default function LikeButton() {
  const liked = signal(false)

  return (
    <button type="button" class={['like', liked() && 'like-on']} onClick={() => liked.set(!liked())}>
      {liked() ? 'Liked' : 'Like'}
    </button>
  )
}
```

```css title="src/components/like-button.css"
.like {
  padding: 0.6rem 1.25rem;
  font: inherit;
  font-weight: 600;
  color: #0c857b;
  background: transparent;
  border: 1px solid #0c857b;
  border-radius: 6px;
  cursor: pointer;
}

.like-on {
  color: white;
  background: #0c857b;
}
```

<Example file="./examples/styling/like-button" title="A button that changes its style on a click" />

Everything you know about CSS works here. The rest of this page builds the parts most apps need: your own colour, a button and a form field you can use everywhere, a dialog, and dark mode.

It starts from a new app made with [create-zero](/docs/create-zero), which already has colours, spacing, buttons, cards and a light and a dark theme in `src/global.css`. Pyreon has no ready-made kit of buttons and inputs on npm. The components below are short, and they are yours to change.

## 1. Choose your colour

The top of `src/global.css` lists every colour once, as a CSS variable. The first block is the dark theme, and `[data-theme='light']` is the light one. The buttons, links and cards use these variables, so five lines per theme give the whole app another colour:

```css title="src/global.css"
:root {
  --c-accent: #0c857b;
  --c-accent-hover: #0f766e;
  --c-accent-text: #2dd4bf;
  --c-accent-glow: color-mix(in srgb, var(--c-accent) 15%, transparent);
  --c-accent-subtle: color-mix(in srgb, var(--c-accent) 8%, transparent);
}

[data-theme='light'] {
  --c-accent: #0c857b;
  --c-accent-hover: #0f766e;
  --c-accent-text: #115e59;
  --c-accent-glow: color-mix(in srgb, var(--c-accent) 15%, transparent);
  --c-accent-subtle: color-mix(in srgb, var(--c-accent) 8%, transparent);
}
```

Change the values where they stand in the file. `--c-accent-text` is the colour of links: lighter than the buttons on a dark page, darker on a light one, so that small text is easy to read. The last two lines take the glow around a button and the background of a badge from the first one.

White button text on the accent colour, and link text on the page, should have a contrast of at least 4.5. The colour picker in your browser's developer tools shows the number.

## 2. A button

`global.css` has the classes `btn`, `btn-primary` and `btn-secondary`. Add the two states it leaves out, for people who use the keyboard and for buttons that cannot be pressed right now:

```css title="src/global.css"
.btn:focus-visible {
  outline: 2px solid var(--c-accent);
  outline-offset: 2px;
}

.btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
```

Then wrap the classes in a component:

```tsx title="src/components/button.tsx"
import { splitProps } from '@pyreon/core'
import type { ButtonAttributes } from '@pyreon/core'

interface ButtonProps extends Omit<ButtonAttributes, 'class'> {
  kind?: 'primary' | 'secondary'
}

export function Button(props: ButtonProps) {
  const [own, rest] = splitProps(props, ['kind', 'children'])

  return (
    <button type="button" class={`btn btn-${own.kind ?? 'primary'}`} {...rest}>
      {own.children}
    </button>
  )
}
```

`splitProps` takes out the two props the component uses itself. `{...rest}` hands everything else to the `<button>`: `onClick`, `disabled`, `aria-label`. Keep it last, so that a `disabled` that changes later reaches the page.

`type="button"` keeps the button from sending a form. Write `<Button type="submit">` for the one that should.

## 3. A form field

A field needs a label that belongs to its input, and a place for an error message:

```tsx title="src/components/field.tsx"
import { createUniqueId } from '@pyreon/core'

interface FieldProps {
  label: string
  value: string
  onInput: (value: string) => void
  type?: 'text' | 'email' | 'password'
  error?: string | undefined
}

export function Field(props: FieldProps) {
  const id = createUniqueId()

  return (
    <div class="field">
      <label for={id}>{props.label}</label>
      <input
        id={id}
        type={props.type ?? 'text'}
        value={props.value}
        aria-invalid={props.error ? 'true' : undefined}
        aria-describedby={`${id}-error`}
        onInput={(event) => props.onInput(event.currentTarget.value)}
      />
      <p id={`${id}-error`} class="field-error">
        {props.error}
      </p>
    </div>
  )
}
```

`createUniqueId` gives the input an id that is the same on the server and in the browser. The two `aria` attributes connect the message with the input, so a screen reader reads it out, and the CSS below uses one of them for the red border:

```css title="src/global.css"
.field {
  display: grid;
  gap: var(--space-xs);
}

.field label {
  font-weight: 600;
}

.field input {
  padding: 0.6rem 0.75rem;
  font: inherit;
  color: inherit;
  background: var(--c-bg);
  border: 1px solid var(--c-text-muted);
  border-radius: var(--radius-sm);
}

.field input:focus-visible {
  outline: 2px solid var(--c-accent);
  outline-offset: 1px;
}

.field input[aria-invalid='true'] {
  border-color: var(--c-danger);
}

.field-error {
  min-height: 1.6em;
  font-size: 0.85rem;
  color: var(--c-danger);
}
```

This field is enough for one or two inputs. For checking values and sending a form, use [`@pyreon/form`](/docs/guides/forms). It keeps the values and the errors, and your components and styles stay as they are.

## 4. A dialog

The browser has a dialog built in. `<dialog>` keeps the keyboard inside, closes with the Escape key and gives the focus back afterwards. This page opens one:

```tsx title="src/routes/team.tsx"
import { createRef } from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'
import { Button } from '../components/button'
import { Field } from '../components/field'

export default function Team() {
  const dialog = createRef<HTMLDialogElement>()
  const email = signal('')
  const error = computed(() => (email() === '' || email().includes('@') ? undefined : 'An email address has an @ in it.'))

  return (
    <>
      <h1>Team</h1>
      <Button onClick={() => dialog.current?.showModal()}>Invite someone</Button>

      <dialog ref={dialog} class="dialog" aria-labelledby="invite-title">
        <h2 id="invite-title">Invite someone</h2>
        <Field label="Email" type="email" value={email()} error={error()} onInput={(value) => email.set(value)} />
        <div class="dialog-actions">
          <Button kind="secondary" onClick={() => dialog.current?.close()}>
            Cancel
          </Button>
          <Button disabled={!email().includes('@')} onClick={() => dialog.current?.close()}>
            Send
          </Button>
        </div>
      </dialog>
    </>
  )
}
```

```css title="src/global.css"
.dialog {
  width: min(28rem, calc(100vw - 2rem));
  margin: auto;
  padding: var(--space-lg);
  color: var(--c-text);
  background: var(--c-surface);
  border: 1px solid var(--c-border);
  border-radius: var(--radius-md);
}

.dialog::backdrop {
  background: rgb(0 0 0 / 0.5);
}

.dialog h2 {
  margin-bottom: var(--space-md);
}

.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-sm);
}
```

Open [http://localhost:3000/team](http://localhost:3000/team), press the button and type a name without an @. The message appears, and the Send button waits for a real address.

## Styles that follow a value

Read a signal where the style is written, and the style follows it:

| What changes | How to write it |
| --- | --- |
| A class that is there or not | `class={['card', open() && 'card-open']}` |
| One class out of a few | ``class={`badge badge-${status()}`}`` |
| A size, a position or a colour | ``style={{ width: `${percent()}%` }}`` |

Prefer a class when there is a known set of looks. The CSS then stays in one place, and hover, focus and dark mode work as usual.

## Light and dark

The generated app already has both themes and a button in the header that switches between them. A new visitor gets the theme of their device, and the choice they make is remembered.

- For a colour that differs between the themes, add a variable to both blocks at the top of `global.css`.
- For a picture or a chart that needs the theme in code, read `resolvedColorMode()`. It is `'light'` or `'dark'`, and it changes with the switch.
- To follow the device again, call `setColorMode('system')`.

```tsx
import { resolvedColorMode } from '@pyreon/zero/color-mode'

export const Logo = () => <img src={resolvedColorMode() === 'dark' ? '/logo-dark.svg' : '/logo-light.svg'} alt="Acme" />
```

## Styles for one component

One `global.css` is fine for a small app. Later you may want class names that cannot clash. Put the styles next to the component in a file that ends in `.module.css`, and import the names:

```css title="src/components/price.module.css"
.price {
  font-variant-numeric: tabular-nums;
}

.sale {
  color: var(--c-danger);
}
```

```tsx title="src/components/price.tsx"
import styles from './price.module.css'

export const Price = (props: { amount: string; sale?: boolean }) => (
  <span class={[styles.price, props.sale && styles.sale]}>{props.amount}</span>
)
```

This is a feature of [Vite](https://vite.dev/guide/features#css-modules), which builds every Pyreon app. Sass, Less and PostCSS work the same way.

## Tailwind

Install the two packages, add the plugin and import Tailwind at the top of your stylesheet:

```bash
npm install tailwindcss @tailwindcss/vite
```

```ts title="vite.config.ts"
import tailwindcss from '@tailwindcss/vite'

export default {
  plugins: [
    tailwindcss(),
    // pyreon() and zero({ … }) stay as they are
  ],
}
```

```css title="src/global.css"
@import 'tailwindcss';

@custom-variant dark (&:where([data-theme='dark'], [data-theme='dark'] *));
```

Now remove the first rule of `global.css`, the one that sets `margin: 0` and `padding: 0` on `*`. Tailwind brings its own reset. The old rule would win over Tailwind's classes, and `p-4` or `mt-8` would do nothing.

The `@custom-variant` line makes `dark:` follow the theme switch of your app.

If your app also has components from `@pyreon/elements` or `@pyreon/rocketstyle`, [name the order of the layers](/docs/styler#with-tailwind-or-another-sheet-with-layers) first. Otherwise Tailwind's reset can remove their padding.

## When you need more

- **Many components with sizes, states and two themes.** [Build a design system](/docs/guides/styling-theming) defines a component by its variants and derives the CSS from your theme.
- **Movement.** [Animations and transitions](/docs/guides/animations) covers elements that enter, leave and change places.
- **Notifications, a command menu, a calendar.** [Toast](/docs/toast), [Command](/docs/command) and [Calendar](/docs/calendar) come with a stylesheet that you import and can override.
