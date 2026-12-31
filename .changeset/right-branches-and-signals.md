---
"@pyreon/lint": patch
---

`no-window-in-ssr` knows the branch that a server skips: `isServer ? '' : window.location.origin`, `if (isServer) … else …` and `isServer || window.innerWidth > 800` are no finding any more, as an early return is none.

`consistent-signal-read` reports `<For each={rows}>` and `<Show when={open}>` and leaves the change to you. In a package that ships its JSX without the Pyreon compiler `each={rows()}` takes the rows once, so `--fix` must not write it.
