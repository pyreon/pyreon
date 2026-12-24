---
'@pyreon/lint': patch
---

**`pyreon-lint --fix` no longer changes what the code does.** (#5453)

- `no-process-dev-gate` puts its replacement in parentheses where it is part of a larger expression. `!import.meta.env.DEV` became `!process.env.NODE_ENV !== 'production'`, which is always true. If you ran `--fix` on such code, search for `!process.env.NODE_ENV !==`.
- `no-error-without-prefix` keeps escapes like `\'` and `\n` in the message.
- `prefer-isserver` uses the name you imported `isServer` under, and puts a new import on a line of its own.
- Two fixes at the same place no longer mix. `--fix` writes one, and the next run the other.
- A file is written only when the fixed code parses. An editor offers no action for a fix that does not.
- Where a fix would do something else, the rule now only reports the finding:
  - `no-signal-call-write` and `no-storage-write-as-call` when the result of the call is used, and for a `computed`
  - `no-classname`, `no-htmlfor` and `no-onchange` when the element already has the new attribute
  - `no-classname`, `no-htmlfor`, `no-autofocus` and `no-positive-tabindex` on components
  - `no-redundant-role` and `no-target-blank-without-rel` next to spread props
  - `use-by-not-key` when `key` is not a function
  - `query-options-as-function` when the options contain `await`, call a hook, or make a new value each time
  - `prefer-isserver` when the file binds `isServer` itself, or starts with a comment or a directive and has no imports
  - `no-process-dev-gate` when the expression contains a comment, or a statement would start with `(`
- No longer reported, because the code is right:
  - a call that writes to a `signal` from another package, like `alien-signals`
  - code that sets `import.meta.env.DEV`
  - `role="list"` on `<ul>` and `<ol>`, which Safari needs when the bullets are hidden
