---
"@pyreon/compiler": patch
---

A write counts as a write in every form: `n!++`, `(n as number) = 6`, `[n] = [6]`, `for (n of list)`.

- `pyreon plain --write` leaves a signal binding alone that is written by destructuring, a `for` loop, `++` or through a type cast. It produced code that does not parse, such as `[signalOf(count)] = …` (#5544).
- A props parameter that is written through a type cast, `(p as Props) = next`, compiles like one that is written directly.
- The native compiler no longer turns `((n as any)!) = 6` into an assignment to a call when `n` has the name of a signal.
