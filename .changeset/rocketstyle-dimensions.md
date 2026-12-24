---
'@pyreon/rocketstyle': minor
---

Fixes in how a definition resolves, and one removed option:

- **Breaking:** the `.config()` option `styled` is gone. It never had an effect; remove it (#5419).
- `multiple={['b', 'a']}` applies the looks in list order: the last one wins. Both orders used to share the result of the one rendered first (#5416).
- `mode(light, dark)` works inside a `.modifiers()` function. It used to write the source of a function into the CSS (#5417).
- `.config({ inversed: true })` works with `init({ cssVariables: true })` (#5418), and `inversed: false` or `provider: false` turns off an option set earlier in the chain.
- In development, a dimension value that does not exist (`state="dangr"`) logs one warning per component and value, with the names that exist (#5420). So does a list or an object on a dimension that takes one name.
- rocketstyle's own `Provider` gives its theme to the styler as well, so responsive values work without a `PyreonUI` instead of becoming `NaNrem`, and `styled()` components below it see the theme (#5421). Inside a `PyreonUI` it adds to the theme around it, so breakpoints and the root size of the app stay.
- A `consumer` can return a `state` (or any other dimension) for the child, and the child follows the parent as it is hovered or changes its own state. The child's own prop wins (#5422).
- **Changed look:** a `css` template in `.theme()` or in a dimension (``extendCss: css`…` ``) now applies in light and dark mode without CSS variables. It used to be dropped, so check definitions that have one. `mode()` works inside it.
- In development, `mode()` inside a plain string, `mode()` with a map, a list or a template together with CSS variables (they cannot become one variable), and `<Provider mode>` together with CSS variables each log a warning that says what to write.
