---
"@pyreon/compiler": patch
---

Plain Mode: a props default that reads a later prop or parameter through a getter, a coercion, a spread, a template or a function held by an earlier default (`{ f = () => b, a = f() }, b`) throws `ReferenceError`, as in plain JavaScript, and the compiler warns that the props are read once. It computed with the later value before. A parameter of a function in a default may have the name of a later parameter: `{ a = [1].map((b) => b) }, b` stays live.

Upgrade: manual — where the compiler warns, declare the prop before the default that reads it: `{ b, a = b }`.
