---
"@pyreon/native-compiler": patch
---

An operand with an operator of its own is grouped as on the web:

- On Android a count loop can start or end at a choice: `for (let i = on() ? 1 : 0; i < 4; i++)` builds, and `for (let i = 5, end = on() ? 3 : 1; i > end; i--)` counts 5, 4.
- On iOS a comparison can be compared: `n() > 1 === on()` builds.
