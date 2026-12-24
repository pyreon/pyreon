---
'@pyreon/calendar': minor
'@pyreon/command': minor
'@pyreon/kinetic': minor
'@pyreon/flow': minor
'@pyreon/toast': minor
'@pyreon/zero-content': minor
---

CSS variables are `--pyreon-<package>-…`, and one set colours every package

`--pcal-…` is `--pyreon-calendar-…`, `--pcmd-…` is `--pyreon-command-…`, `--stagger-index`, `--stagger-interval`, `--kinetic-delay` and `--kinetic-leave-delay` are `--pyreon-kinetic-index`, `-interval`, `-delay` and `-leave-delay`. The codemod `one-name-per-concept` renames them in style sheets, strings and style objects of a project that uses the package. Class names are the same.

Each variable falls back to one that the packages share: `--pyreon-bg`, `--pyreon-fg`, `--pyreon-muted`, `--pyreon-border`, `--pyreon-accent`, `--pyreon-accent-fg`, `--pyreon-radius` and `--pyreon-font`. Set them once on `:root` and the calendar, the command palette, flows, toasts and the blog follow. Toasts have variables of their own now (`--pyreon-toast-bg`, …).

Upgrade guide: https://pyreon.dev/docs/upgrading-to-v1#one-name-per-concept
