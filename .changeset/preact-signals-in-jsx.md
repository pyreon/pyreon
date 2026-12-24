---
'@pyreon/preact-compat': minor
---

A signal or a computed from `@pyreon/preact-compat/signals` works as a JSX child and as an attribute, as in Preact Signals: `<p title={name}>{count}</p>`. A new value changes only that text or attribute, without a new render of the component.

- The types of an element take a signal of an attribute's value: `<input value={name} disabled={isBusy} />`. For the props of your own components there are `Signalish` and `SignalLike`.
- `Signal` is exported, for `instanceof`. A signal has `subscribe()`, `toJSON()` and converts to its value.
- Writing to a computed throws a `TypeError`. It did nothing before.
- A computed whose function throws gives that error to whoever reads it.
- `batch()` returns what its function returns.
