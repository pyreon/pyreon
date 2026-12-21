---
'@pyreon/compiler': patch
---

Plain Mode: a props default that runs a function reading a not-yet-initialized name through a getter, setter, coercion, template, spread or another default now keeps the pattern, so the output throws where JavaScript throws. A function in a default counts as running later only when it is stored as a value (the default itself, or inside an object or array literal that is).
