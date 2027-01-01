---
"@pyreon/primitives": minor
"@pyreon/native-compiler": minor
---

An attribute of a primitive reaches iOS and Android, or the build names it.

- `aria-label`, `aria-hidden` and `role` (`button`, `heading`, `img`) work on all three platforms, also when they follow a signal. Where an element has both spellings, `aria-label` and `accessibilityLabel`, the web's wins, as in a browser.
- `<Modal>`, `<Link>`, `<TransitionGroup>` and a `<Transition>` with its own timing take the shared attributes on both platforms: `style`, the accessibility attributes, `data-testid`, `rotate`, `scale` and `translateX` / `translateY`. A `<Modal>` has them on its content, so they are there while it is open.
- Every other attribute gives a warning with the file, the line and what to write: a misspelled `paddng`, an `onClick` on a `<Text>`, another `aria-*` or role, and an attribute that has to be written out where it is not. `data-*`, `id` and `class` are for the page and give none, and neither does anything inside `<Web>`.
- On the web, a `role` that you write also replaces the one of `<Press>` and `<Toggle>`. Without one they keep `button` and `switch`.

Upgrade: manual — read the new warnings of the native build, and take out a `role` on `<Press>` or `<Toggle>` if the web should keep its own.
