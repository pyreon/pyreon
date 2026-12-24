---
'@pyreon/code': patch
---

`vim: true` works in the browser. The editor could not load `@replit/codemirror-vim`, also when it was installed: development told you to install it, and a built app said nothing. The package is an optional peer dependency now; install it for Vim keys. An editor that already sets `vim: true` in an app with the package now starts in Vim's normal mode.

- Vim's own Enter, Backspace and Escape come before those of the default keymap.
- `createTabbedEditor` keeps Vim when the tab changes.
- `emacs: true` had no effect in the browser and has none for now, because the Emacs package loses its key bindings in a production bundle. Development says so instead of asking you to install the package.
