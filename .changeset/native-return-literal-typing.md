---
'@pyreon/native-compiler': patch
---

Native compiler fixes for return and object-literal typing:

- An un-annotated function returning an annotated local (`const q: Q = { … }; return q`) returns `Q`; it was typed by the first struct with the same field names (`-> P`) and did not compile. Where several declared structs have a literal's field names, the literal is the one whose properties declare the nils it writes (`{ id, tag: null }` is the `Q` with `tag: string | null`), in a return, a local and the return inference alike (#5079).
- A helper returning an object literal that no declared struct describes returns a struct of its own named after it (`mk` → `MkResult`), and one returning a literal that omits only optional properties of a declared struct returns that struct. Both were dropped with a warning and every caller failed to build (#5111).
- `const o = { tag: 'a' as string | null }; o.tag = x` builds: the cast types the field optional (it was `String`), and a literal `const` written through a property is a Swift `var` (#5128).
- Facts the parse keeps beside the IR are carried through a plugin pass's clone of the module (every real build loads one), so they reach the emitters.
