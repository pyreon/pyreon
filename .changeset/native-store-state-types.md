---
"@pyreon/store": patch
---

On Android, a signal of a store has the type that its declaration says: `signal<string | null>(null)`, `signal<string | undefined>(undefined)` and `signal<string | null>('a')` can hold both a text and nothing, and `signal<Double>(0)` can hold `0.5`. On iOS and Android a signal of a union, `signal<Mode>('a')`, starts with a value of that union.

Upgrade: none
