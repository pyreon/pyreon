---
"@pyreon/command": patch
---

An open `<CommandPalette>` keeps its dialog when a prop changes. A signal in `class`, `panelClass`, `dir`, `rowHeight` or `virtualizeAfter` changes the dialog on the page. Before, a new dialog took its place and the focus went back to the input. The parts of a layout of your own follow their props too. The options that make the palette, such as `commands` and `hotkey`, are read once, when the component is created.

Upgrade: none
