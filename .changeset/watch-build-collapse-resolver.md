---
'@pyreon/vite-plugin': patch
---

With `pyreon({ collapse })` and `vite build --watch`, a build that starts while the one before it is closing its collapse resolver gets a new one, so its components are collapsed too. A resolver whose code failed to load is tried again by the next build, and one that is still starting when a build ends is closed.
