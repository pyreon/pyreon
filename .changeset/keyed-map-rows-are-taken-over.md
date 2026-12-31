---
"@pyreon/runtime-server": minor
"@pyreon/runtime-dom": minor
"@pyreon/compiler": minor
"@pyreon/core": patch
---

The rows of a keyed `.map()` that the server has sent stay in the page at hydration, with what a visitor typed into them, the focus and the listeners (#5533). Until now the browser built such a list again.

Each row is found by its key. When the browser has the rows in another order, a new row or one less, only a new row is built. `<For>` follows the same rule now: when one row differs, the other rows stay and keep their input and focus. Before, the whole list was replaced. In a browser without `moveBefore`, a row that moves to another place loses the focus, as in every keyed list; its text stays.

For this the server writes the keys of `{items().map((item) => <li key={item.id}>…</li>)}` into the HTML, as it does for a `<For>`. Everybody who gets the page can read them, so use an id and nothing private. The expression in `key` runs on the server now, too. A list with a key that is neither a string nor a number, or with a row without a key, is written without keys and built in the browser, as before.

Upgrade: none for an app. A test that compares the exact HTML of such a list sees two more comments around its rows.
