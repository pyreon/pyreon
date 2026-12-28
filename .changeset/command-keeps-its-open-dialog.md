---
"@pyreon/command": patch
---

An open `<CommandPalette>` keeps its dialog when a prop changes. A signal in `class`, `panelClass`, `dir`, `rowHeight` or `virtualizeAfter` changes the dialog on the page. Before, a new dialog took its place and the focus went back to the input. A `<CommandList>` in a layout of your own follows its props too.

Upgrade: none
