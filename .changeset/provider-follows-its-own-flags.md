---
"@pyreon/rocketstyle": minor
---

A component with `provider: true` follows its own mouse and focus in its `.styles()`. Until now `$rocketstate.pseudo.hover`, `focus` and `pressed` were read once: the look did not change with them, and when the class changed for another reason while the mouse was on the component, the hovered or pressed look stayed after the mouse had gone.

The flags that a prop gives (`<Row hover>`), or a parent, count on such a component too. Until now its own events replaced them.

Upgrade: manual — only for a component with `provider: true` whose `.styles()` reads `$rocketstate.pseudo.hover`, `focus` or `pressed`: this CSS now appears. `focus` is also on after a click, so write a focus ring with `&:focus-visible` or the `focus` group of the theme.
