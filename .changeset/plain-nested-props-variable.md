---
'@pyreon/compiler': patch
---

Plain Mode: a component nested in another component no longer shadows the outer one's props. Each destructured props pattern gets the first of `props`, `__props`, `__props2`, … that is bound nowhere in the function (declarations, parameters and catch bindings) and in no enclosing scope, so `function A({ x }) { const B = ({ y = x }) => <i>{y}</i> }` reads A's `x` inside B instead of `undefined`. A prop read under a closure or catch binding named `props` now stays live instead of keeping the pattern. Every parameter is now in scope for every parameter default (a later one in its TDZ, as in JS), so `(props = { icon: count })` or `(g = () => count, count = 1)` no longer reads an outer binding of that name.
