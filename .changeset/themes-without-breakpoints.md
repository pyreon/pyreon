---
"@pyreon/unistyle": minor
"@pyreon/rocketstyle": minor
"@pyreon/ui-core": patch
---

A value per breakpoint works in a theme without `breakpoints`: it uses the default ones, the `breakpoints` export of `@pyreon/unistyle` (`xs` 0, `sm` 576, `md` 768, `lg` 992, `xl` 1200, `xxl` 1440). `<Element contentDirection={{ xs: 'rows', md: 'inline' }}>` is a column on a phone and a row from 768px up, with a theme that has no `breakpoints` and without `<PyreonUI>`. Before, the CSS said `flex-direction: undefined`. A param or a modifier of a rocketstyle component reads such a value the same way, and `cpseStyled` knows `xxl` too. In development a warning says once that the theme has no `breakpoints`. A theme with `breakpoints` that `enrichTheme()` was not called for uses its own.

Upgrade: manual — only for a theme without `breakpoints`: a list, or an object with `xs`, `sm`, `md`, `lg`, `xl` or `xxl` in it, is read per breakpoint there too, in `.theme()` and as the value of a param. If a component keeps other data in one and reads it in `.styles()`, put the parts under names of their own.
