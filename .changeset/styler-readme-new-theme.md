---
'@pyreon/styler': patch
'@pyreon/ui-core': patch
---

The READMEs say what follows a new theme. Rocketstyle components get new styles on the same element. A plain `styled()` component, `useCSS()` and `createGlobalStyle` read the theme once, when they mount: use CSS variables for a color that changes. The code is the same.

Upgrade: none
