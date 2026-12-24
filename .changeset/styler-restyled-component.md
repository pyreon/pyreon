---
'@pyreon/styler': minor
---

`styled(Base)`, where `Base` is itself a `styled()` component, is one component now: the element of `Base` with the class of `Base` and one of its own, whose rule always comes later. So the outer component wins on every page. Before, the rule that was written later won, and when only `Base` depended on props, that was the one of `Base`.

A page can look or behave differently after the update:

- **The CSS of `Base` reads the `$` props** that are given to the outer component. They ended there before. With `border: ${(p) => (p.$active ? '4px solid red' : '0')}` in `Base`, `<Wide $active>` now has the border.
- **`shouldForwardProp` of the outer component has an effect.** It was ignored over a component. With `shouldForwardProp: (prop) => !prop.startsWith('on')` on `Wide`, an `onClick` no longer reaches the element. A prop has to pass the filter of each level, a `Base` without a filter allows what an element takes by default, and a `$` prop never passes.
- **`as` keeps the CSS of `Base`.** `<Wide as="a">` replaced `Base` as a whole, with its styles. It now changes the element only.

Each component keeps its own `layer`. A plain function, `attrs()` or `rocketstyle()` between the two works as before.
