---
"@pyreon/compiler": patch
"@pyreon/runtime-dom": patch
"@pyreon/vite-plugin": patch
---

A select that is made from the name of its tag keeps its value when the options come later: `styled('select')`, `h('select', { value })`, a component with `tag="select"` or `component="select"`, and a rocketstyle component with `tag: 'select'`. `form.reset()` goes back to its first value. Before, that worked only when the app also had a `<select value>` in its JSX.

A range that is a component, such as a styled input used with `type="range"`, keeps its value when `max` or another limit comes later.

The select may be made in a `.ts` file, for example a `styles.ts` with `export const Select = styled('select')`.

Upgrade: none
