---
"@pyreon/store": patch
---

On Android, a signal of a store has the type that its declaration says: `signal<string | null>(null)`, `signal<string | undefined>(undefined)` and `signal<string | null>('a')` can hold both a text and nothing, and `signal<Double>(0)` can hold `0.5`. On iOS and Android a signal of a union, `signal<Mode>('a')`, starts with a value of that union, and a `Double`, or a list, a set or a map of them, can start with any number, however it is written: `signal<Double>(60 * 5)`, `signal<Array<Double>>([LOW, LIMITS.high])`. The same holds for what an action or a component sets later: `balance.set(START)`, `mode.update((m) => (m === 'dark' ? 'light' : 'dark'))`.

Upgrade: none
