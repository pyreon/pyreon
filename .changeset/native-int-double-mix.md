---
'@pyreon/native-compiler': patch
---

A `number` that is whole in one place and a fraction in another now builds on both native targets and gives the web's value. Before, each of these was typed `Int` / `Long` from its first use and the emitted Swift or Kotlin failed with a type error that named nothing in the source:

- a local in a top-level function that later receives a fraction (`let a = 0; a += 0.5`), including one fed by another function's result
- `Math.max` / `Math.min` of a whole and a fractional value (Swift)
- `===` / `!==` between a whole and a fractional value (Kotlin)
- a `for` loop stepped by a fraction (`x += 0.25`); the counter is a Double and the step is added each turn, as on the web
- a `reduce` inside a function body whose result is a fraction while its seed is `0` (Kotlin)
- a local seeded from a whole-number value that is not a literal (`let n = xs.length; n += 0.5`)
- `%=` and a whole-number operand on a fractional local (Swift)
