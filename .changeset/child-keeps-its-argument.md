---
"@pyreon/compiler": minor
"@pyreon/core": minor
---

A component that hands its child on hands a render function on with its arguments: `<Async of={props.user}>{props.children}</Async>`, also in `<For>`, in the components of `@pyreon/ui-primitives` and in your own. Before, the function was called without arguments, and what it returned was missing or `undefined`.

It works for the only child of a component when it is a name or a member (`{props.row}`, `{own.children}`) or a choice of such (`{props.row ?? defaultRow}`). The result of a call is still read as content. When it is the function to hand on, use the prop: `children={props.makeRow()}`.

A child that a component only places is followed as before.

Upgrade: none
