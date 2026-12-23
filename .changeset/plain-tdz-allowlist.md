---
'@pyreon/compiler': patch
---

Plain Mode: a props default that runs a function reading a not-yet-initialized name through a getter, setter, coercion, template, spread or another default now keeps the pattern, so the output throws where JavaScript throws. The same holds for a closure in a DOM element inside a default (`<u title={() => b} />`, `<u>{() => b}</u>`, a `ref`): a compiled DOM template runs its bindings when it is built, so JavaScript throws there, where the pasted default used to return a value. A function in a default counts as running later only when it is stored as a value: the default itself, inside an object or array literal that is, or an attribute value of a component element (`<X r={() => b} />`).
