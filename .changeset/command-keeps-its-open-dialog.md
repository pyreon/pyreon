---
"@pyreon/command": patch
---

An open `<CommandPalette>` keeps its dialog when a prop changes. A signal in `class`, `panelClass`, `dir`, `rowHeight` or `virtualizeAfter` changes the dialog on the page. Before, a new dialog took its place and the focus went back to the input. A `<CommandList>` and a `<CommandItem>` in a layout of your own follow their props too. Still read once, when the component is created: the class names of `CommandInput`, `CommandEmpty`, `CommandLoading`, `CommandError`, `CommandGroup`, `CommandShortcut` and `Highlight`, and the options that make the palette, such as `commands` and `hotkey`.

Upgrade: none
